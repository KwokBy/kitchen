/**
 * 为 Node 测试环境提供最小可用的 wx API mock。
 * 仅覆盖 services 层用到的存储接口。
 */
function createWxMock() {
  const storage = new Map();
  // 真机 wx.getStorageSync 每次返回反序列化后的新对象，
  // 这里同样深拷贝，避免测试内拿到可变引用导致断言串值。
  const clone = value => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
  return {
    storage,
    getStorageSync: jest.fn(key => clone(storage.get(key))),
    setStorageSync: jest.fn((key, value) => {
      storage.set(key, clone(value));
    }),
    removeStorageSync: jest.fn(key => {
      storage.delete(key);
    }),
    clearStorageSync: jest.fn(() => storage.clear())
  };
}

/** 每个用例独立 storage + 独立模块注册表，避免跨用例串数据 */
function freshRequire(modulePath, wxMock) {
  jest.resetModules();
  global.wx = wxMock;
  return require(modulePath);
}

module.exports = { createWxMock, freshRequire };
