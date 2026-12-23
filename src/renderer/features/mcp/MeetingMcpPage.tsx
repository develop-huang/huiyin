import { useEffect, useState } from 'react';
import { Check, Clipboard } from 'lucide-react';

type Config = Awaited<ReturnType<NonNullable<Window['huiyinMcp']>['getConfig']>>;

function makePrompt(config: string) {
  return `请帮我把会音的会议 MCP 配置到你当前使用的客户端。它是本机 stdio MCP，支持会议查询以及按用户请求开始或停止麦克风听记。\n\n请按以下步骤操作：\n1. 识别当前客户端及其 MCP 配置位置和格式。\n2. 将下方服务器配置合并到现有配置，保留其他服务器和已有设置；如果客户端使用 TOML 等其他格式，请转换为对应格式。\n3. 重新加载 MCP 配置或告诉我如何重启客户端。\n4. 检查服务器是否连接成功，确认查询和会议控制工具可用；不要主动读取会议内容或启动麦克风。仅在我要求时控制会议；如果未提供主题，先询问我。\n5. 告诉我配置位置和验证结果。如果你无法访问这台电脑，或者当前客户端不支持本机 stdio MCP，请如实说明，并给我手动配置步骤。不要声称已经配置成功。\n\n本机 MCP 配置：\n${config}`;
}

export function MeetingMcpPage() {
  const [info, setInfo] = useState<Config | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => {
    let active = true;
    if (!window.huiyinMcp) { setInfo({available:false,reason:'请先启动会音桌面端，再打开此页面。'}); return; }
    void window.huiyinMcp.getConfig().then(data => { if (active) setInfo(data); }).catch(() => { if (active) setInfo({available:false,reason:'无法读取本机配置，请重新打开会音。'}); });
    return () => { active = false; };
  }, []);
  const config = info?.config ? JSON.stringify(info.config, null, 2) : '';
  const prompt = config ? makePrompt(config) : '';
  async function copy(value: string, kind: string) {
    try {
      if (window.huiyinMcp?.copy) { if (!(await window.huiyinMcp.copy(value)).ok) throw new Error('copy failed'); }
      else await navigator.clipboard.writeText(value);
      setCopyStatus(`${kind}已复制`);
    }
    catch { setCopyStatus('复制失败，请手动选择文字复制。'); }
  }
  return <div className="mcp-page">
    <div className="heading mcp-heading"><div><div className="eyebrow">MEETING MCP</div><h1>会议 MCP</h1><p>把会音的会议查询和听记控制连接到你使用的 AI 助手。</p></div></div>
    <section className="mcp-section mcp-setup">
      <div className="mcp-section-title"><div><h2>让 AI 帮你配置</h2><p>复制提示词，粘贴给 ChatGPT / Codex、Claude Code、Trae、WorkBuddy 等 AI 助手。</p></div></div>
      <div className="mcp-quick-steps"><div><span>1</span>复制下方提示词</div><div><span>2</span>粘贴给你的 AI 助手</div><div><span>3</span>由助手配置并检查连接</div></div>
      {prompt ? <>
        <div className="mcp-prompt-heading"><div><strong>配置提示词</strong><p>已包含这台电脑的 MCP 配置。</p></div><button type="button" className="ui-action ui-primary mcp-copy-primary" onClick={() => void copy(prompt,'提示词')}>{copyStatus === '提示词已复制' ? <Check size={16}/> : <Clipboard size={16}/>} {copyStatus === '提示词已复制' ? '已复制' : '一键复制提示词'}</button></div>
        <div className="mcp-prompt"><pre>{prompt}</pre></div>
        {copyStatus && <p role="status" className="mcp-copy-status">{copyStatus}</p>}
        <details className="mcp-advanced"><summary>查看或手动复制 MCP 配置</summary><div className="mcp-code"><div className="mcp-code-header"><span>本机 JSON 配置</span><button type="button" onClick={() => void copy(config,'配置')}><Clipboard size={14}/> 复制配置</button></div><pre><code>{config}</code></pre></div></details>
      </> : <div className="mcp-unavailable" role="status">{info?.reason || '正在读取本机配置…'}</div>}
    </section>
    <section className="mcp-section mcp-guidance"><h2>使用说明</h2><p>会音提供本机 MCP，可查询会议，并按你的请求开始或停止麦克风听记。开始听记前需要提供会议主题，桌面端需要运行并获得麦克风权限。音频实时转写，当前版本不保存录音文件；MCP 停止会议后可在会议页面手动生成摘要。支持本机 stdio MCP 并能操作配置文件的助手可以尝试自动配置；实际支持情况取决于客户端。</p><p>普通 ChatGPT 对话无法直接修改你电脑上的配置，粘贴提示词后可以请它指导操作。ChatGPT 自定义应用需要远程 MCP 地址；会音目前尚未提供该地址。</p><p>提示词包含这台电脑的文件路径。会议内容只会在连接后按你的请求查询；换电脑或移动会音后，请重新复制提示词。</p></section>
  </div>;
}
