const { loadState, updateState } = require('./store');
const { formatDate } = require('../utils/date');
const { validateFields } = require('../data/plan-fields');
const { newId } = require('../data/plan-blocks');

// 条目都挂在板块下：kind 决定编辑哪一类东西，blockId 指明是哪个板块。
//   plan      计划本身（id 忽略）          block     板块名称（id = blockId）
//   notes     笔记正文（id = blockId）     list / bookings / budget / itinerary / questions  板块内的一条
const ENTRY_COLLECTIONS = { list: 'items', bookings: 'items', budget: 'entries', itinerary: 'days', questions: 'questions' };
const DEFAULTS = { list: { done: false, owner: 'me' }, bookings: { status: 'pending', statusLabel: '待支付' }, budget: { paid: false }, itinerary: {}, questions: { answer: '' } };

function planOf(planId) {
  const plan = loadState().plans.find(item => item.id === planId);
  if (!plan) throw new Error('计划不存在');
  return plan;
}

function blockOf(plan, blockId) {
  const block = (plan.blocks || []).find(item => item.id === blockId);
  if (!block) throw new Error('板块不存在');
  return block;
}

function entriesOf(block, kind) {
  const collection = ENTRY_COLLECTIONS[kind];
  if (!collection) throw new Error('不支持的编辑类型');
  if (!Array.isArray(block[collection])) block[collection] = [];
  return block[collection];
}

function entryId(entry) {
  return String(entry.id || entry.day);
}

function getEntry(planId, kind, id, blockId) {
  const plan = planOf(planId);
  if (kind === 'plan') return plan;
  if (kind === 'block' || kind === 'notes') return blockOf(plan, id);
  if (!id) return null;
  const entry = entriesOf(blockOf(plan, blockId), kind).find(item => entryId(item) === String(id));
  if (!entry) throw new Error('条目不存在');
  return entry;
}

function refreshDerived(block, kind) {
  if (kind !== 'itinerary') return;
  block.days.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  block.days.forEach((item, index) => {
    if (!item.id) item.id = newId('day');
    item.day = index + 1;
  });
}

function saveEntry(planId, kind, id, values, blockId) {
  const existing = getEntry(planId, kind, id, blockId);
  const fields = validateFields(kind, { ...existing, ...values });
  let savedId;
  updateState(state => {
    const plan = state.plans.find(item => item.id === planId);
    if (kind === 'plan') {
      Object.assign(plan, fields);
      plan.typeLabel = { travel: '旅行', life: '生活', anniversary: '纪念日', custom: '自定义' }[plan.type] || '自定义';
      savedId = plan.id;
      return;
    }
    if (kind === 'block' || kind === 'notes') {
      Object.assign(blockOf(plan, id), fields);
      savedId = id;
      return;
    }
    const block = blockOf(plan, blockId);
    const entries = entriesOf(block, kind);
    const entry = { ...DEFAULTS[kind], ...existing, ...fields, id: existing && existing.id || newId(kind) };
    if (kind === 'questions' && entry.type === 'choice' && !entry.options.includes(entry.answer)) entry.answer = '';
    if (existing) entries[entries.findIndex(item => entryId(item) === String(id))] = entry;
    else entries.push(entry);
    savedId = entry.id;
    refreshDerived(block, kind);
    if (kind === 'questions') block.updatedAt = formatDate(new Date());
  });
  return savedId;
}

function removeEntry(planId, kind, id, blockId) {
  getEntry(planId, kind, id, blockId);
  updateState(state => {
    const plan = state.plans.find(item => item.id === planId);
    if (kind === 'block' || kind === 'notes') {
      plan.blocks = plan.blocks.filter(block => block.id !== id);
      return;
    }
    const block = blockOf(plan, blockId);
    const entries = entriesOf(block, kind);
    const index = entries.findIndex(item => entryId(item) === String(id));
    if (index >= 0) entries.splice(index, 1);
    refreshDerived(block, kind);
  });
}

function removePlan(planId) {
  updateState(state => {
    state.plans = state.plans.filter(item => item.id !== planId);
    state.wishes.forEach(wish => {
      if (wish.convertedPlanId === planId) wish.convertedPlanId = '';
    });
  });
}

module.exports = { getEntry, saveEntry, removeEntry, removePlan };
