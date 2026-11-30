const { createWxMock } = require('../helpers/wx-mock');
const shared = require('../../miniprogram/services/shared-data');
const { createSync } = require('../../miniprogram/services/sync');
const { createDefaults } = require('../../miniprogram/data/defaults');

function device(server, { user = 'u1', kitchen = 'k1', role = 'owner', state: initial, request: customRequest, upload } = {}) {
  const storage = createWxMock();
  let state = initial || { ...createDefaults(), identity: { bound: true, openid: user }, kitchen: { id: kitchen, role } };
  const callbacks = new Set();
  const store = { loadState: () => shared.clone(state), saveState(next, { silent } = {}) { state = shared.clone(next); if (!silent) callbacks.forEach(fn => fn()); }, subscribe(fn) { callbacks.add(fn); return () => callbacks.delete(fn); } };
  const request = customRequest || jest.fn(async (url, options = {}) => {
    if (options.method === 'PUT') {
      if (options.data.expectedRevision !== server.revision) throw Object.assign(new Error('conflict'), { statusCode: 409 });
      server.revision++;
      server.data = shared.clone(options.data.data);
    }
    return shared.clone(server);
  });
  const media = { localImage: value => value && value.startsWith('wxfile:'), upload: upload || jest.fn(async () => '/v1/kitchen-media/test') };
  const sync = createSync({ store, storage, request, media, mode: () => 'rust' });
  return { sync, storage, store, request, media, edit(fn) { const next = store.loadState(); fn(next); store.saveState(next); } };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('首次不覆盖本机，确认迁移后上传并保留备份', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const d = device(server);
  await d.sync.syncNow();
  expect(d.sync.getStatus().state).toBe('migration');
  expect(server.data).toBeNull();
  expect(d.store.loadState().dishes).toHaveLength(6);
  await d.sync.connect('import');
  expect(server.data.dishes).toHaveLength(6);
  expect(server.data.dishes[0].wantedBy).toEqual(['owner', 'member']);
  expect(d.sync.getStatus().state).toBe('synced');
  expect(d.storage.getStorageSync('kitchen-legacy:u1:k1').data.dishes).toHaveLength(6);
  expect(d.sync.getStatus().hasBackup).toBe(false);
});

test('第二台设备使用服务器数据，不上传默认菜单；角色按成员视角转换', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const a = device(server);
  a.edit(state => { state.dishes = [state.dishes[0]]; state.dishes[0].wantedBy = ['me']; });
  await a.sync.connect('import');
  const b = device(server, { user: 'u2', role: 'member' });
  await b.sync.connect('server');
  expect(b.store.loadState().dishes).toHaveLength(1);
  expect(b.store.loadState().dishes[0].wantedBy).toEqual(['partner']);
  expect(server.data.dishes).toHaveLength(1);
  expect(b.sync.getStatus().hasBackup).toBe(true);
});

test('两端修改不同字段自动合并，同字段冲突不会静默覆盖', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const a = device(server);
  const b = device(server, { user: 'u2', role: 'member' });
  await a.sync.connect('import');
  await b.sync.connect('server');
  a.edit(state => { state.dishes[0].name = 'A 的菜名'; });
  b.edit(state => { state.dishes[0].note = 'B 的备注'; });
  await a.sync.syncNow();
  await b.sync.syncNow();
  expect(server.data.dishes[0]).toMatchObject({ name: 'A 的菜名', note: 'B 的备注' });
  await a.sync.syncNow();
  a.edit(state => { state.dishes[0].name = 'A 第二次'; });
  b.edit(state => { state.dishes[0].name = 'B 第二次'; });
  await a.sync.syncNow();
  await b.sync.syncNow();
  expect(b.sync.getStatus().state).toBe('conflict');
  expect(server.data.dishes[0].name).toBe('A 第二次');
  expect(b.store.loadState().dishes[0].name).toBe('B 第二次');
  await b.sync.syncNow('local', b.sync.getStatus().revision);
  expect(server.data.dishes[0].name).toBe('B 第二次');
  expect(b.storage.getStorageSync('kitchen-conflict-backup:u2:k1')).toBeTruthy();
});

test('删除与另一端修改冲突，不能自动复活或丢弃条目', () => {
  const base = { ...shared.empty(), dishes: [{ id: 'd', name: '原名' }] };
  const local = { ...base, dishes: [] };
  const remote = { ...base, dishes: [{ id: 'd', name: '新名' }] };
  const result = shared.mergeData(base, local, remote);
  expect(result.conflicts).toEqual(['/dishes/d']);
  expect(shared.mergeData(base, local, remote, 'server').data.dishes[0].name).toBe('新名');
});

test('上传期间新增的本机修改不会被旧 ACK 覆盖', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const d = device(server);
  await d.sync.connect('import');
  const normal = d.request.getMockImplementation();
  d.request.mockImplementation(async (url, options) => {
    if (options && options.method === 'PUT') d.edit(state => { state.dishes[0].note = '传输期间编辑'; });
    return normal(url, options);
  });
  d.edit(state => { state.dishes[0].name = '开始上传'; });
  await d.sync.syncNow();
  expect(d.store.loadState().dishes[0].note).toBe('传输期间编辑');
  expect(d.sync.getStatus().state).toBe('pending');
  d.request.mockImplementation(normal);
  await d.sync.syncNow();
  expect(server.data.dishes[0].note).toBe('传输期间编辑');
  d.sync.dispose();
});

test('断网和登录过期保留待上传数据，重建客户端后可恢复', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const d = device(server);
  await d.sync.connect('import');
  const normal = d.request.getMockImplementation();
  d.edit(state => { state.dishes[0].name = '离线修改'; });
  d.request.mockRejectedValue(Object.assign(new Error('登录过期'), { statusCode: 401 }));
  await d.sync.syncNow();
  expect(d.sync.getStatus().state).toBe('auth');
  expect(d.store.loadState().dishes[0].name).toBe('离线修改');
  const restarted = device(server, { state: d.store.loadState(), request: normal });
  await restarted.sync.syncNow();
  expect(server.data.dishes[0].name).toBe('离线修改');
});

test('成功写库但响应丢失，重试不会重复迁移或创建副本', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const d = device(server);
  const normal = d.request.getMockImplementation();
  let loseAck = true;
  d.request.mockImplementation(async (url, options) => {
    const result = await normal(url, options);
    if (options && options.method === 'PUT' && loseAck) { loseAck = false; throw new Error('connection lost'); }
    return result;
  });
  await d.sync.connect('import');
  expect(d.sync.getStatus().state).toBe('error');
  await d.sync.syncNow();
  expect(server.revision).toBe(1);
  expect(server.data.dishes).toHaveLength(6);
  expect(d.sync.getStatus().state).toBe('synced');
});

test('本机照片先上传，只将服务器路径保存到共享数据', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const d = device(server);
  d.edit(state => { state.dishes[0].image = 'wxfile://local-photo'; });
  await d.sync.connect('import');
  expect(d.media.upload).toHaveBeenCalledWith('wxfile://local-photo', 'k1');
  expect(server.data.dishes[0].image).toBe('/v1/kitchen-media/test');
});

test('照片无法读取或上传失败，不把不可用路径写入服务器', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const d = device(server, { upload: jest.fn(async () => { throw new Error('missing file'); }) });
  d.edit(state => { state.dishes[0].image = 'wxfile://missing'; });
  await d.sync.connect('import');
  expect(server.data).toBeNull();
  expect(d.sync.getStatus().state).toBe('error');
  expect(d.store.loadState().dishes[0].image).toBe('wxfile://missing');
});

test('换账号或厨房时隔离缓存与待上传修改', async () => {
  const server = { kitchenId: 'k1', revision: 0, data: null };
  const d = device(server);
  await d.sync.connect('import');
  d.edit(state => { state.dishes[0].name = '厨房一私有修改'; });
  d.edit(state => { state.identity.openid = 'other'; state.kitchen = { id: 'k2', role: 'owner' }; });
  d.sync.prepareContext();
  expect(d.store.loadState().dishes).toEqual([]);
  expect(d.storage.getStorageSync('kitchen-cache:u1:k1').data.dishes[0].name).toBe('厨房一私有修改');
  d.edit(state => { state.identity.openid = 'u1'; state.kitchen = { id: 'k1', role: 'owner' }; });
  d.sync.prepareContext();
  expect(d.store.loadState().dishes[0].name).toBe('厨房一私有修改');
});

test('迁移碰撞改编号且修复历史与愿望关联，服务器内容不覆盖', () => {
  const remote = shared.empty();
  remote.dishes = [{ id: 'd1', name: '服务器菜' }];
  remote.plans = [{ id: 'p1', title: '服务器计划' }];
  const local = { ...shared.empty(), dishes: [{ id: 'd1', name: '本机菜' }], plans: [{ id: 'p1', title: '本机计划' }],
    history: [{ id: 'h1', dishId: 'd1' }], wishes: [{ id: 'w1', convertedPlanId: 'p1' }] };
  const data = shared.importLegacy(remote, local);
  expect(data.dishes[0].name).toBe('服务器菜');
  expect(data.history[0].dishId).toBe(data.dishes[1].id);
  expect(data.wishes[0].convertedPlanId).toBe(data.plans[1].id);
});

test('服务器快照不包含身份、token、头像和同步元信息', () => {
  const state = createDefaults();
  state._sync = { token: 'secret' };
  const data = shared.canonical(state, 'owner');
  expect(Object.keys(data)).toEqual(shared.KEYS);
  expect(JSON.stringify(data)).not.toContain('secret');
});

test('长期打开的表单只提交改动字段，同字段已被远端更改则阻止覆盖', () => {
  expect(shared.editedFields({ name: '旧', note: '旧' }, { name: '远端', note: '旧' }, { name: '旧', note: '本机' })).toEqual({ note: '本机' });
  expect(() => shared.editedFields({ name: '旧' }, { name: '远端' }, { name: '本机' })).toThrow('搭档修改');
});
