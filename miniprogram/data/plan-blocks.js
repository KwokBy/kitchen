// 计划板块：一个计划 = 基本信息 + 任意多个可增删、改名、排序的板块。
const BLOCK_KINDS = [
  { value: 'notes', label: '笔记', hint: '随手记攻略、想法、链接' },
  { value: 'list', label: '清单', hint: '待办、物资、购物都能用' },
  { value: 'itinerary', label: '行程', hint: '按天安排路线' },
  { value: 'bookings', label: '预订', hint: '住宿、机票、门票' },
  { value: 'budget', label: '预算', hint: '一笔笔画开销' },
  { value: 'form', label: '问卷', hint: '想问对方的问题' }
];
const KIND_LABELS = Object.fromEntries(BLOCK_KINDS.map(kind => [kind.value, kind.label]));
const DEFAULT_TITLES = KIND_LABELS;

let counter = 0;
function newId(prefix) {
  counter = (counter + 1) % 1000;
  return `${prefix}-${Date.now()}-${counter}${Math.random().toString(36).slice(2, 6)}`;
}

function createBlock(kind, title) {
  const base = { id: newId('blk'), kind, title: (title || '').trim() || DEFAULT_TITLES[kind] || '板块' };
  switch (kind) {
    case 'notes': return { ...base, body: '' };
    case 'list': return { ...base, items: [] };
    case 'itinerary': return { ...base, days: [] };
    case 'bookings': return { ...base, items: [] };
    case 'budget': return { ...base, entries: [] };
    case 'form': return { ...base, owner: 'me', updatedAt: '', questions: [] };
    default: throw new Error('不支持的板块类型');
  }
}

function budgetTotal(block) {
  return Math.round((block.entries || []).reduce((sum, entry) => sum + Number(entry.amount || 0), 0) * 100) / 100;
}

// 旧版计划把待办 / 物资 / 预订 / 行程 / 问卷 / 预算写死在计划对象上；迁移成同样顺序的板块。
function blocksFromLegacy(plan) {
  const blocks = [];
  if ((plan.itinerary || []).length) blocks.push({ id: newId('blk'), kind: 'itinerary', title: '行程', days: plan.itinerary });
  if ((plan.bookings || []).length) blocks.push({ id: newId('blk'), kind: 'bookings', title: '预订', items: plan.bookings });
  if ((plan.todos || []).length) blocks.push({ id: newId('blk'), kind: 'list', title: '待办', items: plan.todos.map(todo => ({ id: todo.id, title: todo.title, done: !!todo.done, owner: todo.owner || 'me', dueDate: todo.dueDate || '', note: '' })) });
  if ((plan.checklist || []).length) blocks.push({ id: newId('blk'), kind: 'list', title: '物资', items: plan.checklist.map(item => ({
    id: item.id, title: item.quantity ? `${item.name} · ${item.quantity}` : item.name, done: !!item.packed, owner: item.owner || 'me', dueDate: '', note: [item.needBuy ? '需要购买' : '', item.note || ''].filter(Boolean).join('；')
  })) });
  (plan.forms || []).forEach(form => blocks.push({ id: newId('blk'), kind: 'form', title: form.title || '问卷', owner: form.owner || 'me', updatedAt: form.updatedAt || '', questions: form.questions || [] }));
  if (((plan.budget || {}).entries || []).length) blocks.push({ id: newId('blk'), kind: 'budget', title: '预算', entries: plan.budget.entries });
  return blocks;
}

module.exports = { BLOCK_KINDS, KIND_LABELS, DEFAULT_TITLES, newId, createBlock, budgetTotal, blocksFromLegacy };
