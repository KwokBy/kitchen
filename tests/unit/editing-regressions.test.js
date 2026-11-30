const fs = require('fs');
const path = require('path');
const { createWxMock, freshRequire } = require('../helpers/wx-mock');

function loadDefinition(relativePath, kind) {
  let definition;
  global[kind] = value => { definition = value; };
  require(relativePath);
  delete global[kind];
  const instance = { ...definition, ...(definition.methods || {}), data: JSON.parse(JSON.stringify(definition.data)) };
  instance.setData = values => Object.assign(instance.data, values);
  return instance;
}

beforeEach(() => {
  jest.resetModules();
  global.wx = { ...createWxMock(), showToast: jest.fn(), navigateBack: jest.fn(), setNavigationBarTitle: jest.fn() };
  global.getApp = () => ({ setTabBarHidden: jest.fn(), globalData: {} });
});

afterEach(() => { jest.useRealTimers(); });

test('全部日期的真实 WXML 点击绑定可以打开已完成菜单', () => {
  const panel = loadDefinition('../../miniprogram/components/kitchen/menu-panel', 'Component');
  panel.data.dishes = [{ id: 'd1', name: '番茄炒蛋', doneDates: ['2026-10-01'], planDates: [] }];
  const wxml = fs.readFileSync(path.resolve(__dirname, '../../miniprogram/components/kitchen/menu-panel.wxml'), 'utf8');
  const handler = wxml.match(/class="all-day-block"[^>]*bindtap="([^"]+)"/)[1];
  panel[handler]({ currentTarget: { dataset: { date: '2026-10-01' } } });
  expect(panel.data.activeDay.doneDishes.map(item => item.id)).toEqual(['d1']);
  expect(panel.data.showDay).toBe(true);
});

test('编辑菜品保留完成日期和历史关联', () => {
  jest.useFakeTimers();
  const store = require('../../miniprogram/services/store');
  store.updateState(state => { state.dishes[0].doneDates = ['2026-10-01']; });
  const page = loadDefinition('../../miniprogram/pages/dish-edit/dish-edit', 'Page');
  page.onLoad({ id: 'd1' });
  page.saveDish({ detail: { value: { name: '番茄炒蛋改名', note: '', ingredients: '' } } });
  expect(store.loadState().dishes[0].doneDates).toEqual(['2026-10-01']);
});

test('v5 升级保留自建计划、已修改模板和空计划列表', () => {
  const store = require('../../miniprogram/services/store');
  const state = store.loadState();
  const plans = [{ id: 'mine', title: '自己的计划' }, { id: 'plan-xinjiang', title: '已经改过' }];
  store.saveState({ ...state, version: 5, plans });
  expect(store.loadState().plans).toEqual(plans.map(plan => ({ ...plan, blocks: [] })));
  store.saveState({ ...state, version: 5, plans: [] });
  expect(store.loadState().plans).toEqual([]);
});

test('新增物资尊重选择的负责人', () => {
  const plans = freshRequire('../../miniprogram/services/plans', global.wx);
  const plan = plans.createPlan({ title: '周末', type: 'custom' });
  const block = plans.addBlock(plan.id, 'list', '物资');
  plans.addListItem(plan.id, block.id, { title: '水', owner: 'partner' });
  expect(plans.getPlan(plan.id).blocks[0].items[0].owner).toBe('partner');
});
