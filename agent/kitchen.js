// 以「厨房成员」身份操作共享数据：直接复用小程序的 services 层（校验、id、动态记录都与手机端一致），
// 通过小程序同一个同步客户端做三方合并 + 版本 CAS 写入服务器。
const { createDefaults } = require('../miniprogram/data/defaults');
const shared = require('../miniprogram/services/shared-data');
const { createSync } = require('../miniprogram/services/sync');
const { formatDate } = require('../miniprogram/utils/date');

// 小程序 services 通过全局 wx 读写缓存；这里用内存 Map 模拟，进程退出即丢弃，真实数据只在服务器。
const storage = new Map();
global.wx = {
  getStorageSync: key => { const value = storage.get(key); return value === undefined ? '' : JSON.parse(JSON.stringify(value)); },
  setStorageSync: (key, value) => { storage.set(key, JSON.parse(JSON.stringify(value))); },
  removeStorageSync: key => { storage.delete(key); },
  getStorageInfoSync: () => ({ keys: [...storage.keys()] })
};

const store = require('../miniprogram/services/store');
const services = {
  store,
  plans: require('../miniprogram/services/plans'),
  editing: require('../miniprogram/services/plan-editing'),
  meal: require('../miniprogram/services/meal'),
  schedule: require('../miniprogram/utils/schedule'),
  shared
};

let session;

function http(config) {
  return async (requestPath, options = {}) => {
    const response = await fetch(`${config.apiUrl}${requestPath}`, {
      method: options.method || 'GET',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}` },
      body: options.data ? JSON.stringify(options.data) : undefined
    });
    let body = null;
    try { body = await response.json(); } catch (_) {}
    if (!response.ok) throw Object.assign(new Error((body && body.message) || `请求失败（${response.status}）`), { statusCode: response.status });
    return body;
  };
}

async function open() {
  if (session) return session;
  const config = require('./config').loadConfig();
  const request = http(config);
  const kitchen = await request('/v1/kitchens').then(result => result.kitchen).catch(() => null);
  store.updateState(state => {
    Object.assign(state, createDefaults(), {
      identity: { bound: true, openid: config.userId, nickname: '', avatarUrl: '', profileComplete: false },
      kitchen: { id: config.kitchenId, name: kitchen ? kitchen.name : '', role: config.role || 'owner' }
    });
  });
  const sync = createSync({ store, storage: global.wx, request, media: { localImage: () => false }, mode: () => 'rust' });
  session = { config, request, kitchen, sync };
  // 首次连接采用服务器数据：agent 不保留任何本地副本，服务器是唯一事实来源。
  await sync.connect('server');
  return session;
}

function ensureHealthy(sync, stage) {
  const status = sync.getStatus();
  if (['synced', 'pending'].includes(status.state)) return status;
  const detail = status.state === 'conflict' ? `${status.conflicts.length} 项冲突：${status.conflicts.join('、')}` : (status.message || '');
  throw new Error(`${stage}失败（${status.state}）${detail}`.trim());
}

// read：先拉取最新数据再执行；write：执行后再推送，并确认服务器已接收。
async function withKitchen(mode, fn) {
  const { sync, request, kitchen, config } = await open();
  await sync.syncNow();
  ensureHealthy(sync, '拉取');
  const result = await fn(services, { kitchen, sync });
  let revision;
  if (mode === 'write') {
    await sync.syncNow();
    ensureHealthy(sync, '写入');
    revision = (await request(`/v1/kitchens/${config.kitchenId}/state`)).revision;
  }
  return { result, revision, kitchen };
}

const today = () => formatDate(new Date());

module.exports = { withKitchen, today, services };
