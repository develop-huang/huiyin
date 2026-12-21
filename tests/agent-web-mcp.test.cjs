const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createWebToolsServer } = require('../src/main/services/agent/web-tools-server.cjs');

test('internal web tools expose bounded search and page reads', async t => {
 const web = { search: async q => [{title:q,url:'https://example.com/',snippet:'摘要'}], fetch: async url => ({url,title:'页面',content:'正文',truncated:false}) };
 const server = createWebToolsServer(web);
 const client = new Client({ name:'test', version:'1' });
 const [a,b] = InMemoryTransport.createLinkedPair();
 await Promise.all([server.connect(a),client.connect(b)]); t.after(async()=>{await client.close();await server.close()});
 assert.deepEqual((await client.listTools()).tools.map(x=>x.name).sort(), ['web_fetch','web_search']);
 const search=await client.callTool({name:'web_search',arguments:{query:'示例'}});
 assert.equal(JSON.parse(search.content[0].text).results[0].title,'示例');
 const fetch=await client.callTool({name:'web_fetch',arguments:{url:'https://example.com/'}});
 assert.equal(JSON.parse(fetch.content[0].text).content,'正文');
});
