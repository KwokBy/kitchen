const { createWxMock, freshRequire } = require('../helpers/wx-mock');

const STORE_PATH = '../../miniprogram/services/store';
const PLANS_PATH = '../../miniprogram/services/plans';

function setup(seed = true) {
  const wxMock = createWxMock();
  const store = freshRequire(STORE_PATH, wxMock);
  const plans = freshRequire(PLANS_PATH, wxMock);
  const editing = freshRequire('../../miniprogram/services/plan-editing', wxMock);
  if (seed) {
    const { buildSamplePlan, buildWishes } = require('../helpers/plan-fixture');
    store.updateState(state => { state.plans = [buildSamplePlan()]; state.wishes = buildWishes(); });
  }
  return { wxMock, store, plans, editing };
}

describe('services/store', () => {
  test('首次加载不强制植入计划、愿望和虚构动态', () => {
    const { wxMock, store } = setup(false);
    const state = store.loadState();
    expect(state.version).toBe(7);
    expect(state.dishes.length).toBeGreaterThan(0);
    expect(state.plans).toEqual([]);
    expect(state.wishes).toEqual([]);
    expect(state.activities).toEqual([]);
    expect(wxMock.setStorageSync).toHaveBeenCalled();
  });

  test('v5 升级保留旧计划与愿望，并给没有板块的计划补空板块', () => {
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
    expect(migrated.version).toBe(7);
    expect(migrated.plans).toEqual([{ id: 'plan-move', status: 'draft', blocks: [] }, { id: 'plan-anniversary', status: 'active', blocks: [] }]);
    expect(migrated.wishes[0].id).toBe('w-kept');
  });

  test('v6 升级把写死的待办/物资/预订/行程/问卷/预算迁移成板块', () => {
    const { wxMock, store } = setup();
    const seeded = store.loadState();
    const legacy = {
      ...seeded,
      version: 6,
      plans: [{
        id: 'plan-xinjiang', title: '已经改过', status: 'active', startDate: '2026-09-24',
        itinerary: [{ day: 1, date: '2026-09-24', city: '乌鲁木齐', title: '落地', scenes: [] }],
        bookings: [{ id: 'b1', title: '机票', status: 'booked', statusLabel: '已出票' }],
        todos: [{ id: 't1', title: '订住宿', owner: 'partner', dueDate: '2026-09-10', done: true }],
        checklist: [{ id: 'c1', name: '身份证', quantity: '2张', owner: 'me', packed: true, needBuy: false, note: '随身' }],
        forms: [{ id: 'f1', title: '旅拍问卷', owner: 'me', updatedAt: '2026-09-01', questions: [{ id: 'q1', label: '身高', type: 'text', answer: '175' }] }],
        budget: { total: 300, entries: [{ id: 'e1', name: '油费', amount: 300, paid: false }] }
      }]
    };
    wxMock.storage.set('xiguifei-kitchen-v1', JSON.parse(JSON.stringify(legacy)));
    const [plan] = store.loadState().plans;
    expect(plan.version).toBeUndefined();
    expect(plan.blocks.map(block => [block.kind, block.title])).toEqual([['itinerary', '行程'], ['bookings', '预订'], ['list', '待办'], ['list', '物资'], ['form', '旅拍问卷'], ['budget', '预算']]);
    expect(plan.blocks[2].items[0]).toEqual({ id: 't1', title: '订住宿', owner: 'partner', dueDate: '2026-09-10', done: true, note: '' });
    expect(plan.blocks[3].items[0]).toEqual({ id: 'c1', title: '身份证 · 2张', owner: 'me', dueDate: '', done: true, note: '随身' });
    expect(plan.blocks[4].questions[0].answer).toBe('175');
    expect(plan.blocks[5].entries).toEqual(legacy.plans[0].budget.entries);
    ['todos', 'checklist', 'bookings', 'itinerary', 'forms', 'budget'].forEach(key => expect(plan[key]).toBeUndefined());
    // 再次加载不会重复迁移
    expect(store.loadState().plans[0].blocks).toHaveLength(6);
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
  const block = (plan, kind) => plan.blocks.find(item => item.kind === kind);

  test('progressOf 统计清单项、预订和问卷题；笔记/行程/预算不计入', () => {
    const { plans } = setup();
    const progress = plans.progressOf({ blocks: [
      { kind: 'notes', body: 'x' },
      { kind: 'list', items: [{ done: true }, { done: false }] },
      { kind: 'list', items: [{ done: true }] },
      { kind: 'bookings', items: [{ status: 'confirmed' }, { status: 'pending' }] },
      { kind: 'itinerary', days: [{ day: 1 }] },
      { kind: 'form', questions: [{ answer: 'x' }, { answer: '' }] }
    ] });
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

  test('createPlan 只要求名称，类型/日期可选，板块从空开始', () => {
    const { store, plans } = setup();
    expect(() => plans.createPlan({ title: '  ' })).toThrow('先给计划起个名字');

    const travel = plans.createPlan({ title: ' 周末去看海 ', type: 'travel', startDate: '2026-12-05', endDate: '2026-12-06' });
    expect(travel).toMatchObject({ title: '周末去看海', typeLabel: '旅行', startDate: '2026-12-05', endDate: '2026-12-06', blocks: [] });
    expect(travel.id).not.toBe('plan-sample');

    const free = plans.createPlan({ title: '装修记事' });
    expect(free).toMatchObject({ type: 'custom', typeLabel: '自定义', startDate: '', endDate: '', blocks: [] });
    expect(store.loadState().activities[0].text).toBe('我新建了计划「装修记事」');
  });

  test('板块可添加、改名、移动、删除；同一类型可以多个', () => {
    const { plans } = setup();
    const plan = plans.getPlan('plan-sample');
    const before = plan.blocks.length;
    const note = plans.addBlock(plan.id, 'notes', '');
    expect(note.title).toBe('笔记');
    plans.addBlock(plan.id, 'notes', ' 吃什么 ');
    plans.updateBlock(plan.id, note.id, { title: '住哪儿' });
    expect(plans.getPlan(plan.id).blocks).toHaveLength(before + 2);
    expect(plans.getPlan(plan.id).blocks.slice(-2).map(item => item.title)).toEqual(['住哪儿', '吃什么']);
    plans.moveBlock(plan.id, note.id, -1); // 和前一个板块（预算）换位
    expect(plans.getPlan(plan.id).blocks.slice(-3).map(item => item.title)).toEqual(['住哪儿', '预算', '吃什么']);
    plans.moveBlock(plan.id, note.id, 1);
    expect(plans.getPlan(plan.id).blocks.slice(-3).map(item => item.title)).toEqual(['预算', '住哪儿', '吃什么']);
    plans.moveBlock(plan.id, note.id, 1);
    expect(plans.getPlan(plan.id).blocks.slice(-3).map(item => item.title)).toEqual(['预算', '吃什么', '住哪儿']);
    plans.moveBlock(plan.id, note.id, 1); // 已经在末尾，不动
    expect(plans.getPlan(plan.id).blocks.slice(-1)[0].title).toBe('住哪儿');
    plans.removeBlock(plan.id, note.id);
    expect(plans.getPlan(plan.id).blocks.some(item => item.id === note.id)).toBe(false);
    expect(() => plans.addBlock(plan.id, 'nope')).toThrow('不支持的板块类型');
  });

  test('清单项：新增、勾选、删除；预约/物资用同一种清单', () => {
    const { plans, editing } = setup();
    const plan = plans.getPlan('plan-sample');
    const todos = block(plan, 'list');
    expect(() => plans.addListItem(plan.id, todos.id, {})).toThrow('先写内容');
    plans.addListItem(plan.id, todos.id, { title: ' 订 9/29 的住宿 ', owner: 'partner', dueDate: '2026-09-10' });
    const added = plans.getPlan(plan.id).blocks.find(item => item.id === todos.id).items.slice(-1)[0];
    expect(added).toMatchObject({ title: '订 9/29 的住宿', owner: 'partner', dueDate: '2026-09-10', done: false, note: '' });
    plans.toggleListItem(plan.id, todos.id, added.id);
    expect(plans.getPlan(plan.id).blocks.find(item => item.id === todos.id).items.slice(-1)[0].done).toBe(true);
    editing.removeEntry(plan.id, 'list', added.id, todos.id);
    expect(plans.getPlan(plan.id).blocks.find(item => item.id === todos.id).items.some(item => item.id === added.id)).toBe(false);
  });

  test('预订：新增（含金额）、切换状态、删除', () => {
    const { plans, editing } = setup();
    const plan = plans.getPlan('plan-sample');
    const bookings = block(plan, 'bookings');
    expect(() => plans.addBooking(plan.id, bookings.id, {})).toThrow('先写预订名称');
    plans.addBooking(plan.id, bookings.id, { title: ' 乌市第一晚酒店 ', date: '2026-09-24', amount: '420' });
    plans.addBooking(plan.id, bookings.id, { title: '不确定金额的门票', date: '' });
    const items = plans.getPlan(plan.id).blocks.find(item => item.id === bookings.id).items;
    expect(items.slice(-2)[0]).toMatchObject({ title: '乌市第一晚酒店', date: '2026-09-24', amount: 420, status: 'pending', typeLabel: '其他' });
    expect(items.slice(-1)[0].amount).toBe(0);
    plans.toggleBookingStatus(plan.id, bookings.id, items.slice(-1)[0].id);
    expect(plans.getPlan(plan.id).blocks.find(item => item.id === bookings.id).items.slice(-1)[0]).toMatchObject({ status: 'confirmed', statusLabel: '已确认' });
    editing.removeEntry(plan.id, 'bookings', items.slice(-2)[0].id, bookings.id);
    expect(plans.getPlan(plan.id).blocks.find(item => item.id === bookings.id).items.some(item => item.title === '乌市第一晚酒店')).toBe(false);
  });

  test('预算：新增、勾选已付、总额随增删重算', () => {
    const { plans, editing } = setup();
    const plan = plans.getPlan('plan-sample');
    const budget = block(plan, 'budget');
    plans.addBudgetEntry(plan.id, budget.id, ' 气油费 ', '300');
    plans.addBudgetEntry(plan.id, budget.id, '', '100');
    plans.addBudgetEntry(plan.id, budget.id, '无效', '-5');
    let entries = plans.getPlan(plan.id).blocks.find(item => item.id === budget.id).entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: '气油费', amount: 300, paid: false });
    plans.addBudgetEntry(plan.id, budget.id, '门票', '200.5');
    expect(plans.budgetTotal(plans.getPlan(plan.id).blocks.find(item => item.id === budget.id))).toBe(500.5);
    plans.toggleBudgetEntry(plan.id, budget.id, entries[0].id);
    expect(plans.getPlan(plan.id).blocks.find(item => item.id === budget.id).entries[0].paid).toBe(true);
    editing.removeEntry(plan.id, 'budget', entries[0].id, budget.id);
    expect(plans.budgetTotal(plans.getPlan(plan.id).blocks.find(item => item.id === budget.id))).toBe(200.5);
  });

  test('问卷：回答会保存并更新时间', () => {
    const { plans } = setup();
    const form = block(plans.getPlan('plan-sample'), 'form');
    plans.saveFormAnswer('plan-sample', form.id, 'q1', '想要');
    const saved = block(plans.getPlan('plan-sample'), 'form');
    expect(saved.questions.find(question => question.id === 'q1').answer).toBe('想要');
    expect(saved.updatedAt).toBeTruthy();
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
