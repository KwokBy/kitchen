const { createWxMock, freshRequire } = require('../helpers/wx-mock');

describe('services/meal 完成一顿饭', () => {
  const TODAY = '2026-09-08';
  let meal;
  let store;

  function seedState() {
    wx.setStorageSync('xiguifei-kitchen-v1', {
      version: 5,
      identity: { bound: false, openid: '', nickname: '', avatarUrl: '', profileComplete: false },
      dishes: [
        {
          id: 'dish-tomato',
          name: '番茄炒蛋',
          plate: 'sage',
          planDates: [TODAY, '2026-09-09'],
          ingredients: ['鸡蛋 2个', '番茄 1个']
        }
      ],
      inventory: [{ id: 'inv-egg', name: '鸡蛋', quantity: '5个' }],
      history: []
    });
  }

  beforeEach(() => {
    global.wx = createWxMock();
    seedState();
    freshRequire('../../miniprogram/utils/ingredients', global.wx);
    freshRequire('../../miniprogram/utils/schedule', global.wx);
    meal = freshRequire('../../miniprogram/services/meal', global.wx);
    store = freshRequire('../../miniprogram/services/store', global.wx);
  });

  test('completeMeal 后菜不再「已安排」当天，但标记「已做好」', () => {
    const { isPlannedOn, isDoneOn } = require('../../miniprogram/utils/schedule');
    const state = store.loadState();
    const dish = state.dishes.find(item => item.id === 'dish-tomato');

    meal.completeMeal(state, [{ ...dish }], TODAY);
    store.saveState(state);
    const saved = store.loadState();
    const savedDish = saved.dishes.find(item => item.id === 'dish-tomato');

    expect(isPlannedOn(savedDish, TODAY)).toBe(false);
    expect(isDoneOn(savedDish, TODAY)).toBe(true);
    // 其他日期的计划不受影响
    expect(isPlannedOn(savedDish, '2026-09-09')).toBe(true);
  });

  test('completeMeal 记录吃饭历史并扣减冰箱库存', () => {
    const state = store.loadState();
    const dish = state.dishes.find(item => item.id === 'dish-tomato');

    meal.completeMeal(state, [{ ...dish }], TODAY);
    store.saveState(state);
    const saved = store.loadState();

    expect(saved.history).toHaveLength(1);
    expect(saved.history[0].dishId).toBe('dish-tomato');
    expect(saved.history[0].date).toBe(TODAY);
    const eggs = saved.inventory.find(item => item.name === '鸡蛋');
    // 5个 - 2个(鸡蛋 2个) = 3个
    expect(eggs.quantity).toBe('3个');
  });

  test('completeMeal 后菜不会进入「没做的菜」（missed）名单', () => {
    const { planDatesOf } = require('../../miniprogram/utils/schedule');
    const state = store.loadState();
    const dish = state.dishes.find(item => item.id === 'dish-tomato');

    meal.completeMeal(state, [{ ...dish }], TODAY);
    store.saveState(state);
    const saved = store.loadState();
    const savedDish = saved.dishes.find(item => item.id === 'dish-tomato');

    // 今天的日期已从 planDates 移除，missed 判定基于 planDates，因此不会误报
    expect(planDatesOf(savedDish)).not.toContain(TODAY);
    expect(planDatesOf(savedDish).filter(date => date < TODAY)).toEqual([]);
  });

  test('undoMeal 恢复到当日食谱并删除当天吃饭记录，库存不退回', () => {
    const { isPlannedOn, isDoneOn } = require('../../miniprogram/utils/schedule');
    const state = store.loadState();
    const dish = state.dishes.find(item => item.id === 'dish-tomato');

    meal.completeMeal(state, [{ ...dish }], TODAY);
    const eggsAfterConsume = state.inventory.find(item => item.name === '鸡蛋').quantity;
    store.saveState(state);

    const restored = store.loadState();
    meal.undoMeal(restored, ['dish-tomato'], TODAY);
    store.saveState(restored);

    const saved = store.loadState();
    const savedDish = saved.dishes.find(item => item.id === 'dish-tomato');
    expect(isPlannedOn(savedDish, TODAY)).toBe(true);
    expect(isDoneOn(savedDish, TODAY)).toBe(false);
    expect(saved.history).toHaveLength(0);
    // 冰箱扣减不退回
    expect(saved.inventory.find(item => item.name === '鸡蛋').quantity).toBe(eggsAfterConsume);
  });

  test('撤销兼容旧历史的本地日期，不误删其他日期记录', () => {
    const state = store.loadState();
    state.dishes[0].doneDates = [TODAY];
    state.history = [
      { dishId: 'dish-tomato', at: new Date(2026, 8, 8, 0, 30).toISOString() },
      { dishId: 'dish-tomato', date: '2026-09-07', at: new Date().toISOString() }
    ];
    meal.undoMeal(state, ['dish-tomato'], TODAY);
    expect(state.history).toHaveLength(1);
    expect(state.history[0].date).toBe('2026-09-07');
  });

  test('重复确认同一顿饭不重复扣库存或生成记录', () => {
    const state = store.loadState();
    const pending = [{ ...state.dishes[0] }];
    meal.completeMeal(state, pending, TODAY);
    meal.completeMeal(state, pending, TODAY);
    expect(state.history).toHaveLength(1);
    expect(state.inventory.find(item => item.name === '鸡蛋').quantity).toBe('3个');
  });

  test('undoMeal 对未完成或未知菜是安全的 no-op', () => {
    const state = store.loadState();
    meal.undoMeal(state, ['not-exist'], TODAY);
    meal.undoMeal(state, ['dish-tomato'], TODAY);
    store.saveState(state);
    const saved = store.loadState();
    expect(saved.dishes.find(item => item.id === 'dish-tomato').planDates).toContain(TODAY);
    expect(saved.history).toHaveLength(0);
  });
});
