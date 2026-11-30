const { createWxMock, freshRequire } = require('../helpers/wx-mock');

const STORE_PATH = '../../miniprogram/services/store';
const PLANS_PATH = '../../miniprogram/services/plans';

function setup(seed = true) {
  const wxMock = createWxMock();
  const store = freshRequire(STORE_PATH, wxMock);
  const plans = freshRequire(PLANS_PATH, wxMock);
  if (seed) {
    const { buildSamplePlan, buildWishes } = require('../helpers/plan-fixture');
    store.updateState(state => { state.plans = [buildSamplePlan()]; state.wishes = buildWishes(); });
  }
  return { wxMock, store, plans };
}

describe('services/store', () => {
  test('首次加载不强制植入计划、愿望和虚构动态', () => {
    const { wxMock, store } = setup(false);
    const state = store.loadState();
    expect(state.version).toBe(6);
    expect(state.dishes.length).toBeGreaterThan(0);
    expect(state.plans).toEqual([]);
    expect(state.wishes).toEqual([]);
    expect(state.activities).toEqual([]);
    expect(wxMock.setStorageSync).toHaveBeenCalled();
  });

  test('v6 迁移：保留旧计划与愿望' , () => {
    const { wxMock, store } = setup();
    const seeded = store.loadState();
    const legacy = {
      ...seeded,
      version: 5,
      plans: [{ id: 'plan-move', status: 'draft' }, { id: 'plan-anniversary', status: 'active' }],
      wishes: [{ id: 'w-kept', title: '一起学做陶艺', wantedBy: ['me'], createdAt: '2026-09-01' }]
    };
    wxMock.storage.set('xiguifei-kitchen-v1', JSON.parse(JSON.stringify(legacy)));
    const migrated = store.loadState();
    expect(migrated.version).toBe(6);
    expect(migrated.plans).toEqual(legacy.plans);
    expect(migrated.wishes[0].id).toBe('w-kept');
  });

  test('再次加载读取缓存，不重播种', () => {
    const { store } = setup();
    const first = store.loadState();
    store.saveState({ ...first, plans: [] });
    const second = store.loadState();
    expect(second.plans).toEqual([]);
    expect(second.dishes.length).toBeGreaterThan(0);
  });

  test('updateState 修改会持久化', () => {
    const { wxMock, store } = setup();
    store.updateState(state => {
      state.wishes.unshift({ id: 'w-test', title: '测试愿望', wantedBy: ['me'] });
    });
    const reloaded = freshRequire(STORE_PATH, wxMock).loadState();
    expect(reloaded.wishes[0].id).toBe('w-test');
  });
});

describe('services/plans · 计划', () => {
  test('progressOf 汇总待办/物资/预订/问卷四类进度', () => {
    const { plans } = setup();
    const progress = plans.progressOf({
      todos: [{ done: true }, { done: false }],
      checklist: [{ packed: true }],
      bookings: [{ status: 'confirmed' }, { status: 'pending' }],
      forms: [{ questions: [{ answer: 'x' }, { answer: '' }] }]
    });
    expect(progress).toEqual({ total: 6, done: 3, remaining: 3, percent: 50 });
    expect(plans.progressOf({})).toEqual({ total: 0, done: 0, remaining: 0, percent: 0 });
  });

  test('countdownText 各分支', () => {
    const { plans } = setup();
    expect(plans.countdownText({ startDate: '' })).toBe('日期待定');
    const today = new Date();
    const fmt = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    expect(plans.countdownText({ startDate: fmt(today) })).toBe('就是今天');
    expect(plans.countdownText({ startDate: fmt(new Date(Date.now() - 86400000)) })).toBe('已经开始');
    const future = new Date(Date.now() + 5 * 86400000);
    expect(plans.countdownText({ startDate: fmt(future) })).toBe('距离开始还有 5 天');
  });

  test('dateRangeText 单日与区间', () => {
    const { plans } = setup();
    expect(plans.dateRangeText({ startDate: '2026-10-20', endDate: '2026-10-20', type: 'anniversary' })).toBe('10月20日');
    expect(plans.dateRangeText({ startDate: '2026-10-01', endDate: '2026-10-08', type: 'travel' })).toBe('10月1日 - 10月8日');
    expect(plans.dateRangeText({ startDate: '2026-10-01', type: 'travel' })).toBe('10月1日 出发');
  });

  test('sortedPlans 活跃在前、草稿次之、已完成最后', () => {
    const { store, plans } = setup();
    store.updateState(state => {
      state.plans = [
        { id: 'p-done', status: 'done', startDate: '2026-01-01' },
        { id: 'p-draft', status: 'draft', startDate: '2026-02-01' },
        { id: 'p-active', status: 'active', startDate: '2026-03-01' }
      ];
    });
    expect(plans.sortedPlans().map(plan => plan.id)).toEqual(['p-active', 'p-draft', 'p-done']);
  });

  test('createPlan 校验标题，新计划一律从空开始', () => {
    const { store, plans } = setup();
    expect(() => plans.createPlan({ title: '  ' })).toThrow('先给计划起个名字');

    const travel = plans.createPlan({ title: ' 周末去看海 ', type: 'travel', startDate: '2026-12-05', endDate: '2026-12-06' });
    expect(travel.title).toBe('周末去看海');
    expect(travel.typeLabel).toBe('旅行');
    expect(travel.startDate).toBe('2026-12-05');
    expect(travel.endDate).toBe('2026-12-06');
    expect([travel.todos, travel.checklist, travel.bookings, travel.itinerary, travel.forms]).toEqual([[], [], [], [], []]);
    expect(travel.id).not.toBe('plan-sample');

    const lifePlan = plans.createPlan({ title: '搬家', type: 'life' });
    expect(lifePlan.checklist).toEqual([]);
    expect(lifePlan.typeLabel).toBe('生活');

    expect(store.loadState().activities[0].text).toBe('我新建了计划「搬家」');
  });

  test('toggleTodo / toggleChecklistItem / toggleBookingStatus / saveFormAnswer', () => {
    const { plans, store } = setup();
    const plan = plans.getPlan('plan-sample');
    const todo = plan.todos[0];
    const item = plan.checklist[0];
    const booking = plan.bookings.find(entry => entry.status === 'pending') || plan.bookings[0];

    plans.toggleTodo('plan-sample', todo.id);
    plans.toggleChecklistItem('plan-sample', item.id);
    plans.toggleBookingStatus('plan-sample', booking.id);

    const after = plans.getPlan('plan-sample');
    expect(after.todos.find(entry => entry.id === todo.id).done).toBe(!todo.done);
    expect(after.checklist.find(entry => entry.id === item.id).packed).toBe(!item.packed);
    const afterBooking = after.bookings.find(entry => entry.id === booking.id);
    if (booking.status === 'pending') {
      expect(afterBooking.status).toBe('confirmed');
      expect(afterBooking.statusLabel).toBe('已确认');
    } else {
      expect(afterBooking.status).toBe('pending');
      expect(afterBooking.statusLabel).toBe('待支付');
    }

    const form = after.forms[0];
    const question = form.questions[0];
    plans.saveFormAnswer('plan-sample', form.id, question.id, '想要');
    const savedForm = plans.getPlan('plan-sample').forms.find(entry => entry.id === form.id);
    expect(savedForm.questions.find(entry => entry.id === question.id).answer).toBe('想要');
    expect(savedForm.updatedAt).toBeTruthy();
  });

  test('预算条目新增与勾选', () => {
    const { plans } = setup();
    const plan = plans.getPlan('plan-sample');
    const before = plan.budget.entries.length;
    plans.addBudgetEntry(plan.id, ' 气油费 ', '300');
    plans.addBudgetEntry(plan.id, '', '100');
    plans.addBudgetEntry(plan.id, '无效', '-5');
    const after = plans.getPlan(plan.id);
    expect(after.budget.entries).toHaveLength(before + 1);
    const entry = after.budget.entries[after.budget.entries.length - 1];
    expect(entry.name).toBe('气油费');
    expect(entry.paid).toBe(false);
    plans.toggleBudgetEntry(plan.id, entry.id);
    expect(plans.getPlan(plan.id).budget.entries.find(item => item.id === entry.id).paid).toBe(true);
  });

  test('预算总额随增删重算', () => {
    const { plans } = setup();
    const plan = plans.getPlan('plan-sample');
    plans.addBudgetEntry(plan.id, '气油费', '300');
    plans.addBudgetEntry(plan.id, '门票', '200');
    expect(plans.getPlan(plan.id).budget.total).toBe(500);
    const entry = plans.getPlan(plan.id).budget.entries[plans.getPlan(plan.id).budget.entries.length - 1];
    plans.removeBudgetEntry(plan.id, entry.id);
    const after = plans.getPlan(plan.id);
    expect(after.budget.entries.some(item => item.id === entry.id)).toBe(false);
    expect(after.budget.total).toBe(300);
  });

  test('预订可新增（含金额）与删除', () => {
    const { plans } = setup();
    expect(() => plans.addBooking('plan-sample', {})).toThrow('先写预订名称');
    plans.addBooking('plan-sample', { title: ' 乌市第一晚酒店 ', date: '2026-09-24', amount: '420' });
    plans.addBooking('plan-sample', { title: '不确定金额的门票', date: '' });
    const plan = plans.getPlan('plan-sample');
    const added = plan.bookings[plan.bookings.length - 2];
    expect(added.title).toBe('乌市第一晚酒店');
    expect(added.date).toBe('2026-09-24');
    expect(added.amount).toBe(420);
    expect(added.status).toBe('pending');
    const noAmount = plan.bookings[plan.bookings.length - 1];
    expect(noAmount.amount).toBe(0);
    plans.removeBooking('plan-sample', added.id);
    expect(plans.getPlan('plan-sample').bookings.some(entry => entry.id === added.id)).toBe(false);
  });

  test('待办可新增与删除', () => {
    const { plans } = setup();
    expect(() => plans.addTodo('plan-sample', {})).toThrow('先写待办内容');
    plans.addTodo('plan-sample', { title: ' 订 9/29 的住宿 ', owner: 'partner', dueDate: '2026-09-10' });
    const plan = plans.getPlan('plan-sample');
    const added = plan.todos[plan.todos.length - 1];
    expect(added.title).toBe('订 9/29 的住宿');
    expect(added.owner).toBe('partner');
    expect(added.dueDate).toBe('2026-09-10');
    expect(added.done).toBe(false);
    plans.addTodo('plan-sample', { title: '不限期的事' });
    const afterSecond = plans.getPlan('plan-sample');
    expect(afterSecond.todos[afterSecond.todos.length - 1].dueDate).toBe('');
    plans.removeTodo('plan-sample', added.id);
    expect(plans.getPlan('plan-sample').todos.some(entry => entry.id === added.id)).toBe(false);
  });

  test('物资条目可删除', () => {
    const { plans } = setup();
    const item = plans.getPlan('plan-sample').checklist[0];
    plans.removeChecklistItem('plan-sample', item.id);
    expect(plans.getPlan('plan-sample').checklist.some(entry => entry.id === item.id)).toBe(false);
  });

  test('markPlanDone 在完成与重新打开之间切换', () => {
    const { plans } = setup();
    plans.markPlanDone('plan-sample');
    expect(plans.getPlan('plan-sample').status).toBe('done');
    plans.markPlanDone('plan-sample');
    expect(plans.getPlan('plan-sample').status).toBe('active');
  });
});

describe('services/plans · 愿望与动态', () => {
  test('addWish 默认标记「我想要」并记录动态', () => {
    const { store, plans } = setup();
    plans.addWish({ title: ' 一起看极光 ', category: '旅行', note: '冬天去漠河' });
    const wish = store.loadState().wishes.find(item => item.title === '一起看极光');
    expect(wish.wantedBy).toEqual(['me']);
    expect(wish.convertedPlanId).toBe('');
    expect(store.loadState().activities[0].text).toContain('一起看极光');
    expect(() => plans.addWish({ title: '' })).toThrow('先写下想做的事');
  });

  test('listWishes 按 me/partner/both 过滤', () => {
    const { plans } = setup();
    expect(plans.listWishes('me').every(wish => wish.wantedBy.includes('me'))).toBe(true);
    expect(plans.listWishes('partner').every(wish => wish.wantedBy.includes('partner'))).toBe(true);
    plans.listWishes('both').forEach(wish => {
      expect(wish.wantedBy).toEqual(expect.arrayContaining(['me', 'partner']));
    });
  });

  test('toggleWishLike 双向标记后进入 both 视图', () => {
    const { plans } = setup();
    const wish = plans.listWishes('me').find(item => !item.wantedBy.includes('partner'));
    expect(plans.toggleWishLike(wish.id, 'partner')).toBe(true);
    expect(plans.toggleWishLike(wish.id, 'partner')).toBe(false);
    expect(plans.listWishes('both').some(item => item.id === wish.id)).toBe(false);
    expect(plans.toggleWishLike(wish.id, 'partner')).toBe(true);
    expect(plans.listWishes('both').some(item => item.id === wish.id)).toBe(true);
  });

  test('convertWishToPlan 生成计划并回写 convertedPlanId（幂等）', () => {
    const { plans } = setup();
    const wish = plans.listWishes('all').find(item => !item.convertedPlanId);
    const plan = plans.convertWishToPlan(wish.id, { startDate: '2026-11-01', endDate: '2026-11-03' });
    expect(plan).toBeTruthy();
    expect(plan.title).toBe(wish.title);
    expect(plans.getPlan(plan.id)).toBeTruthy();
    const wishAfter = plans.listWishes('all').find(item => item.id === wish.id);
    expect(wishAfter.convertedPlanId).toBe(plan.id);
    expect(plans.convertWishToPlan(wish.id).id).toBe(plan.id);
  });

  test('removeWish 删除愿望', () => {
    const { plans } = setup();
    const wish = plans.listWishes('all')[0];
    plans.removeWish(wish.id);
    expect(plans.listWishes('all').some(item => item.id === wish.id)).toBe(false);
  });

  test('recordActivity 新到旧排列且 recentActivities 限制条数', () => {
    const { store, plans } = setup();
    plans.recordActivity('plan', '第一条');
    plans.recordActivity('plan', '第二条', 'partner');
    const activities = store.loadState().activities;
    expect(activities[0].text).toBe('第二条');
    expect(activities[0].actor).toBe('partner');
    expect(plans.recentActivities(2)).toHaveLength(2);
  });
});
