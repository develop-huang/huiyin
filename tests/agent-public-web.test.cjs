const test = require('node:test');
const assert = require('node:assert/strict');
const { PublicWebAdapter } = require('../src/main/services/agent/public-web.cjs');
const resolveHost = async () => [{ address: '93.184.216.34', family: 4 }];
function response(status, contentType, body, location) {
  return { status, contentType, location, body: (async function* () { yield Buffer.from(body); })() };
}

test('searches and extracts results and reads a public HTML page', async () => {
  const request = { async request(url) {
    if (url.hostname === 'search.example') return response(200, 'text/html', '<ol class="b_results"><li class="b_algo"><h2><a href="https://example.com/a">测试标题</a></h2><p class="b_lineclamp">摘要</p></li></ol>');
    return response(200, 'text/html', '<html><head><title>网页标题</title><script>bad()</script></head><body><p>网页正文</p></body></html>');
  } };
  const web = new PublicWebAdapter({ searchEndpoint: 'https://search.example/search', resolveHost, request });
  assert.deepEqual(await web.search('测试', 2, new AbortController().signal), [{ title: '测试标题', url: 'https://example.com/a', snippet: '摘要' }]);
  const page = await web.fetch('https://example.com/a', 1000, new AbortController().signal);
  assert.equal(page.title, '网页标题'); assert.equal(page.content, '网页正文');
});

test('rejects private addresses and redirects to private targets', async () => {
  const request = { async request() { return response(302, 'text/plain', '', 'http://127.0.0.1/secret'); } };
  const web = new PublicWebAdapter({ resolveHost, request });
  await assert.rejects(web.fetch('http://127.0.0.1/', 1000, new AbortController().signal));
  await assert.rejects(web.fetch('https://example.com/', 1000, new AbortController().signal));
});

test('refuses hosts resolving to a private address and oversized responses', async () => {
  const privateWeb = new PublicWebAdapter({ resolveHost: async () => [{ address: '192.168.1.2', family: 4 }], request: { async request() { throw new Error('should not connect'); } } });
  await assert.rejects(privateWeb.fetch('https://private.example/', 1000, new AbortController().signal), /内网/);
  const large = new PublicWebAdapter({ resolveHost, maxResponseBytes: 5, request: { async request() { return response(200, 'text/plain', '123456'); } } });
  await assert.rejects(large.fetch('https://example.com/', 1000, new AbortController().signal));
});
