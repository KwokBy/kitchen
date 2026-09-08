const { loadState, updateState } = require('./store');
const { formatDate, addDays } = require('../utils/date');

const TYPE_LABELS = { travel: '旅行', life: '生活', anniversary: '纪念日', custom: '自定义' };
const TYPE_COVERS = { travel: '/assets/covers/xinjiang.png', life: '/assets/covers/life.png', anniversary: '/assets/covers/anniversary.png', custom: '/assets/covers/generic.png' };
const WISH_CATEGORY_TO_TYPE = { 旅行: 'travel', 生活: 'life', 纪念日: 'anniversary', 活动: 'life', 餐厅: 'life', 电影: 'life', 其他: 'custom' };
const WISH_COVERS = ['/assets/wishes/mountain.png', '/assets/wishes/pottery.png', '/assets/wishes/sunrise.png', '/assets/wishes/puppy.png', '/assets/wishes/aurora.png'];
const WISH_CATEGORIES = ['旅行', '餐厅', '电影', '活动', '生活', '其他'];
const MOVE_CHECKLIST = [
  { name: '打包', items: ['确认搬家日期和车队', '买纸箱和胶带', '按房间打包', '易碎品单独包'] },
  { name: '水电网络', items: ['空调拆装预约', '宽带移机', '水电燃气过户'] },
  { name: '地址变更', items: ['更新收货地址', '物业报备', '证件地址变更'] },
  { name: '保洁收纳', items: ['深度保洁预约', '新家通风'] }
];

function progressOf(plan) {
  const units = [
    ...(plan.todos || []).map(item => item.done),
    ...(plan.checklist || []).map(item => item.packed),
    ...(plan.bookings || []).map(item => item.status !== 'pending'),
    ...(plan.forms || []).map(form => form.questions.every(question => !!question.answer))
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
    .sort((a, b) => (weight[a.status] - weight[b.status]) || (a.startDate || '9999').localeCompare(b.startDate));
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
  let newPlan;
  if (useXinjiangTemplate) {
    const template = require('../data/plan-template').buildXinjiangPlan();
    newPlan = { ...template, id: `plan-${Date.now()}`, title: cleanTitle, note: (note || '').trim() };
  } else {
    newPlan = {
      id: `plan-${Date.now()}`,
      type: planType,
      typeLabel: TYPE_LABELS[planType] || '自定义',
      title: cleanTitle,
      note: (note || '').trim(),
      cover: TYPE_COVERS[planType] || TYPE_COVERS.custom,
      startDate: startDate || (planType === 'anniversary' ? formatDate(addDays(new Date(), 30)) : ''),
      endDate: endDate || '',
      status: 'active',
      statusLabel: '进行中',
      todos: [],
      checklist: planType === 'life'
        ? MOVE_CHECKLIST.flatMap(category => category.items.map((item, index) => ({
            id: `c-${Date.now()}-${category.name}-${index}`,
            name: item,
            quantity: '',
            category: category.name,
            owner: index % 2 === 0 ? 'me' : 'partner',
            packed: false,
            needBuy: false,
            note: ''
          })))
        : [],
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
    plan.checklist.push({ id: `c-${Date.now()}`, name: name.trim(), quantity: '', category: category || '其他', owner: 'me', packed: false, needBuy: false, note: '' });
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

function toggleBudgetEntry(planId, entryId) {
  mutatePlan(planId, plan => {
    const entry = plan.budget.entries.find(item => item.id === entryId);
    if (entry) entry.paid = !entry.paid;
  });
}

function addBudgetEntry(planId, name, amount) {
  const value = Number(amount);
  if (!name || !name.trim() || Number.isNaN(value) || value <= 0) return;
  mutatePlan(planId, plan => {
    plan.budget.entries.push({ id: `e-${Date.now()}`, name: name.trim(), amount: value, paid: false });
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
  if (wish.convertedPlanId) return getPlan(wish.convertedPlanId);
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
  toggleChecklistItem,
  addChecklistItem,
  toggleBookingStatus,
  saveFormAnswer,
  toggleBudgetEntry,
  addBudgetEntry,
  markPlanDone,
  listWishes,
  addWish,
  toggleWishLike,
  scheduleWish,
  removeWish,
  convertWishToPlan,
  recordActivity,
  recentActivities
};
