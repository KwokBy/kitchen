// 所有 agent 可执行的操作。每个操作 = 名称 + 说明 + zod 参数 + 执行函数；CLI 和 MCP 共用这一份。
const { z } = require('zod');
const { withKitchen, today } = require('./kitchen');

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式 YYYY-MM-DD');
const WHO = z.enum(['me', 'partner']).describe('me=本人（厨房主人）, partner=搭档');
const TYPE = z.enum(['travel', 'life', 'anniversary', 'custom']).describe('travel=旅行 life=生活 anniversary=纪念日 custom=自定义');
const ENTRY_KIND = z.enum(['todos', 'checklist', 'bookings', 'itinerary', 'forms', 'questions']);

function mustFind(list, id, label) {
  const item = list.find(entry => String(entry.id || entry.day) === String(id));
  if (!item) throw new Error(`${label}不存在：${id}`);
  return item;
}

const progressCard = (plans, plan) => {
  const progress = plans.progressOf(plan);
  return { id: plan.id, title: plan.title, type: plan.typeLabel, status: plan.status, startDate: plan.startDate, endDate: plan.endDate,
    dateText: plans.dateRangeText(plan), countdown: plans.countdownText(plan), done: progress.done, total: progress.total, note: plan.note };
};

const ops = [];
function op(name, description, shape, mode, run) {
  ops.push({ name, description, shape, mode, schema: z.object(shape), run });
}

// ---------- 总览 / 原始数据 ----------
op('overview', '厨房总览：名称、成员、当前同步状态，以及菜品 / 计划 / 愿望 / 冰箱数量', {}, 'read', async ({ store }, _args, ctx) => {
  const state = store.loadState();
  const plans = require('../miniprogram/services/plans');
  const active = plans.sortedPlans().filter(plan => plan.status !== 'done');
  return {
    today: today(),
    kitchen: ctx.kitchen && { id: ctx.kitchen.id, name: ctx.kitchen.name, members: (ctx.kitchen.members || []).map(member => ({ nickname: member.nickname, role: member.role })) },
    counts: { dishes: state.dishes.length, plans: state.plans.length, wishes: state.wishes.length, inventory: state.inventory.length, categories: state.categories.length },
    upcomingPlans: active.slice(0, 5).map(plan => progressCard(plans, plan)),
    expiringInventory: state.inventory.slice().sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)).slice(0, 5)
  };
});

op('state_get', '导出服务器上的完整共享数据快照（原始 JSON，含 categories/dishes/inventory/history/plans/wishes/activities）', {}, 'read', async ({ shared, store }) => shared.canonical(store.loadState(), 'owner'));

// ---------- 计划 ----------
op('plans_list', '计划列表（可选按状态 / 类型过滤），带进度、日期范围和倒计时', { status: z.enum(['active', 'done', 'all']).default('active'), type: TYPE.optional() }, 'read',
  async ({ plans }, { status, type }) => plans.sortedPlans().filter(plan => (status === 'all' || plan.status === status) && (!type || plan.type === type)).map(plan => progressCard(plans, plan)));

op('plan_get', '单个计划的完整内容：待办、物资、预订、行程、问卷、预算', { planId: z.string() }, 'read',
  async ({ plans }, { planId }) => mustFind(plans.sortedPlans(), planId, '计划'));

op('plan_create', '新建一个空计划（随后用 add-todo / add-day / add-booking 等补充内容）', {
  title: z.string().min(1), type: TYPE.default('custom'), startDate: DATE.optional(), endDate: DATE.optional(), note: z.string().optional()
}, 'write', async ({ plans }, args) => plans.createPlan(args));

op('plan_update', '修改计划的基础字段（只传需要改的）', {
  planId: z.string(), title: z.string().min(1).optional(), type: TYPE.optional(), startDate: DATE.optional(), endDate: DATE.optional(), note: z.string().optional()
}, 'write', async ({ editing, plans }, { planId, ...values }) => { editing.saveEntry(planId, 'plan', '', values); return plans.getPlan(planId); });

op('plan_set_status', '把计划标记为已完成 / 重新打开（完成时自动记一条动态）', { planId: z.string(), done: z.boolean() }, 'write',
  async ({ plans }, { planId, done }) => {
    const plan = mustFind(plans.sortedPlans(), planId, '计划');
    if ((plan.status === 'done') !== done) plans.markPlanDone(planId);
    if (done) plans.recordActivity('plan', `「${plan.title}」完成啦`);
    return { id: planId, status: done ? 'done' : 'active' };
  });

op('plan_delete', '删除计划（关联的愿望会被解除而不是删除）', { planId: z.string() }, 'write',
  async ({ store, editing }, { planId }) => { const plan = mustFind(store.loadState().plans, planId, '计划'); editing.removePlan(planId); return { deleted: planId, title: plan.title }; });

op('plan_add_todo', '给计划加一条待办', { planId: z.string(), title: z.string().min(1), owner: WHO.default('me'), dueDate: DATE.optional() }, 'write',
  async ({ store, plans }, { planId, ...todo }) => {
    plans.addTodo(planId, todo);
    const added = store.loadState().plans.find(plan => plan.id === planId).todos.slice(-1)[0];
    return added;
  });

op('plan_toggle_todo', '勾选 / 取消一条待办', { planId: z.string(), todoId: z.string() }, 'write',
  async ({ store, plans }, { planId, todoId }) => {
    plans.toggleTodo(planId, todoId);
    return mustFind(store.loadState().plans.find(plan => plan.id === planId).todos, todoId, '待办');
  });

op('plan_add_day', '给计划加一天行程（会按日期自动排序并编号）', {
  planId: z.string(), date: DATE, city: z.string().min(1).describe('城市 / 路线，如 广州 → 珠海'), title: z.string().min(1).describe('当天安排'),
  traffic: z.string().optional(), stay: z.string().optional(), scenes: z.array(z.string()).default([])
}, 'write', async ({ editing, plans }, { planId, ...day }) => {
  const id = editing.saveEntry(planId, 'itinerary', '', day);
  return mustFind(plans.getPlan(planId).itinerary, id, '行程');
});

op('plan_add_item', '给计划加一项物资（checklist）', {
  planId: z.string(), name: z.string().min(1), quantity: z.string().default(''), category: z.string().default('其他'),
  owner: WHO.default('me'), needBuy: z.boolean().default(false), note: z.string().default('')
}, 'write', async ({ store, editing, plans }, { planId, ...item }) => {
  plans.addChecklistItem(planId, item);
  const added = store.loadState().plans.find(plan => plan.id === planId).checklist.slice(-1)[0];
  editing.saveEntry(planId, 'checklist', added.id, { quantity: item.quantity, needBuy: item.needBuy, note: item.note });
  return mustFind(plans.getPlan(planId).checklist, added.id, '物资');
});

op('plan_toggle_item', '勾选 / 取消一项物资已打包', { planId: z.string(), itemId: z.string() }, 'write',
  async ({ plans }, { planId, itemId }) => { plans.toggleChecklistItem(planId, itemId); return mustFind(plans.getPlan(planId).checklist, itemId, '物资'); });

op('plan_add_booking', '给计划加一条预订（住宿 / 机票 / 门票 / 租车等）', {
  planId: z.string(), title: z.string().min(1), subtitle: z.string().default(''), type: z.string().default('other').describe('如 hotel / flight / train / car / photo / other'),
  typeLabel: z.string().default('其他').describe('显示用类型，如 住宿 / 机票'), date: DATE.optional(), endDate: DATE.optional(),
  amount: z.number().min(0).optional(), note: z.string().default('')
}, 'write', async ({ store, editing, plans }, { planId, type, typeLabel, endDate, ...booking }) => {
  plans.addBooking(planId, booking);
  const added = store.loadState().plans.find(plan => plan.id === planId).bookings.slice(-1)[0];
  editing.saveEntry(planId, 'bookings', added.id, { type, typeLabel, endDate: endDate || '' });
  return mustFind(plans.getPlan(planId).bookings, added.id, '预订');
});

op('plan_toggle_booking', '切换预订状态：待支付 ⇄ 已确认', { planId: z.string(), bookingId: z.string() }, 'write',
  async ({ plans }, { planId, bookingId }) => { plans.toggleBookingStatus(planId, bookingId); return mustFind(plans.getPlan(planId).bookings, bookingId, '预订'); });

op('plan_update_entry', '修改计划里的任意条目：todos / checklist / bookings / itinerary / forms / questions（只传需要改的字段；questions 需带 formId）', {
  planId: z.string(), kind: ENTRY_KIND, id: z.string(), formId: z.string().optional(), values: z.record(z.string(), z.unknown())
}, 'write', async ({ editing, plans }, { planId, kind, id, formId, values }) => {
  editing.saveEntry(planId, kind, id, values, formId);
  const plan = plans.getPlan(planId);
  const list = kind === 'questions' ? plan.forms.find(form => form.id === formId).questions : plan[kind];
  return mustFind(list, id, '条目');
});

op('plan_remove_entry', '删除计划里的任意条目（questions 需带 formId）', { planId: z.string(), kind: ENTRY_KIND, id: z.string(), formId: z.string().optional() }, 'write',
  async ({ editing }, { planId, kind, id, formId }) => { editing.removeEntry(planId, kind, id, formId); return { removed: id, kind }; });

op('plan_add_form', '给计划加一份问卷，返回 formId', { planId: z.string(), title: z.string().min(1), owner: WHO.default('me') }, 'write',
  async ({ editing }, { planId, ...form }) => ({ formId: editing.saveEntry(planId, 'forms', '', form) }));

op('plan_add_question', '给问卷加一个问题（text 文字题 / choice 单选题，单选需给 options）', {
  planId: z.string(), formId: z.string(), label: z.string().min(1), type: z.enum(['text', 'choice']).default('text'), options: z.array(z.string()).default([])
}, 'write', async ({ editing }, { planId, formId, ...question }) => ({ questionId: editing.saveEntry(planId, 'questions', '', question, formId) }));

op('plan_answer', '填写问卷答案', { planId: z.string(), formId: z.string(), questionId: z.string(), answer: z.string() }, 'write',
  async ({ plans }, { planId, formId, questionId, answer }) => {
    plans.saveFormAnswer(planId, formId, questionId, answer);
    return plans.getPlan(planId).forms.find(form => form.id === formId).questions.find(question => question.id === questionId);
  });

op('plan_budget_add', '给计划加一笔预算', { planId: z.string(), name: z.string().min(1), amount: z.number().positive() }, 'write',
  async ({ store, plans }, { planId, ...entry }) => {
    plans.addBudgetEntry(planId, entry.name, String(entry.amount));
    return store.loadState().plans.find(plan => plan.id === planId).budget.entries.slice(-1)[0];
  });

op('plan_budget_toggle', '标记一笔预算已支付 / 未支付', { planId: z.string(), entryId: z.string() }, 'write',
  async ({ plans }, { planId, entryId }) => { plans.toggleBudgetEntry(planId, entryId); return mustFind(plans.getPlan(planId).budget.entries, entryId, '预算'); });

// ---------- 愿望 ----------
op('wishes_list', '愿望列表：all / me / partner / both（两人都想）', { filter: z.enum(['all', 'me', 'partner', 'both']).default('all') }, 'read',
  async ({ plans }, { filter }) => plans.listWishes(filter));

op('wish_add', '新增一个愿望', { title: z.string().min(1), category: z.enum(['旅行', '餐厅', '电影', '活动', '生活', '其他']).default('其他'), note: z.string().default('') }, 'write',
  async ({ store, plans }, args) => { plans.addWish(args); return plans.listWishes('all').find(wish => wish.title === args.title.trim()); });

op('wish_update', '修改愿望', { wishId: z.string(), title: z.string().min(1), category: z.enum(['旅行', '餐厅', '电影', '活动', '生活', '其他']), note: z.string().default('') }, 'write',
  async ({ plans }, { wishId, ...fields }) => { plans.updateWish(wishId, fields); return plans.listWishes('all').find(wish => wish.id === wishId); });

op('wish_like', '标记 / 取消「我也想去」（who 默认 me）', { wishId: z.string(), who: WHO.default('me') }, 'write',
  async ({ plans }, { wishId, who }) => ({ wishId, liked: plans.toggleWishLike(wishId, who), wish: plans.listWishes('all').find(wish => wish.id === wishId) }));

op('wish_schedule', '给愿望定个日子（date 为空字符串表示取消）', { wishId: z.string(), date: z.string() }, 'write',
  async ({ plans }, { wishId, date }) => { plans.scheduleWish(wishId, date); return plans.listWishes('all').find(wish => wish.id === wishId); });

op('wish_convert', '把愿望转成正式计划（可带开始 / 结束日期）', { wishId: z.string(), startDate: DATE.optional(), endDate: DATE.optional() }, 'write',
  async ({ plans }, { wishId, ...dates }) => plans.convertWishToPlan(wishId, dates));

op('wish_delete', '删除愿望', { wishId: z.string() }, 'write', async ({ plans }, { wishId }) => { plans.removeWish(wishId); return { deleted: wishId }; });

// ---------- 菜品大类 ----------
op('categories_list', '菜品大类列表（新增菜品时 category 必须在其中）', {}, 'read', async ({ store }) => store.loadState().categories);
op('categories_add', '新增一个菜品大类（已存在则忽略）', { name: z.string().min(1) }, 'write',
  async ({ store }, { name }) => { store.updateState(state => { if (!state.categories.includes(name.trim())) state.categories.push(name.trim()); }); return store.loadState().categories; });

// ---------- 菜品 / 菜单 ----------
op('dishes_list', '菜品列表（可按日期查看哪些已安排 / 已做好）', { date: DATE.optional() }, 'read',
  async ({ store, schedule }, { date }) => store.loadState().dishes.map(dish => ({ id: dish.id, name: dish.name, category: dish.category, wantedBy: dish.wantedBy, note: dish.note,
    ingredients: dish.ingredients, planDates: schedule.planDatesOf(dish), doneDates: schedule.doneDatesOf(dish), ...(date ? { planned: schedule.isPlannedOn(dish, date), done: schedule.isDoneOn(dish, date) } : {}) })));

op('dish_add', '新增一道菜（wantedBy 至少一人；category 需在菜品大类中）', {
  name: z.string().min(1), category: z.string(), note: z.string().default(''), ingredients: z.array(z.string()).default([]),
  wantedBy: z.array(WHO).min(1), plate: z.enum(['sage', 'cream', 'pink', 'blue']).default('sage')
}, 'write', async ({ store }, { name, category, note, ingredients, wantedBy, plate }) => {
  const state = store.loadState();
  if (!state.categories.includes(category)) throw new Error(`菜品大类「${category}」不存在，可选：${state.categories.join('、')}`);
  const dish = { id: `d-${Date.now()}`, name: name.trim(), category, wantedBy, image: '/assets/dishes/dish-1.png', plate, note, planDates: [], doneDates: [], ingredients };
  store.updateState(next => next.dishes.push(dish));
  return dish;
});

op('dish_update', '修改一道菜（只传需要改的）', {
  dishId: z.string(), name: z.string().min(1).optional(), category: z.string().optional(), note: z.string().optional(),
  ingredients: z.array(z.string()).optional(), wantedBy: z.array(WHO).min(1).optional(), plate: z.enum(['sage', 'cream', 'pink', 'blue']).optional()
}, 'write', async ({ store }, { dishId, ...fields }) => {
  mustFind(store.loadState().dishes, dishId, '菜品');
  store.updateState(state => Object.assign(state.dishes.find(dish => dish.id === dishId), fields));
  return store.loadState().dishes.find(dish => dish.id === dishId);
});

op('dish_delete', '删除一道菜', { dishId: z.string() }, 'write',
  async ({ store }, { dishId }) => { mustFind(store.loadState().dishes, dishId, '菜品'); store.updateState(state => { state.dishes = state.dishes.filter(dish => dish.id !== dishId); }); return { deleted: dishId }; });

op('dish_schedule', '把菜安排到某天（remove=true 取消那天的安排）', { dishId: z.string(), date: DATE, remove: z.boolean().default(false) }, 'write',
  async ({ store, schedule }, { dishId, date, remove }) => {
    mustFind(store.loadState().dishes, dishId, '菜品');
    store.updateState(state => { const dish = state.dishes.find(item => item.id === dishId); if (remove) schedule.removePlanDate(dish, date); else schedule.addPlanDate(dish, date); });
    return { dishId, date, planDates: schedule.planDatesOf(store.loadState().dishes.find(dish => dish.id === dishId)) };
  });

op('meal_complete', '记录某天「做完了」：写历史、按菜谱扣冰箱、当天标记已做好', { date: DATE, dishIds: z.array(z.string()).min(1) }, 'write',
  async ({ store, meal }, { date, dishIds }) => {
    const dishes = store.loadState().dishes.filter(dish => dishIds.includes(dish.id));
    if (dishes.length !== dishIds.length) throw new Error('有 dishId 不存在');
    store.updateState(state => meal.completeMeal(state, dishes, date));
    return { date, completed: dishes.map(dish => dish.name) };
  });

op('meal_undo', '撤销某天误点的「做完了」（冰箱扣减不自动退回）', { date: DATE, dishIds: z.array(z.string()).min(1) }, 'write',
  async ({ store, meal }, { date, dishIds }) => { store.updateState(state => meal.undoMeal(state, dishIds, date)); return { date, undone: dishIds }; });

op('history_list', '吃饭记录（可按日期范围过滤，默认最近 30 天）', { from: DATE.optional(), to: DATE.optional(), limit: z.number().int().positive().default(50) }, 'read',
  async ({ store }, { from, to, limit }) => {
    const state = store.loadState();
    const dishes = new Map(state.dishes.map(dish => [dish.id, dish.name]));
    const start = from || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    return state.history.filter(item => (!from || (item.date || '') >= from) && (!to || (item.date || '') <= to) && (item.date || '') >= start)
      .slice(0, limit).map(item => ({ ...item, dishName: dishes.get(item.dishId) || '(已删除)' }));
  });

// ---------- 冰箱 ----------
const stockView = item => ({ id: item.id, name: item.name, quantity: item.quantity, expiryDate: item.expiryDate, daysLeft: Math.round((new Date(`${item.expiryDate}T00:00:00`) - new Date(`${today()}T00:00:00`)) / 86400000) });
op('inventory_list', '冰箱存货，按到期时间排序（daysLeft 为负表示已过期）', {}, 'read',
  async ({ store }) => store.loadState().inventory.slice().sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)).map(stockView));

op('inventory_add', '添加存货（需给数量和到期日，如 "2个" / "1包"）', { name: z.string().min(1), quantity: z.string().min(1), expiryDate: DATE }, 'write',
  async ({ store }, item) => {
    const stock = { id: `s-${Date.now()}`, name: item.name.trim(), quantity: item.quantity.trim(), expiryDate: item.expiryDate };
    store.updateState(state => state.inventory.push(stock));
    return stock;
  });

op('inventory_update', '修改存货（只传需要改的）', { itemId: z.string(), name: z.string().min(1).optional(), quantity: z.string().min(1).optional(), expiryDate: DATE.optional() }, 'write',
  async ({ store }, { itemId, ...fields }) => { mustFind(store.loadState().inventory, itemId, '存货'); store.updateState(state => Object.assign(state.inventory.find(item => item.id === itemId), fields)); return stockView(store.loadState().inventory.find(item => item.id === itemId)); });

op('inventory_delete', '删除存货', { itemId: z.string() }, 'write',
  async ({ store }, { itemId }) => { mustFind(store.loadState().inventory, itemId, '存货'); store.updateState(state => { state.inventory = state.inventory.filter(item => item.id !== itemId); }); return { deleted: itemId }; });

// ---------- 动态 ----------
op('activities_list', '最近动态', { limit: z.number().int().positive().default(10) }, 'read',
  async ({ plans }, { limit }) => plans.recentActivities(limit));

async function execute(name, rawArgs) {
  const operation = ops.find(item => item.name === name);
  if (!operation) throw new Error(`未知操作 ${name}`);
  const args = operation.schema.parse(rawArgs || {});
  const { result, revision, kitchen } = await withKitchen(operation.mode, (services, ctx) => operation.run(services, args, ctx));
  return { ok: true, revision, result };
}

module.exports = { ops, execute };
