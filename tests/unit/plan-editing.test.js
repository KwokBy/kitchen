const { createWxMock, freshRequire } = require('../helpers/wx-mock');

let store;
let plans;
let editing;
let plan;
beforeEach(() => {
  store = freshRequire('../../miniprogram/services/store', createWxMock());
  plans = require('../../miniprogram/services/plans');
  editing = require('../../miniprogram/services/plan-editing');
  plan = plans.createPlan({ title: '周末', type: 'custom' });
});

test('计划标题、类型、日期、备注可修改并保留内容和完成状态', () => {
  plans.addTodo(plan.id, { title: '买票' });
  plans.markPlanDone(plan.id);
  editing.saveEntry(plan.id, 'plan', '', { title: ' 新行程 ', type: 'travel', startDate: '2026-12-01', endDate: '2026-12-03', note: '新的备注' });
  expect(plans.getPlan(plan.id)).toMatchObject({ title: '新行程', typeLabel: '旅行', status: 'done', startDate: '2026-12-01', note: '新的备注' });
  expect(plans.getPlan(plan.id).todos).toHaveLength(1);
  expect(() => editing.saveEntry(plan.id, 'plan', '', { endDate: '2026-11-01' })).toThrow('结束日期');
  expect(() => editing.saveEntry(plan.id, 'plan', '', { startDate: '2026-02-30' })).toThrow('无效');
});

test.each([
  ['todos', { title: '订票', owner: 'partner', dueDate: '' }, { title: '改签' }, 'done'],
  ['checklist', { name: '水', category: '食品', quantity: '2瓶', owner: 'partner', needBuy: true }, { name: '矿泉水' }, 'packed'],
  ['bookings', { title: '酒店', typeLabel: '住宿', amount: '123.45', date: '2026-12-01', endDate: '2026-12-03' }, { title: '新酒店', amount: '200' }, 'status'],
  ['budget', { name: '交通', amount: '50' }, { name: '火车票', amount: '100' }, 'paid']
])('%s 条目支持新增、编辑和删除，编辑不重置状态', (kind, fields, changes, status) => {
  const id = editing.saveEntry(plan.id, kind, '', fields);
  store.updateState(state => {
    const current = state.plans[0];
    const entries = kind === 'budget' ? current.budget.entries : current[kind];
    entries[0][status] = status === 'status' ? 'confirmed' : true;
  });
  editing.saveEntry(plan.id, kind, id, changes);
  const entry = editing.getEntry(plan.id, kind, id);
  expect(entry[status]).toBe(status === 'status' ? 'confirmed' : true);
  expect(entry[changes.name ? 'name' : 'title']).toBe(changes.name || changes.title);
  editing.removeEntry(plan.id, kind, id);
  const saved = plans.getPlan(plan.id);
  expect(kind === 'budget' ? saved.budget.entries : saved[kind]).toEqual([]);
  if (kind === 'budget') expect(saved.budget.total).toBe(0);
});

test('预算编辑重算总额，拒绝负数和非有限数', () => {
  const id = editing.saveEntry(plan.id, 'budget', '', { name: '车费', amount: 10 });
  editing.saveEntry(plan.id, 'budget', id, { amount: 12.34 });
  expect(plans.getPlan(plan.id).budget.total).toBe(12.34);
  [-1, 'Infinity', 'NaN', 0].forEach(amount => {
    expect(() => editing.saveEntry(plan.id, 'budget', id, { amount })).toThrow();
  });
  expect(plans.getPlan(plan.id).budget.total).toBe(12.34);
  expect(() => plans.addBooking(plan.id, { title: '酒店', amount: -1 })).toThrow();
});

test('从空计划维护行程，按日期排序，删除后天数连续', () => {
  const later = editing.saveEntry(plan.id, 'itinerary', '', { title: '第二天', city: '广州', date: '2026-12-02', scenes: '公园\n博物馆' });
  const first = editing.saveEntry(plan.id, 'itinerary', '', { title: '第一天', city: '深圳', date: '2026-12-01' });
  expect(plans.getPlan(plan.id).itinerary.map(item => item.id)).toEqual([first, later]);
  expect(editing.getEntry(plan.id, 'itinerary', later).scenes).toEqual(['公园', '博物馆']);
  editing.saveEntry(plan.id, 'itinerary', later, { traffic: '地铁', stay: '酒店' });
  editing.removeEntry(plan.id, 'itinerary', first);
  expect(plans.getPlan(plan.id).itinerary[0]).toMatchObject({ day: 1, traffic: '地铁' });
  editing.removeEntry(plan.id, 'itinerary', later);
  expect(plans.getPlan(plan.id).itinerary).toEqual([]);
});

test('仅有 day 序号的旧行程可按序号编辑，补 id 且不影响其他天', () => {
  const { buildSamplePlan } = require('../helpers/plan-fixture');
  store.updateState(state => { state.plans = [buildSamplePlan()]; });
  editing.saveEntry('plan-sample', 'itinerary', '1', { city: '北京' });
  const updated = plans.getPlan('plan-sample');
  expect(updated.itinerary[0].city).toBe('北京');
  expect(updated.itinerary).toHaveLength(3);
  expect(updated.itinerary[1]).toMatchObject({ day: 2, city: '海边小镇' });
  expect(updated.itinerary.every(item => item.id)).toBe(true);
});

test('问卷和问题完整增删改，保留有效答案', () => {
  const formId = editing.saveEntry(plan.id, 'forms', '', { title: '出行偏好', owner: 'partner' });
  expect(plans.progressOf(plans.getPlan(plan.id)).percent).toBe(0);
  const id = editing.saveEntry(plan.id, 'questions', '', { label: '交通方式', type: 'choice', options: '火车\n飞机' }, formId);
  plans.saveFormAnswer(plan.id, formId, id, '火车');
  editing.saveEntry(plan.id, 'questions', id, { label: '想坐什么' }, formId);
  expect(editing.getEntry(plan.id, 'questions', id, formId).answer).toBe('火车');
  editing.saveEntry(plan.id, 'questions', id, { options: '汽车\n步行' }, formId);
  expect(editing.getEntry(plan.id, 'questions', id, formId).answer).toBe('');
  expect(() => editing.saveEntry(plan.id, 'questions', id, { options: '汽车' }, formId)).toThrow('至少');
  editing.removeEntry(plan.id, 'questions', id, formId);
  expect(editing.getEntry(plan.id, 'forms', formId).questions).toEqual([]);
  editing.removeEntry(plan.id, 'forms', formId);
  expect(plans.getPlan(plan.id).forms).toEqual([]);
});

test('删除计划释放愿望关联，可以重新转为计划且不复活旧模板', () => {
  plans.addWish({ title: '看日出' });
  const wish = plans.listWishes('all')[0];
  const converted = plans.convertWishToPlan(wish.id);
  editing.removePlan(converted.id);
  expect(plans.listWishes('all')[0].convertedPlanId).toBe('');
  expect(plans.getPlan(converted.id)).toBeNull();
  expect(plans.convertWishToPlan(wish.id).id).not.toBe(converted.id);
  editing.removePlan(plan.id);
  expect(plans.getPlan(plan.id)).toBeNull();
});

test('愿望可修改且保留归属和计划关联，取消双方喜欢后仍在全部列表', () => {
  plans.addWish({ title: '看日出', category: '活动' });
  const wish = plans.listWishes('all')[0];
  const converted = plans.convertWishToPlan(wish.id);
  plans.updateWish(wish.id, { title: '看日落', category: '旅行', note: '海边' });
  const updated = plans.listWishes('all')[0];
  expect(updated).toMatchObject({ id: wish.id, title: '看日落', note: '海边', convertedPlanId: converted.id, wantedBy: ['me'] });
  plans.toggleWishLike(wish.id, 'me');
  expect(plans.listWishes('all')).toHaveLength(1);
  expect(plans.listWishes('me')).toHaveLength(0);
});

test('普通生活和纪念日计划不自动植入搬家任务或日期', () => {
  const life = plans.createPlan({ title: '周末打扫', type: 'life' });
  const anniversary = plans.createPlan({ title: '纪念日', type: 'anniversary' });
  expect(life.checklist).toEqual([]);
  expect(anniversary.startDate).toBe('');
});

test('未知计划或已删除条目不能被编辑操作重新创建', () => {
  expect(() => editing.saveEntry('missing', 'plan', '', { title: '无效' })).toThrow('不存在');
  expect(() => editing.saveEntry(plan.id, 'todos', 'deleted', { title: '无效' })).toThrow('不存在');
});
