const shared = require('./shared-data');

function createSync({ store, storage, request, media, mode }) {
  let running = null;
  let timer;
  let polling;
  let unsubscribe;
  let status = { state: 'local' };
  const listeners = new Set();
  const context = () => {
    const state = store.loadState();
    if (mode() !== 'rust' || !state.identity.bound || !state.kitchen) return null;
    return { scope: `${state.identity.openid}:${state.kitchen.id}`, user: state.identity.openid, kitchen: state.kitchen.id, role: state.kitchen.role };
  };
  const matches = ctx => context() && context().scope === ctx.scope;
  function emit(changed = false) { listeners.forEach(listener => listener({ ...status, changed })); }
  function setStatus(value, changed = false) { status = value; emit(changed); }
  function write(state) { store.saveState(state, { silent: true }); }

  function prepareContext() {
    const ctx = context();
    if (!ctx) {
      setStatus({ state: mode() !== 'rust' ? 'local' : 'unbound' });
      return null;
    }
    const state = store.loadState();
    const oldScope = state._sync ? state._sync.scope : state._localScope;
    if (oldScope && oldScope !== ctx.scope) {
      storage.setStorageSync(`kitchen-cache:${oldScope}`, { data: shared.extract(state), sync: state._sync || null });
      const cached = storage.getStorageSync(`kitchen-cache:${ctx.scope}`);
      Object.assign(state, cached ? cached.data : shared.empty());
      state._sync = cached ? cached.sync : null;
      write(state);
      emit(true);
    }
    state._localScope = ctx.scope;
    write(state);
    return ctx;
  }

  function onWrite() {
    const ctx = prepareContext();
    if (ctx) {
      const state = store.loadState();
      if (state._sync && !shared.equal(shared.canonical(state, ctx.role), state._sync.base)) {
        setStatus({ state: 'pending' });
      }
    }
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { syncNow(); }, 350);
  }

  function accept(ctx, remote, data) {
    if (!matches(ctx)) return;
    const state = store.loadState();
    const previous = shared.extract(state);
    Object.assign(state, shared.mapRoles(data, ctx.role, false));
    state._sync = { scope: ctx.scope, role: ctx.role, revision: remote.revision, base: shared.clone(remote.data || shared.empty()), lastSyncedAt: new Date().toISOString() };
    write(state);
    const dirty = !shared.equal(data, state._sync.base);
    setStatus({ state: dirty ? 'pending' : 'synced', lastSyncedAt: state._sync.lastSyncedAt }, !shared.equal(previous, shared.extract(state)));
  }

  async function uploadPhotos(ctx) {
    const dishes = store.loadState().dishes;
    for (const dish of dishes) {
      if (!media.localImage(dish.image)) continue;
      let path;
      try { path = await media.upload(dish.image, ctx.kitchen); }
      catch (error) { throw new Error(`「${dish.name}」照片上传失败，请重试或重新选择照片`); }
      if (!matches(ctx)) return;
      const state = store.loadState();
      const current = state.dishes.find(item => item.id === dish.id);
      if (current && current.image === dish.image) {
        current.image = path;
        write(state);
        emit(true);
      }
    }
  }

  async function run(preference, offeredRevision) {
    const ctx = prepareContext();
    if (!ctx) return;
    setStatus({ state: 'syncing' });
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const remote = await request(`/v1/kitchens/${ctx.kitchen}/state`);
        if (!matches(ctx)) return;
        if (remote.kitchenId !== ctx.kitchen) throw new Error('服务器返回了错误的厨房');
        let state = store.loadState();
        if (!state._sync) {
          setStatus({ state: 'migration', serverCounts: counts(remote.data || shared.empty()), localCounts: counts(state) });
          return;
        }
        await uploadPhotos(ctx);
        if (!matches(ctx)) return;
        state = store.loadState();
        const local = shared.canonical(state, ctx.role);
        const { data, conflicts } = shared.mergeData(state._sync.base, local, remote.data || shared.empty(), preference);
        if (conflicts.length && (!preference || offeredRevision !== remote.revision)) {
          setStatus({ state: 'conflict', conflicts, revision: remote.revision });
          return;
        }
        if (conflicts.length) storage.setStorageSync(`kitchen-conflict-backup:${ctx.scope}`, { at: new Date().toISOString(), local, remote });
        if (shared.equal(data, remote.data)) { accept(ctx, remote, data); return; }
        try {
          const saved = await request(`/v1/kitchens/${ctx.kitchen}/state`, { method: 'PUT', data: { expectedRevision: remote.revision, data } });
          if (!matches(ctx)) return;
          // Rebase edits made while the request was in flight; an ACK must not erase them.
          const latest = shared.canonical(store.loadState(), ctx.role);
          const rebased = shared.mergeData(local, latest, saved.data);
          accept(ctx, saved, rebased.data);
          if (rebased.conflicts.length) {
            setStatus({ state: 'conflict', conflicts: rebased.conflicts, revision: saved.revision });
          } else if (!shared.equal(rebased.data, saved.data)) schedule();
          return;
        } catch (error) {
          if (error.statusCode !== 409) throw error;
          preference = undefined;
        }
      }
      throw new Error('厨房正在被更新，本机修改已保留，请重试');
    } catch (error) {
      if (matches(ctx)) setStatus({ state: error.statusCode === 401 ? 'auth' : 'error', message: error.message || error.errMsg || '服务器连接失败，本机修改待同步' });
    }
  }

  function syncNow(preference, revision) {
    clearTimeout(timer);
    if (running) return running;
    running = run(preference, revision).finally(() => { running = null; });
    return running;
  }

  async function connect(strategy) {
    if (!['import', 'server'].includes(strategy)) throw new Error('请选择迁移方式');
    if (running) await running;
    const ctx = prepareContext();
    if (!ctx) throw new Error('请先登录并加入厨房');
    if (store.loadState()._sync) return syncNow();
    const remote = await request(`/v1/kitchens/${ctx.kitchen}/state`);
    if (!matches(ctx)) throw new Error('当前厨房已变更');
    const state = store.loadState();
    const local = shared.canonical(state, ctx.role);
    storage.setStorageSync(`kitchen-legacy:${ctx.scope}`, { at: new Date().toISOString(), data: local });
    const data = strategy === 'import' ? shared.importLegacy(remote.data || shared.empty(), local) : remote.data || shared.empty();
    accept(ctx, remote, data);
    if (strategy === 'import') {
      const backup = storage.getStorageSync(`kitchen-legacy:${ctx.scope}`);
      storage.setStorageSync(`kitchen-legacy:${ctx.scope}`, { ...backup, importedAt: new Date().toISOString() });
    }
    await syncNow();
  }

  async function importBackup() {
    const ctx = prepareContext();
    if (!ctx || !store.loadState()._sync) throw new Error('请先连接服务器');
    const backup = storage.getStorageSync(`kitchen-legacy:${ctx.scope}`);
    if (!backup || backup.importedAt) throw new Error('没有尚未导入的本机备份');
    const state = store.loadState();
    const data = shared.importLegacy(shared.canonical(state, ctx.role), backup.data);
    Object.assign(state, shared.mapRoles(data, ctx.role, false));
    // Mark after storing the pending import, so a retry cannot duplicate remapped IDs.
    write(state);
    storage.setStorageSync(`kitchen-legacy:${ctx.scope}`, { ...backup, importedAt: new Date().toISOString() });
    emit(true);
    await syncNow();
  }

  function counts(data) {
    return `${data.dishes.length} 道菜 · ${data.plans.length} 个计划 · ${data.wishes.length} 个愿望`;
  }

  function start() {
    if (!unsubscribe) unsubscribe = store.subscribe(onWrite);
    clearInterval(polling);
    if (mode() === 'rust') {
      prepareContext();
      polling = setInterval(() => syncNow(), 15000);
      schedule();
    }
  }
  function stop() { clearInterval(polling); clearTimeout(timer); }
  function dispose() { stop(); if (unsubscribe) unsubscribe(); }
  function getStatus() {
    const ctx = context();
    const backup = ctx && storage.getStorageSync(`kitchen-legacy:${ctx.scope}`);
    return { ...status, hasBackup: !!backup && !backup.importedAt };
  }
  return { start, stop, dispose, schedule, syncNow, connect, importBackup, prepareContext, getStatus,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } };
}

let client;
function getClient() {
  if (!client) client = createSync({ store: require('./store'), storage: wx, request: require('./http').request,
    media: require('./media'), mode: () => {
      const app = getApp();
      return app ? app.globalData.backendMode : require('../config/env').backendMode;
    } });
  return client;
}
module.exports = { createSync, getClient };
