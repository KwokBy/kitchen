const { loadState, updateState } = require('./store');
const { formatDate } = require('../utils/date');
const { validateFields } = require('../data/plan-fields');

const TYPE_LABELS = { travel: '旅行', life: '生活', anniversary: '纪念日', custom: '自定义' };
const TYPE_COVERS = { travel: '/assets/covers/xinjiang.png', life: '/assets/covers/life.png', anniversary: '/assets/covers/anniversary.png', custom: '/assets/covers/generic.png' };
const WISH_CATEGORY_TO_TYPE = { 旅行: 'travel', 生活: 'life', 纪念日: 'anniversary', 活动: 'life', 餐厅: 'life', 电影: 'life', 其他: 'custom' };
const WISH_COVERS = ['/assets/wishes/mountain.png', '/assets/wishes/pottery.png', '/assets/wishes/sunrise.png', '/assets/wishes/puppy.png', '/assets/wishes/aurora.png'];
const WISH_CATEGORIES = ['旅行', '餐厅', '电影', '活动', '生活', '其他'];

function progressOf(plan) {
  const units = [
    ...(plan.todos || []).map(item => item.done),
    ...(plan.checklist || []).map(item => item.packed),
    ...(plan.bookings || []).map(item => item.status !== 'pending'),
    ...(plan.forms || []).map(form => form.questions.length > 0 && form.questions.every(question => !!question.answer))
  ];
  const total = units.length;
  const done = units.filter(Boolean).length;
  return { total, done, remaining: total - done, percent: total ? Math.round((done / total) * 100) : 0 };
}

function daysUntil(dateText) {
  if (!dateText) return null;
  const today = new Date(`${formatDate(new Date())}T00:00:00`);
  const target = new Date(`${dateText}T00:00:00`);
  return Math.round((target - today) / 86400000);
}

function countdownText(plan) {
  const days = daysUntil(plan.startDate);
  if (days === null) return '日期待定';
  if (days < 0) return '已经开始';
  if (days === 0) return '就是今天';
  return `距离开始还有 ${days} 天`;
}

function dateRangeText(plan) {
  if (!plan.startDate) return '日期待定';
  const toCnDate = dateText => {
    const [month, day] = dateText.slice(5).split('-').map(Number);
    return `${month}月${day}日`;
  };
  const start = toCnDate(plan.startDate);
  if (!plan.endDate || plan.endDate === plan.startDate) {
    return plan.type === 'anniversary' ? start : `${start} 出发`;
  }
  return `${start} - ${toCnDate(plan.endDate)}`;
}

function sortedPlans() {
  const weight = { active: 0, draft: 1, done: 2 };
  return loadState().plans
    .slice()
    .sort((a, b) => (weight[a.status] - weight[b.status]) || (a.startDate || '9999').localeCompare(b.startDate || '9999'));
}

function getPlan(planId) {
  return loadState().plans.find(plan => plan.id === planId) || null;
}

function mutatePlan(planId, mutator) {
  updateState(state => {
    const plan = state.plans.find(item => item.id === planId);
    if (plan) mutator(plan);
  });
}

function recordActivity(kind, text, actor = 'me') {
  updateState(state => {
    state.activities = state.activities || [];
    state.activities.unshift({
      id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      actor,
      kind,
      text,
      at: new Date().toISOString()
    });
    state.activities = state.activities.slice(0, 30);
  });
}

function recentActivities(limit = 5) {
  return (loadState().activities || []).slice(0, limit);
}

function createPlan({ title, type, startDate, endDate, note, useXinjiangTemplate }) {
  if (!title || !title.trim()) throw new Error('先给计划起个名字');
  const cleanTitle = title.trim();
  const planType = TYPE_LABELS[type] ? type : 'custom';
  const fields = validateFields('plan', { title: cleanTitle, type: planType, startDate, endDate, note });
  const id = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  let newPlan;
  if (useXinjiangTemplate) {
    const template = require('../data/plan-template').buildXinjiangPlan();
    // A template is an explicit copy of the original trip; custom plans start empty.
    newPlan = { ...template, id, title: cleanTitle, note: note == null ? template.note : fields.note };
  } else {
    newPlan = {
      id,
      type: planType,
      typeLabel: TYPE_LABELS[planType] || '自定义',
      title: cleanTitle,
      note: (note || '').trim(),
      cover: TYPE_COVERS[planType] || TYPE_COVERS.custom,
      startDate: fields.startDate,
      endDate: endDate || '',
      status: 'active',
      statusLabel: '进行中',
      todos: [],
      checklist: [],
      bookings: [],
      itinerary: [],
      forms: [],
      budget: { total: 0, entries: [] }
    };
  }
  updateState(state => {
    state.plans.unshift(newPlan);
    state.activities = state.activities || [];
    state.activities.unshift({ id: `act-${Date.now()}`, actor: 'me', kind: 'plan', text: `我新建了计划「${newPlan.title}」`, at: new Date().toISOString() });
    state.activities = state.activities.slice(0, 30);
  });
  return newPlan;
}

function toggleTodo(planId, todoId) {
  mutatePlan(planId, plan => {
    const todo = plan.todos.find(item => item.id === todoId);
    if (todo) todo.done = !todo.done;
  });
}

function addTodo(planId, { title, owner, dueDate } = {}) {
  if (!title || !title.trim()) throw new Error('先写待办内容');
  mutatePlan(planId, plan => {
    plan.todos = plan.todos || [];
    plan.todos.push({ id: `t-${Date.now()}-${Math.floor(Math.random() * 1000)}`, title: title.trim(), owner: owner === 'partner' ? 'partner' : 'me', dueDate: dueDate || '', done: false });
  });
}

function removeTodo(planId, todoId) {
  mutatePlan(planId, plan => {
    plan.todos = (plan.todos || []).filter(item => item.id !== todoId);
  });
}

function toggleChecklistItem(planId, itemId) {
  mutatePlan(planId, plan => {
    const item = (plan.checklist || []).find(entry => entry.id === itemId);
    if (item) item.packed = !item.packed;
  });
}

function addChecklistItem(planId, { name, category, owner }) {
  if (!name || !name.trim()) return;
  mutatePlan(planId, plan => {
    plan.checklist = plan.checklist || [];
    plan.checklist.push({ id: `c-${Date.now()}`, name: name.trim(), quantity: '', category: category || '其他', owner: owner === 'partner' ? 'partner' : 'me', packed: false, needBuy: false, note: '' });
  });
}

function removeChecklistItem(planId, itemId) {
  mutatePlan(planId, plan => {
    plan.checklist = (plan.checklist || []).filter(item => item.id !== itemId);
  });
}

function toggleBookingStatus(planId, bookingId) {
  mutatePlan(planId, plan => {
    const booking = (plan.bookings || []).find(entry => entry.id === bookingId);
    if (!booking) return;
    if (booking.status === 'pending') {
      booking.status = 'confirmed';
      booking.statusLabel = '已确认';
    } else {
      booking.status = 'pending';
      booking.statusLabel = '待支付';
    }
  });
}

function addBooking(planId, { title, subtitle, date, amount, note } = {}) {
  if (!title || !title.trim()) throw new Error('先写预订名称');
  const value = Number(amount || 0);
  if (!Number.isFinite(value) || value < 0) throw new Error('金额不能为负数或无效数字');
  mutatePlan(planId, plan => {
    plan.bookings = plan.bookings || [];
    plan.bookings.push({
      id: `b-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      type: 'other',
      typeLabel: '其他',
      title: title.trim(),
      subtitle: (subtitle || '').trim(),
      date: date || '',
      endDate: '',
      status: 'pending',
      statusLabel: '待支付',
      amount: amount === '' || amount == null || Number.isNaN(value) ? 0 : value,
      note: (note || '').trim()
    });
  });
}

function removeBooking(planId, bookingId) {
  mutatePlan(planId, plan => {
    plan.bookings = (plan.bookings || []).filter(entry => entry.id !== bookingId);
  });
}

function saveFormAnswer(planId, formId, questionId, value) {
  mutatePlan(planId, plan => {
    const form = (plan.forms || []).find(item => item.id === formId);
    if (!form) return;
    const question = form.questions.find(item => item.id === questionId);
    if (question) {
      question.answer = value;
      form.updatedAt = formatDate(new Date());
    }
  });
}

function recomputeBudgetTotal(plan) {
  plan.budget.total = plan.budget.entries.reduce((sum, entry) => sum + entry.amount, 0);
}

function toggleBudgetEntry(planId, entryId) {
  mutatePlan(planId, plan => {
    const entry = plan.budget.entries.find(item => item.id === entryId);
    if (entry) entry.paid = !entry.paid;
  });
}

function addBudgetEntry(planId, name, amount) {
  const value = Number(amount);
  if (!name || !name.trim() || !Number.isFinite(value) || value <= 0) return;
  mutatePlan(planId, plan => {
    plan.budget.entries.push({ id: `e-${Date.now()}-${Math.floor(Math.random() * 1000)}`, name: name.trim(), amount: value, paid: false });
    recomputeBudgetTotal(plan);
  });
}

function removeBudgetEntry(planId, entryId) {
  mutatePlan(planId, plan => {
    plan.budget.entries = plan.budget.entries.filter(item => item.id !== entryId);
    recomputeBudgetTotal(plan);
  });
}

function markPlanDone(planId) {
  mutatePlan(planId, plan => {
    plan.status = plan.status === 'done' ? 'active' : 'done';
    plan.statusLabel = plan.status === 'done' ? '已完成' : '进行中';
  });
}

function listWishes(filter) {
  const wishes = (loadState().wishes || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  if (!filter || filter === 'all') return wishes;
  if (filter === 'me') return wishes.filter(wish => wish.wantedBy.includes('me'));
  if (filter === 'partner') return wishes.filter(wish => wish.wantedBy.includes('partner'));
  if (filter === 'both') return wishes.filter(wish => wish.wantedBy.includes('me') && wish.wantedBy.includes('partner'));
  return wishes;
}

function addWish({ title, category, note, cover }) {
  if (!title || !title.trim()) throw new Error('先写下想做的事');
  updateState(state => {
    state.wishes = state.wishes || [];
    state.wishes.unshift({
      id: `w-${Date.now()}`,
      title: title.trim(),
      category: category || '其他',
      cover: cover || WISH_COVERS[Math.floor(Math.random() * WISH_COVERS.length)],
      note: (note || '').trim(),
      wantedBy: ['me'],
      date: '',
      done: false,
      convertedPlanId: '',
      createdAt: formatDate(new Date())
    });
    state.activities = state.activities || [];
    state.activities.unshift({ id: `act-${Date.now()}`, actor: 'me', kind: 'wish', text: `我新增了愿望「${title.trim()}」`, at: new Date().toISOString() });
    state.activities = state.activities.slice(0, 30);
  });
}

function updateWish(wishId, { title, category, note, cover }) {
  if (!title || !title.trim()) throw new Error('先写下想做的事');
  updateState(state => {
    const wish = state.wishes.find(item => item.id === wishId);
    if (!wish) throw new Error('愿望不存在');
    Object.assign(wish, { title: title.trim(), category: category || '其他', note: (note || '').trim(), cover: cover || wish.cover });
  });
}

function toggleWishLike(wishId, who = 'me') {
  let liked = false;
  updateState(state => {
    const wish = (state.wishes || []).find(item => item.id === wishId);
    if (!wish) return;
    if (wish.wantedBy.includes(who)) {
      wish.wantedBy = wish.wantedBy.filter(entry => entry !== who);
      liked = false;
    } else {
      wish.wantedBy.push(who);
      liked = true;
    }
  });
  return liked;
}

function scheduleWish(wishId, date) {
  updateState(state => {
    const wish = (state.wishes || []).find(item => item.id === wishId);
    if (wish) wish.date = date;
  });
}

function removeWish(wishId) {
  updateState(state => {
    state.wishes = (state.wishes || []).filter(item => item.id !== wishId);
  });
}

function convertWishToPlan(wishId, { startDate, endDate } = {}) {
  const wish = (loadState().wishes || []).find(item => item.id === wishId);
  if (!wish) return null;
  if (wish.convertedPlanId && getPlan(wish.convertedPlanId)) return getPlan(wish.convertedPlanId);
  const type = WISH_CATEGORY_TO_TYPE[wish.category] || 'custom';
  const plan = createPlan({ title: wish.title, type, startDate, endDate, note: wish.note });
  updateState(state => {
    const stored = state.wishes.find(item => item.id === wishId);
    if (stored) stored.convertedPlanId = plan.id;
  });
  recordActivity('plan', `「${wish.title}」变成了正式计划`);
  return plan;
}

module.exports = {
  TYPE_LABELS,
  TYPE_COVERS,
  WISH_COVERS,
  WISH_CATEGORIES,
  progressOf,
  daysUntil,
  countdownText,
  dateRangeText,
  sortedPlans,
  getPlan,
  createPlan,
  toggleTodo,
  addTodo,
  removeTodo,
  toggleChecklistItem,
  addChecklistItem,
  removeChecklistItem,
  toggleBookingStatus,
  addBooking,
  removeBooking,
  saveFormAnswer,
  toggleBudgetEntry,
  addBudgetEntry,
  removeBudgetEntry,
  markPlanDone,
  listWishes,
  addWish,
  updateWish,
  toggleWishLike,
  scheduleWish,
  removeWish,
  convertWishToPlan,
  recordActivity,
  recentActivities
};
