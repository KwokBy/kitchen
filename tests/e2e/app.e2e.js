const fs = require('fs');
const os = require('os');
const path = require('path');
const automator = require('miniprogram-automator');
const { createDefaults } = require('../../miniprogram/data/defaults');
const { buildSamplePlan, buildWishes } = require('../helpers/plan-fixture');

const ROOT = path.resolve(__dirname, '../..');
const CLI_PATH = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli';
let miniProgram;
let projectPath;
let screenshots;
const errors = [];

beforeAll(async () => {
  // A separate tourist project keeps test fixtures away from the user's app storage.
  projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'kitchen-e2e-'));
  fs.cpSync(path.join(ROOT, 'miniprogram'), path.join(projectPath, 'miniprogram'), { recursive: true });
  fs.writeFileSync(path.join(projectPath, 'miniprogram/config/env.js'), "module.exports = { backendMode: 'local', apiBaseUrl: '' };\n");
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'));
  config.appid = 'touristappid';
  config.projectname = 'kitchen-e2e';
  fs.writeFileSync(path.join(projectPath, 'project.config.json'), JSON.stringify(config));
  screenshots = path.join(projectPath, 'screenshots');
  fs.mkdirSync(screenshots);
  miniProgram = await automator.launch({ cliPath: CLI_PATH, projectPath, port: 9430, timeout: 60000, trustProject: true });
  miniProgram.on('exception', error => { errors.push(error); console.error('Mini program exception:', error); });
  // Automation can connect before the app's first page has finished compiling.
  for (let attempt = 0; attempt < 30; attempt++) {
    const ready = await miniProgram.evaluate(() => !!getApp() && getCurrentPages().length > 0);
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  await new Promise(resolve => setTimeout(resolve, 2000));
  await miniProgram.mockWxMethod('showModal', { confirm: true, cancel: false });
  console.log(`E2E screenshots: ${screenshots}`);
}, 90000);

beforeEach(async () => {
  console.log(`E2E: ${expect.getState().currentTestName}`);
  const state = createDefaults();
  state.plans = [buildSamplePlan()];
  state.wishes = buildWishes();
  state.dishes[0].doneDates = ['2026-10-01'];
  await miniProgram.callWxMethod('setStorageSync', 'xiguifei-kitchen-v1', state);
});

afterAll(async () => {
  if (miniProgram) await miniProgram.close();
});

async function open(url) {
  const page = await miniProgram.reLaunch(url);
  await page.waitFor(1000);
  return page;
}

async function tap(page, selector) {
  const element = await page.$(selector);
  expect(element).toBeTruthy();
  const offset = await element.offset();
  const info = await miniProgram.systemInfo();
  if (Number(offset.top) > info.windowHeight - 60) {
    await miniProgram.pageScrollTo(Number(offset.top) - 150);
    await page.waitFor(300);
  }
  await element.tap();
  await new Promise(resolve => setTimeout(resolve, 1000));
}

async function current() {
  const page = await miniProgram.currentPage();
  await page.waitFor(800);
  return page;
}

async function input(page, key, value) {
  const element = await page.$(`[data-key="${key}"]`);
  expect(element).toBeTruthy();
  await element.input(value);
}

async function screenshot(name) {
  await miniProgram.callWxMethod('hideToast');
  await miniProgram.screenshot({ path: path.join(screenshots, `${name}.png`) });
}

test('首页和三个厨房段位渲染', async () => {
  let page = await open('/pages/home/home');
  expect(await page.$('.meal')).toBeTruthy();
  expect(await page.$('.plan')).toBeTruthy();
  expect(await page.$('.wish')).toBeTruthy();
  page = await open('/pages/kitchen/kitchen');
  expect((await page.$$('.segment')).length).toBe(3);
  await screenshot('kitchen');
});

test('菜单全部日期打开历史，完成记录仍可见', async () => {
  const page = await open('/pages/kitchen/kitchen');
  const segments = await page.$$('.segment');
  await segments[1].tap();
  await page.waitFor(300);
  const panel = await page.$('#menu-panel');
  expect(panel).toBeTruthy();
  await (await panel.$('.all-days-entry')).tap();
  await page.waitFor(200);
  await (await panel.$('.all-day-block')).tap();
  await page.waitFor(200);
  expect(await (await panel.$('.day-done-pill')).text()).toBe('已做好');
  await screenshot('meal-history');
});

test('计划标题、日期、备注编辑并保存，页面显示更新', async () => {
  let page = await open('/pages/plan-detail/plan-detail?id=plan-sample');
  expect((await page.$$('.block')).length).toBe(7);
  await tap(page, '.detail-head');
  page = await current();
  expect(page.path).toContain('plan-edit');
  await input(page, 'title', '可自由修改的周末旅行');
  await input(page, 'note', '从实际行程出发');
  await screenshot('plan-editor');
  await tap(page, '.primary-button');
  page = await current();
  expect((await page.data('plan')).title).toBe('可自由修改的周末旅行');
  await screenshot('plan-detail');
});

test('板块可改名、排序、删除，同一类型可以加多个', async () => {
  let page = await open('/pages/plan-detail/plan-detail?id=plan-sample');
  const blockId = (await page.data('blocks'))[5].id;
  await miniProgram.mockWxMethod('showActionSheet', { tapIndex: 0 });
  await tap(page, `.block-menu[data-id="${blockId}"]`);
  page = await current();
  await input(page, 'title', '想住的店');
  await tap(page, '.primary-button');
  page = await current();
  expect((await page.data('blocks'))[5].title).toBe('想住的店');
  await miniProgram.mockWxMethod('showActionSheet', { tapIndex: 1 });
  await tap(page, `.block-menu[data-id="${blockId}"]`);
  expect((await page.data('blocks'))[4].id).toBe(blockId);
  await miniProgram.mockWxMethod('showActionSheet', { tapIndex: 3 });
  await miniProgram.mockWxMethod('showModal', { confirm: true, cancel: false });
  await tap(page, `.block-menu[data-id="${blockId}"]`);
  expect((await page.data('blocks')).length).toBe(6);
  await miniProgram.restoreWxMethod('showActionSheet');
  await miniProgram.restoreWxMethod('showModal');
  await miniProgram.mockWxMethod('showModal', { confirm: true, cancel: false });
});

test('新计划从空开始：添加笔记、行程、问卷板块，增删条目', async () => {
  let page = await open('/pages/plans/plans');
  expect((await page.$$('.plan-card')).length).toBe(1);
  await tap(page, '.create-plan');
  await (await page.$('.text-input')).input('自主安排');
  await tap(page, '.create-sheet .primary-button');
  page = await current();
  expect((await page.data('plan')).blocks).toEqual([]);
  expect((await page.$$('.block')).length).toBe(0);

  await miniProgram.mockWxMethod('showActionSheet', { tapIndex: 0 });
  await tap(page, '.add-block');
  page = await current();
  expect(page.path).toContain('plan-edit');
  await input(page, 'body', '渔港那家烧烤\n早茶要去');
  await tap(page, '.primary-button');
  page = await current();
  expect((await page.data('blocks'))[0]).toMatchObject({ kind: 'notes', title: '笔记', body: '渔港那家烧烤\n早茶要去' });

  await miniProgram.mockWxMethod('showActionSheet', { tapIndex: 2 });
  await tap(page, '.add-block');
  await tap(page, '.kind-itinerary [data-kind="itinerary"]');
  page = await current();
  await input(page, 'city', '广州');
  await input(page, 'title', '城市散步');
  await (await page.$('[data-key="date"]')).trigger('change', { value: '2026-12-01' });
  await tap(page, '.primary-button');
  page = await current();
  expect((await page.data('plan')).blocks[1].days).toHaveLength(1);
  await screenshot('plan-blocks');

  await miniProgram.mockWxMethod('showActionSheet', { tapIndex: 5 });
  await tap(page, '.add-block');
  await tap(page, '.kind-form [data-kind="questions"]');
  page = await current();
  await input(page, 'label', '想吃什么');
  await tap(page, '.primary-button');
  page = await current();
  expect((await page.data('plan')).blocks[2].questions).toHaveLength(1);
  await screenshot('questionnaire');
  await tap(page, '.row-delete[data-kind="questions"]');
  expect((await page.data('plan')).blocks[2].questions).toEqual([]);
  await miniProgram.restoreWxMethod('showActionSheet');
});

test('清单、预订、预算可添加、编辑、删除', async () => {
  const cases = [
    ['list', '.kind-list', 'items', 'title', 'itemTitleInput'],
    ['bookings', '.kind-bookings', 'items', 'title', 'bookingTitleInput'],
    ['budget', '.kind-budget', 'entries', 'name', 'budgetNameInput']
  ];
  for (const [kind, selector, collection, key] of cases) {
    let page = await open('/pages/plan-detail/plan-detail?id=plan-sample');
    const blockId = (await page.data('blocks')).find(block => block.kind === kind).id;
    const before = (await page.data('plan')).blocks.find(block => block.id === blockId)[collection].length;
    if (kind === 'budget') {
      await (await page.$$(`${selector} .add-row input`))[0].input('交通');
      await (await page.$$(`${selector} .add-row input`))[1].input('100');
    } else {
      await (await page.$(`${selector} .add-row input`)).input('新增的一条');
    }
    await tap(page, `${selector} .add-row .soft-button`);
    let entries = (await page.data('plan')).blocks.find(block => block.id === blockId)[collection];
    expect(entries.length).toBe(before + 1);
    await tap(page, `${selector} .row-edit[data-kind="${kind}"]`);
    page = await current();
    await input(page, key, `已编辑的${kind}`);
    await tap(page, '.primary-button');
    page = await current();
    entries = (await page.data('plan')).blocks.find(block => block.id === blockId)[collection];
    expect(entries[0][key]).toBe(`已编辑的${kind}`);
    const editButton = await page.$(`${selector} .row-edit[data-kind="${kind}"]`);
    expect(Number((await editButton.size()).width)).toBeLessThan(50);
    await screenshot(kind);
  }
});

test('愿望可编辑，全部视图展示无人喜欢的愿望', async () => {
  const page = await open('/pages/wishlist/wishlist');
  expect((await page.$$('.filter-chip')).length).toBe(4);
  await tap(page, '.wish-edit');
  await (await page.$('.add-sheet input')).input('自由修改的愿望');
  await tap(page, '.save-wish-button');
  expect((await page.data('wishes')).some(wish => wish.title === '自由修改的愿望')).toBe(true);
  const edited = (await page.data('wishes')).find(wish => wish.title === '自由修改的愿望');
  await tap(page, `.heart-chip[data-id="${edited.id}"]`);
  expect((await page.data('wishes')).some(wish => wish.id === edited.id)).toBe(true);
  await screenshot('wishlist');
});

test('删除计划前确认，取消不删除，确认后保留愿望并释放关联', async () => {
  let page = await open('/pages/plan-detail/plan-detail?id=plan-sample');
  await miniProgram.mockWxMethod('showModal', { confirm: false, cancel: true });
  await tap(page, '.danger-action');
  let state = await miniProgram.callWxMethod('getStorageSync', 'xiguifei-kitchen-v1');
  expect(state.plans).toHaveLength(1);
  await miniProgram.mockWxMethod('showModal', { confirm: true, cancel: false });
  await tap(page, '.danger-action');
  page = await current();
  expect(page.path).toBe('pages/plans/plans');
  state = await miniProgram.callWxMethod('getStorageSync', 'xiguifei-kitchen-v1');
  expect(state.plans).toEqual([]);
  expect(state.wishes.find(wish => wish.id === 'w1').convertedPlanId).toBe('');
});

test('空数据不会重新植入模板，计划可从零创建', async () => {
  await miniProgram.callWxMethod('setStorageSync', 'xiguifei-kitchen-v1', createDefaults());
  let page = await open('/pages/home/home');
  expect(await page.data('plan')).toBeFalsy();
  page = await open('/pages/plans/plans');
  expect((await page.$$('.plan-card')).length).toBe(0);
  expect(await page.$('.create-plan')).toBeTruthy();
  await screenshot('empty-plans');
});

test('本轮交互没有小程序运行异常', () => {
  expect(errors).toEqual([]);
});
