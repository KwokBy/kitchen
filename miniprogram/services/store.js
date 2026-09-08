const { createDefaults } = require('../data/defaults');

const STORAGE_KEY = 'xiguifei-kitchen-v1';

function loadState() {
  let saved = wx.getStorageSync(STORAGE_KEY);
  if (!saved || !saved.dishes) {
    saved = createDefaults();
    wx.setStorageSync(STORAGE_KEY, saved);
  }
  let changed = false;
  if ((saved.version || 1) < 2 || !saved.identity || typeof saved.identity.avatarUrl !== 'string' || typeof saved.identity.profileComplete !== 'boolean') {
    saved.identity = { bound: false, openid: '', nickname: '', avatarUrl: '', profileComplete: false, ...(saved.identity || {}) };
    changed = true;
  }
  if ((saved.version || 1) < 3 || saved.dishes.some(dish => !Array.isArray(dish.planDates))) {
    saved.dishes.forEach(dish => {
      dish.planDates = [...new Set((Array.isArray(dish.planDates) ? dish.planDates : (dish.planDate ? [dish.planDate] : [])).filter(Boolean))].sort();
      delete dish.planDate;
    });
    changed = true;
  }
  if ((saved.version || 1) < 4) {
    saved.dishes.forEach(dish => { dish.planDates = []; });
    changed = true;
  }
  if ((saved.version || 1) < 5 || !Array.isArray(saved.plans)) {
    const { buildXinjiangPlan, buildWishes, buildActivities } = require('../data/plan-template');
    saved.plans = [buildXinjiangPlan()];
    saved.wishes = buildWishes();
    saved.activities = buildActivities();
    changed = true;
  } else if ((saved.version || 1) < 6) {
    // v6：计划区只保留新疆行程，清掉旧的演示计划；愿望和厨房数据不动
    const { buildXinjiangPlan } = require('../data/plan-template');
    saved.plans = [buildXinjiangPlan()];
    changed = true;
  }
  saved.version = 6;
  if (changed) wx.setStorageSync(STORAGE_KEY, saved);
  return saved;
}

function saveState(state) {
  wx.setStorageSync(STORAGE_KEY, state);
  return state;
}

function updateState(mutator) {
  const state = loadState();
  mutator(state);
  return saveState(state);
}

module.exports = { loadState, saveState, updateState };
