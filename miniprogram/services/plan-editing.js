const { loadState, updateState } = require('./store');
const { formatDate } = require('../utils/date');
const { validateFields } = require('../data/plan-fields');

function newId() {
  return `entry-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function entriesOf(plan, kind, formId) {
  if (kind === 'budget') return plan.budget.entries;
  if (kind === 'questions') {
    const form = (plan.forms || []).find(item => item.id === formId);
    if (!form) throw new Error('问卷不存在');
    return form.questions;
  }
  if (!['todos', 'checklist', 'bookings', 'itinerary', 'forms'].includes(kind)) throw new Error('不支持的编辑类型');
  return plan[kind];
}

function entryId(entry) {
  return String(entry.id || entry.day);
}

function getEntry(planId, kind, id, formId) {
  const plan = loadState().plans.find(item => item.id === planId);
  if (!plan) throw new Error('计划不存在');
  if (kind === 'plan') return plan;
  if (!id) return null;
  const entry = (entriesOf(plan, kind, formId) || []).find(item => entryId(item) === String(id));
  if (!entry) throw new Error('条目不存在');
  return entry;
}

function refreshDerived(plan, kind, formId) {
  if (kind === 'budget') plan.budget.total = plan.budget.entries.reduce((sum, item) => sum + item.amount, 0);
  if (kind === 'itinerary') {
    plan.itinerary.sort((a, b) => a.date.localeCompare(b.date));
    plan.itinerary.forEach((item, index) => {
      if (!item.id) item.id = newId();
      item.day = index + 1;
    });
    // The bundled map is specific to the template route, not user-edited trips.
    delete plan.mapImage;
    delete plan.mapCities;
  }
  if (kind === 'questions') plan.forms.find(item => item.id === formId).updatedAt = formatDate(new Date());
}

function saveEntry(planId, kind, id, values, formId) {
  const existing = getEntry(planId, kind, id, formId);
  const fields = validateFields(kind, { ...existing, ...values });
  let savedId;
  updateState(state => {
    const plan = state.plans.find(item => item.id === planId);
    if (kind === 'plan') {
      Object.assign(plan, fields);
      plan.typeLabel = { travel: '旅行', life: '生活', anniversary: '纪念日', custom: '自定义' }[plan.type];
      savedId = plan.id;
      return;
    }
    const entries = entriesOf(plan, kind, formId);
    const defaults = {
      todos: { done: false }, checklist: { packed: false }, bookings: { type: 'other', status: 'pending', statusLabel: '待支付' },
      budget: { paid: false }, itinerary: {}, forms: { questions: [], updatedAt: '' }, questions: { answer: '' }
    };
    const entry = { ...defaults[kind], ...existing, ...fields, id: existing && existing.id || newId() };
    if (kind === 'questions' && entry.type === 'choice' && !entry.options.includes(entry.answer)) entry.answer = '';
    if (existing) entries[entries.findIndex(item => entryId(item) === String(id))] = entry;
    else entries.push(entry);
    savedId = entry.id;
    refreshDerived(plan, kind, formId);
  });
  return savedId;
}

function removeEntry(planId, kind, id, formId) {
  getEntry(planId, kind, id, formId);
  updateState(state => {
    const plan = state.plans.find(item => item.id === planId);
    const entries = entriesOf(plan, kind, formId);
    const index = entries.findIndex(item => entryId(item) === String(id));
    if (index >= 0) entries.splice(index, 1);
    refreshDerived(plan, kind, formId);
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
