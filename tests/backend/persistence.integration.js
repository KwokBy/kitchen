const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const { createDefaults } = require('../../miniprogram/data/defaults');
const shared = require('../../miniprogram/services/shared-data');
const { buildSamplePlan, buildWishes } = require('../helpers/plan-fixture');
const { createSync } = require('../../miniprogram/services/sync');

const ROOT = path.resolve(__dirname, '../..');
const adminUrl = new URL(process.env.TEST_DATABASE_URL || `postgresql://${process.env.USER}@localhost/postgres`);
assert(['localhost', '127.0.0.1', '[::1]'].includes(adminUrl.hostname), 'Integration tests only create databases on loopback PostgreSQL');
const database = `kitchen_test_${crypto.randomBytes(6).toString('hex')}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${database}`;
const secret = crypto.randomBytes(32).toString('hex');
const ids = { owner: crypto.randomUUID(), member: crypto.randomUUID(), outsider: crypto.randomUUID(), kitchen: crypto.randomUUID(), otherKitchen: crypto.randomUUID() };
let processHandle;
let port;
let created = false;
let checks = 0;
const clients = [];

function sql(command) {
  return execFileSync('psql', [databaseUrl.toString(), '-v', 'ON_ERROR_STOP=1', '-Atc', command], { encoding: 'utf8' }).trim();
}
function token(user) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: user, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  return `${header}.${payload}.${crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url')}`;
}
async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}
async function startServer() {
  let logs = '';
  processHandle = spawn(path.join(ROOT, 'backend/bin/xiguifei-kitchen-api'), [], { cwd: ROOT, env: {
    ...process.env, DATABASE_URL: databaseUrl.toString(), LISTEN_ADDR: `127.0.0.1:${port}`, JWT_SECRET: secret,
    WECHAT_APP_ID: 'test', WECHAT_APP_SECRET: 'test', WECHAT_SUBSCRIBE_TEMPLATE_ID: '', LOG_LEVEL: 'error'
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  processHandle.stdout.on('data', data => { logs += data; });
  processHandle.stderr.on('data', data => { logs += data; });
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) return;
    } catch (_) {}
    if (processHandle.exitCode !== null) throw new Error(`Test server exited: ${logs}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Test server startup timed out: ${logs}`);
}
async function stopServer() {
  if (!processHandle || processHandle.exitCode !== null) return;
  const exited = new Promise(resolve => processHandle.once('exit', resolve));
  processHandle.kill('SIGTERM');
  await exited;
}
async function api(user, url, options = {}) {
  return fetch(`http://127.0.0.1:${port}${url}`, { method: options.method || 'GET', headers: {
    'content-type': 'application/json', ...(user ? { authorization: `Bearer ${token(user)}` } : {})
  }, body: options.data ? JSON.stringify(options.data) : undefined });
}
function check(label) { checks++; console.log(`PASS ${label}`); }
function makeClient(user, role) {
  let state = { ...createDefaults(), identity: { bound: true, openid: user }, kitchen: { id: ids.kitchen, role } };
  const storage = new Map();
  const store = { loadState: () => shared.clone(state), saveState: value => { state = shared.clone(value); }, subscribe: () => () => {} };
  const client = createSync({ store, storage: { getStorageSync: key => shared.clone(storage.get(key)), setStorageSync: (key, value) => storage.set(key, shared.clone(value)) },
    mode: () => 'rust', media: { localImage: () => false }, request: async (url, options) => {
      const response = await api(user, url, options);
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.message), { statusCode: response.status });
      return result;
    } });
  clients.push(client);
  return { sync: client, store, edit(fn) { const next = store.loadState(); fn(next); store.saveState(next); } };
}

async function main() {
  execFileSync('go', ['build', '-C', 'backend', '-o', 'bin/xiguifei-kitchen-api', '.'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, CGO_ENABLED: '0' } });
  execFileSync('createdb', ['--maintenance-db', adminUrl.toString(), database]);
  created = true;
  port = await freePort();
  await startServer();
  sql(`INSERT INTO users (id, openid) VALUES ('${ids.owner}', 'owner'), ('${ids.member}', 'member'), ('${ids.outsider}', 'outsider');
       INSERT INTO kitchens (id, name, invite_code, owner_user_id) VALUES ('${ids.kitchen}', 'Test kitchen', 'ABCDEF', '${ids.owner}'), ('${ids.otherKitchen}', 'Other kitchen', 'UVWXYZ', '${ids.outsider}');
       INSERT INTO kitchen_members (kitchen_id, user_id, role) VALUES ('${ids.kitchen}', '${ids.owner}', 'owner'), ('${ids.kitchen}', '${ids.member}', 'member'), ('${ids.otherKitchen}', '${ids.outsider}', 'owner');`);
  const endpoint = `/v1/kitchens/${ids.kitchen}/state`;
  assert.equal((await api(null, endpoint)).status, 401);
  assert.equal((await api(ids.outsider, endpoint)).status, 403);
  assert.equal((await api(ids.outsider, endpoint, { method: 'PUT', data: { expectedRevision: 0, data: shared.empty() } })).status, 403);
  check('JWT required; non-members cannot read or write another kitchen');

  const a = makeClient(ids.owner, 'owner');
  const b = makeClient(ids.member, 'member');
  a.edit(state => {
    state.dishes[0].wantedBy = ['me'];
    state.plans = [buildSamplePlan()];
    state.wishes = buildWishes();
  });
  await a.sync.connect('import');
  assert.equal(a.sync.getStatus().state, 'synced');
  assert.equal(sql(`SELECT jsonb_array_length(data->'dishes') FROM kitchen_data WHERE kitchen_id = '${ids.kitchen}'`), '6');
  await b.sync.connect('server');
  assert.equal(b.store.loadState().dishes[0].wantedBy[0], 'partner');
  check('Legacy data persisted in PostgreSQL and read by the second member with correct ownership');

  a.edit(state => { state.dishes[0].name = 'Server dish'; });
  b.edit(state => { state.dishes[0].note = 'Partner note'; });
  await a.sync.syncNow();
  await b.sync.syncNow();
  let saved = await (await api(ids.owner, endpoint)).json();
  assert.equal(saved.data.dishes[0].name, 'Server dish');
  assert.equal(saved.data.dishes[0].note, 'Partner note');
  check('Independent concurrent edits merge without replacing the entire kitchen');

  const first = shared.clone(saved.data);
  const second = shared.clone(saved.data);
  first.dishes[0].name = 'CAS first'; second.dishes[0].name = 'CAS second';
  const results = await Promise.all([first, second].map(data => api(ids.owner, endpoint, { method: 'PUT', data: { expectedRevision: saved.revision, data } })));
  assert.deepEqual(results.map(response => response.status).sort(), [200, 409]);
  check('Simultaneous stale writes are rejected atomically with HTTP 409');

  await b.sync.syncNow();
  const readOnlyRevision = (await (await api(ids.owner, endpoint)).json()).revision;
  assert.equal((await api(ids.owner, endpoint, { method: 'PUT', data: { expectedRevision: readOnlyRevision, data: { ...shared.empty(), identity: { token: 'not-allowed' } } } })).status, 400);
  const invalid = shared.clone(saved.data);
  invalid.dishes[0].image = 'wxfile://only-on-one-phone';
  assert.equal((await api(ids.owner, endpoint, { method: 'PUT', data: { expectedRevision: readOnlyRevision, data: invalid } })).status, 400);
  assert.equal((await (await api(ids.owner, endpoint)).json()).revision, readOnlyRevision);
  check('Invalid snapshots and device-local photo paths cannot enter shared storage');

  const image = fs.readFileSync(path.join(ROOT, 'miniprogram/assets/dishes/dish-1.png'));
  const uploaded = await api(ids.owner, `/v1/kitchens/${ids.kitchen}/media`, { method: 'POST', data: { contentType: 'image/png', data: image.toString('base64') } });
  assert.equal(uploaded.status, 200);
  const photo = (await uploaded.json()).path;
  const download = await api(ids.member, photo);
  assert.equal(download.status, 200);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), image);
  assert.equal((await api(null, photo)).status, 401);
  assert.equal((await api(ids.outsider, photo)).status, 404);
  assert.equal((await api(ids.member, `/v1/kitchens/${ids.kitchen}/media`, { method: 'POST', data: { contentType: 'image/png', data: Buffer.from('<script>bad</script>').toString('base64') } })).status, 400);
  check('Photo bytes persist, load for another member, and remain inaccessible to outsiders');

  const other = shared.canonical(createDefaults(), 'owner');
  other.dishes[0].image = photo;
  assert.equal((await api(ids.outsider, `/v1/kitchens/${ids.otherKitchen}/state`, { method: 'PUT', data: { expectedRevision: 0, data: other } })).status, 400);
  check('State cannot reference a photo belonging to another kitchen');

  await a.sync.syncNow();
  a.edit(state => { state.dishes[0].image = photo; });
  await a.sync.syncNow();
  saved = await (await api(ids.owner, endpoint)).json();
  await stopServer();
  await startServer();
  assert.deepEqual(await (await api(ids.member, endpoint)).json(), saved);
  assert.deepEqual(Buffer.from(await (await api(ids.member, photo)).arrayBuffer()), image);
  check('Data and photos survive a full API process restart');
  console.log(`${checks} integration checks passed using an isolated PostgreSQL database`);
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  clients.forEach(client => client.dispose());
  await stopServer();
  if (created) execFileSync('dropdb', ['--maintenance-db', adminUrl.toString(), database]);
});
