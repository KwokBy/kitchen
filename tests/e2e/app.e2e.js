/**
 * E2E：通过 miniprogram-automator 驱动微信开发者工具，验证主要页面可打开、核心元素渲染正常。
 * 运行前提：本机装有微信开发者工具且已开启服务端口（CLI 可用）。
 * 运行：npm run test:e2e
 */
const path = require('path');
const automator = require('miniprogram-automator');

const PROJECT_PATH = path.resolve(__dirname, '../..');
const CLI_PATH = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli';

let miniProgram;

beforeAll(async () => {
  try {
    miniProgram = await automator.launch({
      cliPath: CLI_PATH,
      projectPath: PROJECT_PATH,
      timeout: 60000
    });
  } catch (error) {
    // IDE 已打开时 launch 可能冲突，退回 connect
    miniProgram = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  }
}, 90000);

afterAll(async () => {
  if (miniProgram) await miniProgram.close();
});

describe('共享首页', () => {
  test('问候语与三张核心卡片渲染', async () => {
    const page = await miniProgram.reLaunch('/pages/home/home');
    await page.waitFor(800);

    const title = await page.$('.page-title');
    expect(title).toBeTruthy();
    const titleText = await title.text();
    expect(['夜深了', '早上好', '中午好', '下午好', '晚上好'].some(word => titleText.includes(word))).toBe(true);

    const mealCard = await page.$('.meal');
    expect(mealCard).toBeTruthy();
    const planCard = await page.$('.plan');
    expect(planCard).toBeTruthy();
    const wishCard = await page.$('.wish');
    expect(wishCard).toBeTruthy();

    const feedRows = await page.$$('.feed-row');
    expect(feedRows.length).toBeGreaterThan(0);
  });

  test('计划卡展示进度和剩余项', async () => {
    const page = await miniProgram.currentPage();
    const progress = await page.$('.plan-progress');
    expect(progress).toBeTruthy();
    const remaining = await page.$('.plan-remaining');
    expect(remaining).toBeTruthy();
    const remainingText = await remaining.text();
    expect(remainingText).toContain('项待准备');
  });
});

describe('厨房页（三段内嵌导航）', () => {
  test('切换到厨房 Tab，今日/菜单/冰箱三个段位齐全', async () => {
    const page = await miniProgram.switchTab('/pages/kitchen/kitchen');
    await page.waitFor(800);

    const segments = await page.$$('.segment');
    expect(segments.length).toBe(3);
    const labels = [];
    for (const segment of segments) labels.push((await segment.text()).trim());
    expect(labels).toEqual(['今日', '菜单', '冰箱']);
  });

  test('点击菜单段位切换到菜单面板', async () => {
    const page = await miniProgram.currentPage();
    const segments = await page.$$('.segment');
    await segments[1].tap();
    await page.waitFor(600);
    const active = await page.$('.segment.is-active');
    expect(await active.text()).toBe('菜单');
  });

  test('再点冰箱段位切换到冰箱面板', async () => {
    const page = await miniProgram.currentPage();
    const segments = await page.$$('.segment');
    await segments[2].tap();
    await page.waitFor(600);
    const active = await page.$('.segment.is-active');
    expect(await active.text()).toBe('冰箱');
  });
});

describe('计划模块', () => {
  test('计划列表渲染三张种子计划卡', async () => {
    const page = await miniProgram.switchTab('/pages/plans/plans');
    await page.waitFor(800);
    const cards = await page.$$('.plan-card');
    expect(cards.length).toBeGreaterThanOrEqual(3);
  });

  test('点进计划详情能看到模块宫格', async () => {
    const page = await miniProgram.switchTab('/pages/plans/plans');
    await page.waitFor(600);
    const firstCard = await page.$('.plan-card');
    await firstCard.tap();
    await page.waitFor(900);
    const detail = await miniProgram.currentPage();
    expect(detail.path).toContain('plan-detail');
    const cells = await detail.$$('.module-cell');
    expect(cells.length).toBe(6);
  });
});

describe('一起想做', () => {
  test('愿望列表、筛选标签与「变成计划」按钮渲染', async () => {
    const page = await miniProgram.reLaunch('/pages/wishlist/wishlist');
    await page.waitFor(800);
    const tabs = await page.$$('.filter-chip');
    expect(tabs.length).toBe(3);
    const cards = await page.$$('.wish-card');
    expect(cards.length).toBeGreaterThan(0);
    const planButton = await page.$('.wish-plan-button');
    expect(planButton).toBeTruthy();
    const heart = await page.$('.heart-chip');
    expect(heart).toBeTruthy();
  });
});
