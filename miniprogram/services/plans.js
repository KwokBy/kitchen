const { loadState, updateState } = require('./store');
const { formatDate } = require('../utils/date');
const { validateFields } = require('../data/plan-fields');
const { createBlock, budgetTotal, newId } = require('../data/plan-blocks');

const TYPE_LABELS = { travel: '旅行', life: '生活', anniversary: '纪念日', custom: '自定义' };
const TYPE_COVERS = { travel: '/assets/covers/xinjiang.png', life: '/assets/covers/life.png', anniversary: '/assets/covers/anniversary.png', custom: '/assets/covers/generic.png' };
const WISH_CATEGORY_TO_TYPE = { 旅行: 'travel', 生活: 'life', 纪念日: 'anniversary', 活动: 'life', 餐厅: 'life', 电影: 'life', 其他: 'custom' };
const WISH_COVERS = ['/assets/wishes/mountain.png', '/assets/wishes/pottery.png', '/assets/wishes/sunrise.png', '/assets/wishes/puppy.png', '/assets/wishes/aurora.png'];
const WISH_CATEGORIES = ['旅行', '餐厅', '电影', '活动', '生活', '其他'];

// 进度只统计能勾选的东西：清单项、预订、问卷题；笔记、行程、预算不计入。
function progressOf(plan) {
  const units = [];
  (plan.blocks || []).forEach(block => {
    if (block.kind === 'list') units.push(...block.items.map(item => item.done));
    if (block.kind === 'bookings') units.push(...block.items.map(item => item.status !== 'pending'));
    if (block.kind === 'form') units.push(block.questions.length > 0 && block.questions.every(question => !!question.answer));
  });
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

// 新计划只有名称是必须的；类型、日期、备注都可选，内容随后用板块添加。
function createPlan({ title, type, startDate, endDate, note }) {
  if (!title || !title.trim()) throw new Error('先给计划起个名字');
  const cleanTitle = title.trim();
  const planType = TYPE_LABELS[type] ? type : 'custom';
  const fields = validateFields('plan', { title: cleanTitle, type: planType, startDate, endDate, note });
  const id = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const newPlan = {
    id,
    type: planType,
    typeLabel: TYPE_LABELS[planType] || '自定义',
    title: cleanTitle,
    note: (note || '').trim(),
    cover: TYPE_COVERS[planType] || TYPE_COVERS.custom,
    startDate: fields.startDate,
    endDate: fields.endDate || '',
    status: 'active',
    statusLabel: '进行中',
    blocks: []
  };
  updateState(state => {
    state.plans.unshift(newPlan);
    state.activities = state.activities || [];
    state.activities.unshift({ id: `act-${Date.now()}`, actor: 'me', kind: 'plan', text: `我新建了计划「${newPlan.title}」`, at: new Date().toISOString() });
    state.activities = state.activities.slice(0, 30);
  });
  return newPlan;
}

// ---------- 板块 ----------
function addBlock(planId, kind, title) {
  const block = createBlock(kind, title);
  mutatePlan(planId, plan => { plan.blocks.push(block); });
  return block;
}

function updateBlock(planId, blockId, changes) {
  mutatePlan(planId, plan => {
    const block = plan.blocks.find(item => item.id === blockId);
    if (block) Object.assign(block, changes);
  });
}

function moveBlock(planId, blockId, offset) {
  mutatePlan(planId, plan => {
    const from = plan.blocks.findIndex(item => item.id === blockId);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= plan.blocks.length) return;
    plan.blocks.splice(to, 0, plan.blocks.splice(from, 1)[0]);
  });
}

function removeBlock(planId, blockId) {
  mutatePlan(planId, plan => { plan.blocks = plan.blocks.filter(block => block.id !== blockId); });
}

// ---------- 清单 ----------
function addListItem(planId, blockId, { title, owner, dueDate } = {}) {
  if (!title || !title.trim()) throw new Error('先写内容');
  mutatePlan(planId, plan => {
    const block = plan.blocks.find(item => item.id === blockId);
    if (!block || block.kind !== 'list') return;
    block.items.push({ id: newId('item'), title: title.trim(), owner: owner === 'partner' ? 'partner' : 'me', dueDate: dueDate || '', note: '', done: false });
  });
}

function toggleListItem(planId, blockId, itemId) {
  mutatePlan(planId, plan => {
    const item = (plan.blocks.find(block => block.id === blockId) || { items: [] }).items.find(entry => entry.id === itemId);
    if (item) item.done = !item.done;
  });
}

// ---------- 预订 ----------
function toggleBookingStatus(planId, blockId, bookingId) {
  mutatePlan(planId, plan => {
    const booking = (plan.blocks.find(block => block.id === blockId) || { items: [] }).items.find(entry => entry.id === bookingId);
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

function addBooking(planId, blockId, { title, typeLabel, subtitle, date, endDate, amount, note } = {}) {
  if (!title || !title.trim()) throw new Error('先写预订名称');
  const value = Number(amount || 0);
  if (!Number.isFinite(value) || value < 0) throw new Error('金额不能为负数或无效数字');
  mutatePlan(planId, plan => {
    const block = plan.blocks.find(item => item.id === blockId);
    if (!block || block.kind !== 'bookings') return;
    block.items.push({
      id: newId('booking'), typeLabel: (typeLabel || '').trim() || '其他', title: title.trim(), subtitle: (subtitle || '').trim(),
      date: date || '', endDate: endDate || '', status: 'pending', statusLabel: '待支付',
      amount: amount === '' || amount == null || Number.isNaN(value) ? 0 : value, note: (note || '').trim()
    });
  });
}

// ---------- 预算 ----------
function addBudgetEntry(planId, blockId, name, amount) {
  const value = Number(amount);
  if (!name || !name.trim() || !Number.isFinite(value) || value <= 0) return;
  mutatePlan(planId, plan => {
    const block = plan.blocks.find(item => item.id === blockId);
    if (!block || block.kind !== 'budget') return;
    block.entries.push({ id: newId('entry'), name: name.trim(), amount: value, paid: false });
  });
}

function toggleBudgetEntry(planId, blockId, entryId) {
  mutatePlan(planId, plan => {
    const entry = (plan.blocks.find(block => block.id === blockId) || { entries: [] }).entries.find(item => item.id === entryId);
    if (entry) entry.paid = !entry.paid;
  });
}

// ---------- 问卷 ----------
function saveFormAnswer(planId, blockId, questionId, value) {
  mutatePlan(planId, plan => {
    const block = plan.blocks.find(item => item.id === blockId);
    if (!block || block.kind !== 'form') return;
    const question = block.questions.find(item => item.id === questionId);
    if (question) {
      question.answer = value;
      block.updatedAt = formatDate(new Date());
    }
  });
}

function markPlanDone(planId) {
  mutatePlan(planId, plan => {
    plan.status = plan.status === 'done' ? 'active' : 'done';
    plan.statusLabel = plan.status === 'done' ? '已完成' : '进行中';
  });
}

// ---------- 愿望 ----------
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
  addBlock,
  updateBlock,
  moveBlock,
  removeBlock,
  addListItem,
  toggleListItem,
  toggleBookingStatus,
  addBooking,
  addBudgetEntry,
  toggleBudgetEntry,
  budgetTotal,
  saveFormAnswer,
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
