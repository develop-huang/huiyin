// 参考工作机 WitStudio 的 public-web.ts，移植为会音主进程模块。
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PublicWebAdapter = void 0;
exports.isBlockedWebAddress = isBlockedWebAddress;
exports.pinnedLookup = pinnedLookup;
exports.extractReadableText = extractReadableText;
/**
 * @file 公网搜索与抓取适配器。
 * @description 固定已校验公网 IP 发起受限 HTTP(S) 请求，解析搜索页和可读正文，并阻止 SSRF 跳转。
 */
const node_dns_1 = require("node:dns");
const node_net_1 = require("node:net");
const node_http_1 = require("node:http");
const node_https_1 = require("node:https");
/** 默认总超时。 */
const DEFAULT_TIMEOUT_MS = 15_000;
/** 默认响应体上限。 */
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
/** 最多跟随的重定向次数。 */
const MAX_REDIRECTS = 3;
/** 固定浏览器标识。 */
const WEB_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
/** @param hostname 主机名 @returns 是否明显属于本机或内网 */
function blockedHostname(hostname) {
    const value = hostname.toLowerCase().replace(/\.$/, '');
    return (value === 'localhost' ||
        value.endsWith('.localhost') ||
        value.endsWith('.local') ||
        value.endsWith('.internal') ||
        value.endsWith('.lan') ||
        value.endsWith('.home.arpa'));
}
/** @param address IP 地址 @returns 是否属于本机、内网、保留或非公网地址 */
function isBlockedWebAddress(address) {
    const version = (0, node_net_1.isIP)(address);
    if (version === 4) {
        const octets = address.split('.').map(Number);
        const [a = -1, b = -1, c = -1] = octets;
        return (a === 0 ||
            a === 10 ||
            a === 127 ||
            (a === 100 && b >= 64 && b <= 127) ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 0 && (c === 0 || c === 2)) ||
            (a === 192 && b === 168) ||
            (a === 198 && (b === 18 || b === 19)) ||
            (a === 198 && b === 51 && c === 100) ||
            (a === 203 && b === 0 && c === 113) ||
            a >= 224);
    }
    if (version === 6) {
        const lower = address.toLowerCase();
        if (lower === '::' || lower === '::1')
            return true;
        if (lower.startsWith('::ffff:'))
            return isBlockedWebAddress(lower.slice('::ffff:'.length));
        return (lower.startsWith('fc') ||
            lower.startsWith('fd') ||
            /^fe[89ab]/.test(lower) ||
            lower.startsWith('ff') ||
            lower.startsWith('2001:db8:'));
    }
    return true;
}
/**
 * @param address 已校验的公网地址
 * @returns 同时兼容 Node 单地址与全地址查询模式的固定 DNS 回调
 */
function pinnedLookup(address) {
    const family = (0, node_net_1.isIP)(address) === 6 ? 6 : 4;
    return (_hostname, options, callback) => {
        if (options.all)
            callback(null, [{ address, family }]);
        else
            callback(null, address, family);
    };
}
/** @param url 待校验地址 @param resolveHost DNS 解析能力 @returns 已校验且固定的目标 */
async function assertPublicUrl(url, resolveHost) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
        throw new Error('仅支持公开 HTTP(S) 地址');
    if (url.username || url.password)
        throw new Error('网页地址不能包含凭据');
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!hostname || blockedHostname(hostname))
        throw new Error('禁止访问本机或内网地址');
    const literal = (0, node_net_1.isIP)(hostname);
    const family = literal === 6 ? 6 : 4;
    const addresses = literal
        ? [{ address: hostname, family }]
        : await resolveHost(hostname);
    if (addresses.length === 0 || addresses.some((item) => isBlockedWebAddress(item.address)))
        throw new Error('禁止访问本机或内网地址');
    const target = addresses[0];
    if (!target)
        throw new Error('网页主机没有可用地址');
    return target;
}
/** @param input HTML 实体 @returns 常见实体和解码后的字符 */
function decodeHtmlEntities(input) {
    return input
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0?39;|&#x0?27;/gi, "'")
        .replace(/&nbsp;|&ensp;|&emsp;/gi, ' ')
        .replace(/&#(\d+);/g, (_match, code) => {
        const value = Number(code);
        return Number.isInteger(value) && value >= 0 && value <= 0x10ffff
            ? String.fromCodePoint(value)
            : '';
    })
        .replace(/&#x([0-9a-f]+);/gi, (_match, code) => {
        const value = Number.parseInt(code, 16);
        return Number.isInteger(value) && value >= 0 && value <= 0x10ffff
            ? String.fromCodePoint(value)
            : '';
    });
}
/** @param input 含标签文本 @returns 去除标签并折叠空白的可读文本 */
function cleanText(input) {
    return decodeHtmlEntities(input.replace(/<[^>]+>/g, ' '))
        .replace(/\u00a0/g, ' ')
        .split('\n')
        .map((line) => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n')
        .trim();
}
/** @param html Bing 搜索页 @returns 结果与格式识别状态 */
function parseBingResults(html) {
    const resultBlocks = /<li[^>]*class=(?:"[^"]*\bb_algo\b[^"]*"|'[^']*\bb_algo\b[^']*')[^>]*>([\s\S]*?)<\/li>/gi;
    const results = [];
    let match;
    while ((match = resultBlocks.exec(html)) !== null) {
        const block = match[1];
        if (!block)
            continue;
        const heading = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(block)?.[1] ?? '';
        const link = /<a[^>]*href=(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/i.exec(heading);
        if (!link)
            continue;
        const url = decodeHtmlEntities(link[1] ?? link[2] ?? '').trim();
        if (!/^https?:\/\//i.test(url))
            continue;
        try {
            const parsed = new URL(url);
            if (parsed.username || parsed.password)
                continue;
        }
        catch {
            continue;
        }
        const title = cleanText(link[3] ?? '');
        if (!title)
            continue;
        const snippetMatch = /<p[^>]*class=(?:"[^"]*\bb_lineclamp[^"]*"|'[^']*\bb_lineclamp[^']*')[^>]*>([\s\S]*?)<\/p>/i.exec(block);
        results.push({ title, url, snippet: snippetMatch ? cleanText(snippetMatch[1] ?? '') : '' });
    }
    return {
        results,
        recognized: /class=(?:"[^"]*\bb_results\b[^"]*"|'[^']*\bb_results\b[^']*')/i.test(html) ||
            results.length > 0,
    };
}
/** @param html HTML @returns 标题与去标签正文 */
function extractReadableText(html) {
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const title = titleMatch ? cleanText(titleMatch[1] ?? '') : '';
    const withoutNonContent = html
        .replace(/<head[\s\S]*?<\/head>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ');
    const withBreaks = withoutNonContent
        .replace(/<\/(p|div|li|tr|h1|h2|h3|h4|h5|h6|section|article|blockquote)>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n');
    return { title, content: cleanText(withBreaks) };
}
/** @param contentType Content-Type @param bytes 原始正文 @returns 最可能的字符编码 */
function responseCharset(contentType, bytes) {
    const header = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType ?? '')?.[1];
    if (header)
        return header.toLowerCase();
    const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 4096));
    const meta = /<meta[^>]+charset\s*=\s*["']?([^"'\s/>]+)/i.exec(head)?.[1] ??
        /<meta[^>]+content=["'][^"']*charset=([^"'\s;]+)/i.exec(head)?.[1];
    return meta?.toLowerCase() ?? 'utf-8';
}
/** @param bytes 原始正文 @param contentType Content-Type @returns 解码文本 */
function decodeResponseBody(bytes, contentType) {
    try {
        return new TextDecoder(responseCharset(contentType, bytes), { fatal: false }).decode(bytes);
    }
    catch {
        return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
}
/** 使用操作系统 HTTP 栈并固定 DNS 结果的传输。 */
class PinnedNodeWebTransport {
    request(url, address, signal) {
        return new Promise((resolve, reject) => {
            const request = url.protocol === 'https:' ? node_https_1.request : node_http_1.request;
            const outgoing = request(url, {
                method: 'GET',
                headers: {
                    'user-agent': WEB_USER_AGENT,
                    accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
                },
                signal,
                lookup: pinnedLookup(address),
            }, (response) => {
                resolve({
                    status: response.statusCode ?? 0,
                    contentType: typeof response.headers['content-type'] === 'string'
                        ? response.headers['content-type']
                        : null,
                    location: typeof response.headers.location === 'string' ? response.headers.location : null,
                    body: response,
                });
            });
            outgoing.on('error', reject);
            outgoing.end();
        });
    }
}
/** 公网搜索与抓取适配器。 */
class PublicWebAdapter {
    searchEndpoint;
    request;
    resolveHost;
    timeoutMs;
    maxResponseBytes;
    /** @param options 可注入端点、传输、DNS、超时和体积限制 */
    constructor(options = {}) {
        this.searchEndpoint =
            options.searchEndpoint ??
                process.env.WEB_SEARCH_ENDPOINT?.trim() ??
                'https://cn.bing.com/search';
        this.request = options.request ?? new PinnedNodeWebTransport();
        this.resolveHost =
            options.resolveHost ??
                (async (hostname) => (await node_dns_1.promises.lookup(hostname, { all: true, verbatim: true })).map((record) => {
                    if (record.family !== 4 && record.family !== 6)
                        throw new Error('DNS 返回了不支持的地址族');
                    return { address: record.address, family: record.family };
                }));
        this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        this.maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
    }
    async search(query, maxResults, signal) {
        const normalized = query.trim();
        if (!normalized)
            throw new Error('搜索词不能为空');
        const endpoint = new URL(this.searchEndpoint);
        endpoint.searchParams.set('q', normalized);
        endpoint.searchParams.set('count', String(maxResults));
        return this.withTimeout(signal, async (scopedSignal) => {
            const followed = await this.requestFollowRedirects(endpoint, scopedSignal);
            if (followed.response.status < 200 || followed.response.status >= 300)
                throw new Error(`搜索请求失败，HTTP ${followed.response.status}`);
            const bytes = await this.readBoundedBody(followed.response.body);
            const parsed = parseBingResults(decodeResponseBody(bytes, followed.response.contentType));
            if (!parsed.recognized)
                throw new Error('搜索端点格式无法解析');
            return parsed.results.slice(0, maxResults);
        });
    }
    async fetch(rawUrl, maxChars, signal) {
        let url;
        try {
            url = new URL(rawUrl);
        }
        catch {
            throw new Error('网页地址格式不正确');
        }
        return this.withTimeout(signal, async (scopedSignal) => {
            const followed = await this.requestFollowRedirects(url, scopedSignal);
            if (followed.response.status < 200 || followed.response.status >= 300)
                throw new Error(`网页请求失败，HTTP ${followed.response.status}`);
            const contentType = followed.response.contentType?.toLowerCase() ?? '';
            const html = contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
            const plain = contentType.includes('text/plain');
            if (!html && !plain)
                throw new Error('仅支持 HTML 或纯文本网页');
            const bytes = await this.readBoundedBody(followed.response.body);
            const text = decodeResponseBody(bytes, followed.response.contentType);
            const readable = plain
                ? { title: followed.url.hostname, content: text.trim() }
                : extractReadableText(text);
            if (!readable.content)
                throw new Error('网页没有可读正文');
            const limit = Math.max(1, maxChars);
            return {
                url: followed.url.toString(),
                title: readable.title,
                content: readable.content.slice(0, limit),
                truncated: readable.content.length > limit,
            };
        });
    }
    /** @param initial 初始 URL @param signal 总信号 @returns 最后一次非重定向响应及其地址 */
    async requestFollowRedirects(initial, signal) {
        let current = initial;
        for (let redirects = 0;; redirects += 1) {
            const target = await assertPublicUrl(current, this.resolveHost);
            const response = await this.request.request(current, target.address, signal);
            if (![301, 302, 303, 307, 308].includes(response.status)) {
                return { response, url: current };
            }
            if (redirects >= MAX_REDIRECTS)
                throw new Error('网页重定向次数超限');
            if (!response.location)
                throw new Error('网页重定向缺少 Location');
            await this.discardBoundedBody(response.body);
            current = new URL(response.location, current);
        }
    }
    /** @param body 响应流 @returns 不超过上限的原始正文 */
    async readBoundedBody(body) {
        const chunks = [];
        let total = 0;
        for await (const chunk of body) {
            total += chunk.byteLength;
            if (total > this.maxResponseBytes)
                throw new Error('响应体超过上限');
            chunks.push(chunk);
        }
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
        }
        return merged;
    }
    /** @param body 重定向响应流 @returns 已释放 */
    async discardBoundedBody(body) {
        let total = 0;
        for await (const chunk of body) {
            total += chunk.byteLength;
            if (total > this.maxResponseBytes)
                break;
        }
    }
    /** @param signal 外部取消 @param task 受总超时约束的操作 @returns 操作结果 */
    async withTimeout(signal, task) {
        if (signal.aborted)
            throw signal.reason;
        const timeout = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            timeout.abort();
        }, this.timeoutMs);
        const scoped = AbortSignal.any([signal, timeout.signal]);
        try {
            return await task(scoped);
        }
        catch (error) {
            if (timedOut)
                throw new Error('网页请求超时', { cause: error });
            if (signal.aborted)
                throw error;
            if (error instanceof Error)
                throw error;
            throw new Error('网页请求失败', { cause: error });
        }
        finally {
            clearTimeout(timer);
        }
    }
}
exports.PublicWebAdapter = PublicWebAdapter;
