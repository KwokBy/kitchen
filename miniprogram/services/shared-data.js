const KEYS = ['categories', 'dishes', 'inventory', 'history', 'plans', 'wishes', 'activities'];
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
// 服务器 JSONB 会重排对象键，比较时忽略键序，否则每次拉取都会把同样的内容再传一遍。
const sorted = value => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
const equal = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const empty = () => Object.fromEntries(KEYS.map(key => [key, []]));

function extract(state) {
  return Object.fromEntries(KEYS.map(key => [key, clone(state[key] || [])]));
}

function mapRoles(value, role, toServer) {
  const other = role === 'owner' ? 'member' : 'owner';
  const translate = who => toServer ? ({ me: role, partner: other }[who] || who) : ({ [role]: 'me', [other]: 'partner' }[who] || who);
  if (Array.isArray(value)) return value.map(item => mapRoles(item, role, toServer));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
    key === 'owner' || key === 'actor' ? translate(item) : key === 'wantedBy' ? item.map(translate) : mapRoles(item, role, toServer)
  ]));
}

function canonical(state, role) {
  const data = mapRoles(extract(state), role, true);
  data.plans.forEach(plan => {
    (plan.blocks || []).filter(block => block.kind === 'itinerary').forEach(block => (block.days || []).forEach(day => { if (!day.id) day.id = `day-${day.day}`; }));
  });
  return data;
}

function mergeData(base, local, remote, preference) {
  const conflicts = [];
  function merge(before, mine, theirs, path) {
    if (equal(mine, theirs)) return clone(mine);
    if (equal(mine, before)) return clone(theirs);
    if (equal(theirs, before)) return clone(mine);
    if (Array.isArray(mine) && Array.isArray(theirs) && Array.isArray(before)) {
      const items = [...before, ...mine, ...theirs];
      if (items.every(item => item && typeof item === 'object' && typeof item.id === 'string')) {
        const byId = list => new Map(list.map(item => [item.id, item]));
        const [b, m, t] = [before, mine, theirs].map(byId);
        return [...new Set([...theirs, ...mine].map(item => item.id))]
          .map(id => merge(b.get(id), m.get(id), t.get(id), `${path}/${id}`)).filter(item => item !== undefined);
      }
      if (['categories', 'planDates', 'doneDates', 'wantedBy'].includes(path.split('/').pop()) && items.every(item => typeof item === 'string')) {
        return [...new Set([...theirs, ...mine])].filter(item => !before.includes(item) || (mine.includes(item) && theirs.includes(item)));
      }
    }
    if ([before, mine, theirs].every(item => item && typeof item === 'object' && !Array.isArray(item))) {
      const entries = [...new Set([...Object.keys(before), ...Object.keys(mine), ...Object.keys(theirs)])].map(key => {
        if (key === 'total' && path.endsWith('/budget')) return [key, 0];
        return [key, merge(before[key], mine[key], theirs[key], `${path}/${key}`)];
      }).filter(([, value]) => value !== undefined);
      return Object.fromEntries(entries);
    }
    conflicts.push(path);
    return clone(preference === 'server' ? theirs : mine);
  }
  const data = merge(base, local, remote, '');
  data.plans.forEach(plan => (plan.blocks || []).filter(block => block.kind === 'itinerary').forEach(block => {
    block.days.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    block.days.forEach((day, index) => { day.day = index + 1; });
  }));
  return { data, conflicts };
}

// A legacy import only adds data. Colliding IDs receive new IDs, with links remapped.
function importLegacy(remote, legacy) {
  const data = clone(remote);
  const mappings = { dishes: new Map(), plans: new Map() };
  for (const key of ['categories', 'dishes', 'inventory', 'plans', 'history', 'wishes', 'activities']) {
    if (key === 'categories') {
      data.categories = [...new Set([...remote.categories, ...legacy.categories])];
      continue;
    }
    const existing = new Map(data[key].map(item => [item.id, item]));
    legacy[key].forEach(original => {
      const item = clone(original);
      if (key === 'history') item.dishId = mappings.dishes.get(item.dishId) || item.dishId;
      if (key === 'wishes') item.convertedPlanId = mappings.plans.get(item.convertedPlanId) || item.convertedPlanId;
      const collision = existing.get(item.id);
      if (equal(collision, item)) return;
      if (collision) item.id = `import-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      if (mappings[key]) mappings[key].set(original.id, item.id);
      data[key].push(item);
      existing.set(item.id, item);
    });
  }
  return data;
}

function editedFields(original, current, next) {
  if (!current) throw new Error('这条内容已被删除，请返回列表');
  const changed = {};
  Object.keys(next).forEach(key => {
    if (equal(original[key], next[key])) return;
    if (!equal(current[key], original[key]) && !equal(current[key], next[key])) {
      throw new Error('这条内容已被搭档修改，请返回后重新编辑');
    }
    changed[key] = next[key];
  });
  return changed;
}

module.exports = { KEYS, clone, equal, empty, extract, canonical, mapRoles, mergeData, importLegacy, editedFields };
