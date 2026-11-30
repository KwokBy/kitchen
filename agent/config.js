// Agent 配置：环境变量优先，其次 ~/.config/xiguifei-kitchen/agent.json
const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = process.env.KITCHEN_CONFIG || path.join(os.homedir(), '.config', 'xiguifei-kitchen', 'agent.json');
const ENV_KEYS = { KITCHEN_API_URL: 'apiUrl', KITCHEN_API_TOKEN: 'token', KITCHEN_ID: 'kitchenId', KITCHEN_USER_ID: 'userId', KITCHEN_ROLE: 'role' };

function loadConfig(env = process.env) {
  let file = {};
  try { file = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (_) {}
  const config = { apiUrl: 'https://glup.top', role: 'owner', ...file };
  for (const [envKey, key] of Object.entries(ENV_KEYS)) if (env[envKey]) config[key] = env[envKey];
  config.apiUrl = String(config.apiUrl).replace(/\/+$/, '');
  const missing = ['token', 'kitchenId', 'userId'].filter(key => !config[key]);
  if (missing.length) {
    throw new Error(`缺少 agent 配置：${missing.join(', ')}。运行 \`node agent/cli.js setup\` 查看如何生成令牌并写入 ${FILE}，或设置环境变量 KITCHEN_API_TOKEN / KITCHEN_ID / KITCHEN_USER_ID`);
  }
  return config;
}

function saveConfig(partial) {
  let existing = {};
  try { existing = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (_) {}
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ ...existing, ...partial }, null, 2) + '\n', { mode: 0o600 });
  fs.chmodSync(FILE, 0o600);
  return FILE;
}

module.exports = { loadConfig, saveConfig, FILE };
