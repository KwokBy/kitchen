const { request } = require('./http');
const cache = new Map();
const pending = new Map();
const listeners = new Set();
const PREFIX = '/v1/kitchen-media/';

function scope() {
  const state = require('./store').loadState();
  return `${state.identity.openid || ''}:${state.kitchen ? state.kitchen.id : ''}`;
}

function subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
function notify() { listeners.forEach(listener => listener()); }

function displayImage(path) {
  if (!path || !path.startsWith(PREFIX)) return path || '';
  const key = `${scope()}:${path}`;
  if (cache.has(key)) return cache.get(key);
  if (!pending.has(key)) {
    const promise = new Promise((resolve, reject) => wx.downloadFile({
      url: `${getApp().globalData.apiBaseUrl}${path}`,
      header: { authorization: `Bearer ${wx.getStorageSync('xiguifei-auth-token') || ''}` },
      success: result => result.statusCode === 200 ? resolve(result.tempFilePath) : reject(new Error('图片下载失败')),
      fail: reject
    })).then(file => { cache.set(key, file); notify(); }).catch(() => {
      // Keep the placeholder until the next explicit refresh, without a retry loop.
      cache.set(key, '');
    }).finally(() => pending.delete(key));
    pending.set(key, promise);
  }
  return '';
}

function retryImages() {
  for (const [key, value] of cache) if (!value) cache.delete(key);
  notify();
}

function localImage(path) {
  return path && !path.startsWith('/assets/') && !path.startsWith(PREFIX) && !/^https:\/\//.test(path);
}

async function upload(path, kitchenId) {
  let filePath = path;
  if (/^http:\/\//.test(path) && !/^http:\/\/(tmp|usr)\//.test(path)) {
    filePath = await new Promise((resolve, reject) => wx.downloadFile({ url: path,
      success: result => result.statusCode === 200 ? resolve(result.tempFilePath) : reject(new Error('原图片下载失败')), fail: reject }));
  }
  const data = await new Promise((resolve, reject) => wx.getFileSystemManager().readFile({ filePath, encoding: 'base64', success: result => resolve(result.data), fail: reject }));
  const contentType = data.startsWith('iVBOR') ? 'image/png' : data.startsWith('UklGR') ? 'image/webp' : 'image/jpeg';
  const result = await request(`/v1/kitchens/${kitchenId}/media`, { method: 'POST', data: { contentType, data } });
  return result.path;
}

module.exports = { displayImage, localImage, upload, subscribe, retryImages };
