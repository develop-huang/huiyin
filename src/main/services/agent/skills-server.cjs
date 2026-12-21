const fs = require('node:fs');
const path = require('node:path');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');

function createSkillsServer(workspace) {
  const server = new McpServer({ name: 'huiyin-workspace-skills', version: '1.0.0' });
  server.registerTool('read_skill', {
    description: '读取当前工作目录 .agents/skills 中指定技能的 SKILL.md；技能只能使用现有只读工具。',
    inputSchema: { name: z.string().min(1).max(100) },
  }, async ({ name }) => {
    try {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw Error('invalid');
      let current = workspace;
      for (const component of ['.agents', 'skills', name]) {
        current = path.join(current, component);
        if (!fs.lstatSync(current).isDirectory()) throw Error('invalid directory');
      }
      const fd = fs.openSync(path.join(current, 'SKILL.md'), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.size > 32768) throw Error('invalid file');
        return { content: [{ type: 'text', text: fs.readFileSync(fd, 'utf8') }] };
      } finally { fs.closeSync(fd); }
    } catch { return { isError: true, content: [{ type: 'text', text: '无法读取该技能，请检查技能名称与文件。' }] }; }
  });
  return server;
}
if (require.main === module) createSkillsServer(process.env.HUIYIN_SKILLS_WORKSPACE).connect(new StdioServerTransport()).catch(() => { console.error('技能工具启动失败'); process.exitCode = 1; });
module.exports = { createSkillsServer };
