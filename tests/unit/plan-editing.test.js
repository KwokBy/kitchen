const { createWxMock, freshRequire } = require('../helpers/wx-mock');

let store;
let plans;
let editing;
let plan;
let blockId;
beforeEach(() => {
  store = freshRequire('../../miniprogram/services/store', createWxMock());
  plans = require('../../miniprogram/services/plans');
  editing = require('../../miniprogram/services/plan-editing');
  plan = plans.createPlan({ title: '周末', type: 'custom' });
});
function addBlock(kind, title) {
  return plans.addBlock(plan.id, kind, title).id;
}
const COLLECTION = { list: 'items', bookings: 'items', budget: 'entries', itinerary: 'days', questions: 'questions' };
const blockIn = (planObject, id) => planObject.blocks.find(item => item.id === (id || blockId));
const entriesOf = kind => blockIn(plans.getPlan(plan.id))[COLLECTION[kind]];
const blockInState = (state, id) => state.plans.find(item => item.id === plan.id).blocks.find(item => item.id === (id || blockId));

test('计划标题、类型、日期、备注可修改并保留内容和完成状态', () => {
  blockId = addBlock('list', '待办');
  plans.addListItem(plan.id, blockId, { title: '买票' });
  plans.markPlanDone(plan.id);
  editing.saveEntry(plan.id, 'plan', '', { title: ' 新行程 ', type: 'travel', startDate: '2026-12-01', endDate: '2026-12-03', note: '新的备注' });
  expect(plans.getPlan(plan.id)).toMatchObject({ title: '新行程', typeLabel: '旅行', status: 'done', startDate: '2026-12-01', note: '新的备注' });
  expect(entriesOf('list')).toHaveLength(1);
  expect(() => editing.saveEntry(plan.id, 'plan', '', { endDate: '2026-11-01' })).toThrow('结束日期');
  expect(() => editing.saveEntry(plan.id, 'plan', '', { startDate: '2026-02-30' })).toThrow('无效');
  editing.saveEntry(plan.id, 'plan', '', { type: '' });
  expect(plans.getPlan(plan.id).typeLabel).toBe('自定义');
});

test('板块名称与笔记正文可编辑，删除板块连同内容一起消失', () => {
  blockId = addBlock('notes', '');
  expect(plans.getPlan(plan.id).blocks[0].title).toBe('笔记');
  editing.saveEntry(plan.id, 'block', blockId, { title: ' 想吃的店 ' });
  editing.saveEntry(plan.id, 'notes', blockId, { body: '渔港烧烤\n早茶' });
  expect(plans.getPlan(plan.id).blocks[0]).toMatchObject({ title: '想吃的店', body: '渔港烧烤\n早茶' });
  editing.removeEntry(plan.id, 'notes', blockId);
  expect(plans.getPlan(plan.id).blocks).toEqual([]);
  expect(() => editing.saveEntry(plan.id, 'block', 'missing', { title: 'x' })).toThrow('板块不存在');
});

test.each([
  ['list', { title: '订票', owner: 'partner', dueDate: '' }, { title: '改签' }, 'done'],
  ['bookings', { title: '酒店', typeLabel: '住宿', amount: '123.45', date: '2026-12-01', endDate: '2026-12-03' }, { title: '新酒店', amount: '200' }, 'status'],
  ['budget', { name: '交通', amount: '50' }, { name: '火车票', amount: '100' }, 'paid']
])('%s 条目支持新增、编辑和删除，编辑不重置状态', (kind, fields, changes, status) => {
  blockId = addBlock(kind);
  const id = editing.saveEntry(plan.id, kind, '', fields, blockId);
  store.updateState(state => { blockInState(state)[COLLECTION[kind]][0][status] = status === 'status' ? 'confirmed' : true; });
  editing.saveEntry(plan.id, kind, id, changes, blockId);
  const entry = editing.getEntry(plan.id, kind, id, blockId);
  expect(entry[status]).toBe(status === 'status' ? 'confirmed' : true);
  expect(entry[changes.name ? 'name' : 'title']).toBe(changes.name || changes.title);
  editing.removeEntry(plan.id, kind, id, blockId);
  expect(entriesOf(kind)).toEqual([]);
});

test('预算编辑拒绝负数、零和非有限数；预订拒绝负数金额', () => {
  blockId = addBlock('budget');
  const id = editing.saveEntry(plan.id, 'budget', '', { name: '车费', amount: 10 }, blockId);
  editing.saveEntry(plan.id, 'budget', id, { amount: 12.34 }, blockId);
  expect(plans.budgetTotal(blockIn(plans.getPlan(plan.id)))).toBe(12.34);
  [-1, 'Infinity', 'NaN', 0].forEach(amount => {
    expect(() => editing.saveEntry(plan.id, 'budget', id, { amount }, blockId)).toThrow();
  });
  expect(plans.budgetTotal(blockIn(plans.getPlan(plan.id)))).toBe(12.34);
  blockId = addBlock('bookings');
  expect(() => plans.addBooking(plan.id, blockId, { title: '酒店', amount: -1 })).toThrow();
  expect(() => editing.saveEntry(plan.id, 'bookings', '', { title: '酒店', amount: -1 }, blockId)).toThrow();
});

test('行程按日期排序、补 id、删除后天数连续', () => {
  blockId = addBlock('itinerary', '路线');
  const later = editing.saveEntry(plan.id, 'itinerary', '', { title: '第二天', city: '广州', date: '2026-12-02', scenes: '公园\n博物馆' }, blockId);
  const first = editing.saveEntry(plan.id, 'itinerary', '', { title: '第一天', city: '深圳', date: '2026-12-01' }, blockId);
  expect(entriesOf('itinerary').map(item => item.id)).toEqual([first, later]);
  expect(editing.getEntry(plan.id, 'itinerary', later, blockId).scenes).toEqual(['公园', '博物馆']);
  editing.saveEntry(plan.id, 'itinerary', later, { traffic: '地铁', stay: '酒店' }, blockId);
  editing.removeEntry(plan.id, 'itinerary', first, blockId);
  expect(entriesOf('itinerary')[0]).toMatchObject({ day: 1, traffic: '地铁' });
  editing.removeEntry(plan.id, 'itinerary', later, blockId);
  expect(entriesOf('itinerary')).toEqual([]);
});

test('旧数据里只有 day 序号的行程可按序号编辑，补 id 且不影响其他天', () => {
  const { buildSamplePlan } = require('../helpers/plan-fixture');
  const sample = buildSamplePlan();
  sample.blocks[0].days.forEach(day => { delete day.id; });
  store.updateState(state => { state.plans = [sample]; });
  editing.saveEntry('plan-sample', 'itinerary', '1', { city: '北京' }, 'blk-itinerary');
  const days = plans.getPlan('plan-sample').blocks[0].days;
  expect(days[0].city).toBe('北京');
  expect(days).toHaveLength(3);
  expect(days[1]).toMatchObject({ day: 2, city: '海边小镇' });
  expect(days.every(item => item.id)).toBe(true);
});

test('问卷和问题完整增删改，保留有效答案', () => {
  const formId = addBlock('form', '出行偏好');
  editing.saveEntry(plan.id, 'block', formId, { title: '出行偏好' });
  expect(plans.progressOf(plans.getPlan(plan.id)).percent).toBe(0);
  const id = editing.saveEntry(plan.id, 'questions', '', { label: '交通方式', type: 'choice', options: '火车\n飞机' }, formId);
  plans.saveFormAnswer(plan.id, formId, id, '火车');
  editing.saveEntry(plan.id, 'questions', id, { label: '想坐什么' }, formId);
  expect(editing.getEntry(plan.id, 'questions', id, formId).answer).toBe('火车');
  editing.saveEntry(plan.id, 'questions', id, { options: '汽车\n步行' }, formId);
  expect(editing.getEntry(plan.id, 'questions', id, formId).answer).toBe('');
  expect(() => editing.saveEntry(plan.id, 'questions', id, { options: '汽车' }, formId)).toThrow('至少');
  editing.removeEntry(plan.id, 'questions', id, formId);
  expect(blockIn(plans.getPlan(plan.id), formId).questions).toEqual([]);
  editing.removeEntry(plan.id, 'block', formId);
  expect(plans.getPlan(plan.id).blocks).toEqual([]);
});

test('删除计划释放愿望关联，可以重新转为计划', () => {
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

test('新计划不自动植入任何板块和日期', () => {
  const life = plans.createPlan({ title: '周末打扫', type: 'life' });
  const anniversary = plans.createPlan({ title: '纪念日', type: 'anniversary' });
  expect(life.blocks).toEqual([]);
  expect(anniversary.startDate).toBe('');
});

test('未知计划或已删除条目不能被编辑操作重新创建', () => {
  expect(() => editing.saveEntry('missing', 'plan', '', { title: '无效' })).toThrow('不存在');
  blockId = addBlock('list');
  expect(() => editing.saveEntry(plan.id, 'list', 'deleted', { title: '无效' }, blockId)).toThrow('不存在');
  expect(() => editing.saveEntry(plan.id, 'list', '', { title: '无效' }, 'no-block')).toThrow('板块不存在');
});
