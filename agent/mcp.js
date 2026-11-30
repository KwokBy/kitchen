#!/usr/bin/env node
// MCP 服务（stdio）：把 agent/ops.js 里的操作原样暴露为 MCP tools，供 Claude Code / Cursor 等支持 MCP 的客户端使用。
// 配置读取方式与 CLI 相同：环境变量或 ~/.config/xiguifei-kitchen/agent.json。
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ops, execute } = require('./ops');

async function main() {
  const server = new McpServer({ name: 'xiguifei-kitchen', version: '1.0.0' });
  for (const operation of ops) {
    server.registerTool(operation.name, {
      description: `${operation.mode === 'write' ? '[写入] ' : '[只读] '}${operation.description}`,
      inputSchema: operation.shape,
      annotations: { readOnlyHint: operation.mode === 'read' }
    }, async args => {
      try {
        const { result } = await execute(operation.name, args);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: `错误：${error.message}` }] };
      }
    });
  }
  await server.connect(new StdioServerTransport());
  process.stderr.write(`xiguifei-kitchen MCP 已就绪，${ops.length} 个工具\n`);
}

main().catch(error => {
  process.stderr.write(`MCP 启动失败：${error.message}\n`);
  process.exit(1);
});
