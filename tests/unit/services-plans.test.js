const { createWxMock, freshRequire } = require('../helpers/wx-mock');

const STORE_PATH = '../../miniprogram/services/store';
const PLANS_PATH = '../../miniprogram/services/plans';

function setup() {
  const wxMock = createWxMock();
  const store = freshRequire(STORE_PATH, wxMock);
  const plans = freshRequire(PLANS_PATH, wxMock);
  return { wxMock, store, plans };
}

describe('services/store', () => {
  test('首次加载播种默认数据并写入 storage', () => {
    const { wxMock, store } = setup();
    const state = store.loadState();
    expect(state.version).toBe(6);
    expect(state.dishes.length).toBeGreaterThan(0);
    expect(state.plans.map(plan => plan.id)).toEqual(['plan-xinjiang']);
    expect(state.wishes.length).toBeGreaterThan(0);
    expect(wxMock.setStorageSync).toHaveBeenCalled();
  });

  test('v6 迁移：旧版本的搬家/纪念日计划被清空，愿望保留', () => {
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
    expect(migrated.plans.map(plan => plan.id)).toEqual(['plan-xinjiang']);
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

  test('createPlan 校验标题并支持新疆模板/生活清单种子', () => {
    const { store, plans } = setup();
    expect(() => plans.createPlan({ title: '  ' })).toThrow('先给计划起个名字');

    const fromTemplate = plans.createPlan({ title: '环游新疆', useXinjiangTemplate: true });
    expect(fromTemplate.title).toBe('环游新疆');
    expect(fromTemplate.itinerary).toHaveLength(12);
    expect(fromTemplate.id).not.toBe('plan-xinjiang');

    const lifePlan = plans.createPlan({ title: '搬家', type: 'life' });
    expect(lifePlan.checklist.length).toBeGreaterThanOrEqual(10);
    expect(lifePlan.typeLabel).toBe('生活');

    expect(store.loadState().activities[0].text).toBe('我新建了计划「搬家」');
  });

  test('toggleTodo / toggleChecklistItem / toggleBookingStatus / saveFormAnswer', () => {
    const { plans, store } = setup();
    const plan = plans.getPlan('plan-xinjiang');
    const todo = plan.todos[0];
    const item = plan.checklist[0];
    const booking = plan.bookings.find(entry => entry.status === 'pending') || plan.bookings[0];

    plans.toggleTodo('plan-xinjiang', todo.id);
    plans.toggleChecklistItem('plan-xinjiang', item.id);
    plans.toggleBookingStatus('plan-xinjiang', booking.id);

    const after = plans.getPlan('plan-xinjiang');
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
    plans.saveFormAnswer('plan-xinjiang', form.id, question.id, '想要');
    const savedForm = plans.getPlan('plan-xinjiang').forms.find(entry => entry.id === form.id);
    expect(savedForm.questions.find(entry => entry.id === question.id).answer).toBe('想要');
    expect(savedForm.updatedAt).toBeTruthy();
  });

  test('预算条目新增与勾选', () => {
    const { plans } = setup();
    const plan = plans.getPlan('plan-xinjiang');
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

  test('markPlanDone 在完成与重新打开之间切换', () => {
    const { plans } = setup();
    plans.markPlanDone('plan-xinjiang');
    expect(plans.getPlan('plan-xinjiang').status).toBe('done');
    plans.markPlanDone('plan-xinjiang');
    expect(plans.getPlan('plan-xinjiang').status).toBe('active');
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
