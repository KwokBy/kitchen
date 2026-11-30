#!/usr/bin/env node
// 命令行入口：node agent/cli.js <操作> [--参数 值 ...]，参数值会按 JSON 解析（数组可直接写 '["a","b"]' 或逗号分隔）。
//   node agent/cli.js list                        列出所有操作
//   node agent/cli.js setup                       查看如何配置令牌
//   node agent/cli.js config --token ... --kitchenId ... --userId ...   写入 ~/.config/xiguifei-kitchen/agent.json
const { saveConfig, FILE } = require('./config');
const { ops, execute } = require('./ops');

const { z } = require('zod');

function unwrap(schema) {
  let current = schema;
  while (current instanceof z.ZodOptional || current instanceof z.ZodDefault) current = current.def.innerType;
  return current;
}

// 把 --key value 解析成操作参数；类型由 zod schema 决定。
function parseArgs(operation, argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--json') { Object.assign(args, JSON.parse(argv[++i])); continue; } // 整体传参：--json '{"title":"x","scenes":["a"]}'
    if (!token.startsWith('--')) throw new Error(`无法识别的参数：${token}`);
    const eq = token.indexOf('=');
    const key = eq > 0 ? token.slice(2, eq) : token.slice(2);
    const raw = eq > 0 ? token.slice(eq + 1) : null;
    if (!(key in operation.shape)) throw new Error(`操作 ${operation.name} 没有参数 --${key}（可用：${Object.keys(operation.shape).join(', ') || '无'}）`);
    const inner = unwrap(operation.shape[key]);
    let value;
    if (raw !== null) value = raw;
    else if (inner instanceof z.ZodBoolean && (!argv[i + 1] || argv[i + 1].startsWith('--'))) value = true;
    else value = argv[++i];
    if (inner instanceof z.ZodArray && typeof value === 'string' && !value.trim().startsWith('[')) value = value.split(',').map(item => item.trim()).filter(Boolean);
    else if (typeof value === 'string' && /^(\{|\[|true$|false$|-?\d+(\.\d+)?$)/.test(value.trim())) { try { value = JSON.parse(value); } catch (_) { /* keep as string */ } }
    args[key] = value;
  }
  return args;
}

function print(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }

async function main() {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || name === 'list' || name === 'help') {
    console.log('可用操作（read=只读，write=写入服务器）：');
    ops.forEach(operation => console.log(`  ${operation.mode === 'write' ? '*' : ' '} ${operation.name}${Object.keys(operation.shape).length ? ` --${Object.keys(operation.shape).join(' --')}` : ''}\n      ${operation.description}`));
    if (!name) console.log(`\n配置文件：${FILE}\n用法：node agent/cli.js <操作> [--参数 值 ...]`);
    return;
  }
  if (name === 'setup') {
    console.log(`配置文件：${FILE}（权限 600，环境变量 KITCHEN_API_URL / KITCHEN_API_TOKEN / KITCHEN_ID / KITCHEN_USER_ID 优先）

1. 签发只能读写厨房数据的 agent 令牌（在服务器上执行，JWT_SECRET 已在容器环境里）：
     docker exec xiguifei-kitchen-api-1 xiguifei-kitchen-api token -user <你的 userId> -days 365
   userId 见 GET /v1/kitchens 返回的 members[].userId（做饭主力那位）。
2. 写入配置：
     node agent/cli.js config --token <令牌> --kitchenId <厨房 id> --userId <你的 userId> [--apiUrl https://glup.top]
3. 验证：
     node agent/cli.js overview`);
    return;
  }
  if (name === 'config') {
    const allowed = ['apiUrl', 'token', 'kitchenId', 'userId', 'role'];
    const partial = {};
    for (let i = 0; i < rest.length; i += 2) {
      const key = rest[i].replace(/^--/, '');
      if (!allowed.includes(key)) throw new Error(`config 不认识 --${key}，可用：${allowed.join(', ')}`);
      partial[key] = rest[i + 1];
    }
    saveConfig(partial);
    print({ saved: FILE, keys: Object.keys(partial) });
    return;
  }
  const operation = ops.find(item => item.name === name);
  if (!operation) throw new Error(`未知操作 ${name}，运行 node agent/cli.js list 查看全部操作`);
  const { result, revision } = await execute(name, parseArgs(operation, rest));
  if (operation.mode === 'write' && revision !== undefined) process.stderr.write(`已同步到服务器（revision ${revision}）\n`);
  print(result);
}

main().catch(error => {
  process.stderr.write(`错误：${error.message}\n`);
  process.exit(1);
});
