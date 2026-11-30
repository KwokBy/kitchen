const { createDefaults } = require('../data/defaults');

const STORAGE_KEY = 'xiguifei-kitchen-v1';
const listeners = new Set();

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
  // Migrations add missing collections without replacing user-owned content.
  ['plans', 'wishes', 'activities'].forEach(key => {
    if (!Array.isArray(saved[key])) {
      saved[key] = [];
      changed = true;
    }
  });
  if (saved.version !== 6) changed = true;
  saved.version = 6;
  if (changed) wx.setStorageSync(STORAGE_KEY, saved);
  return saved;
}

function saveState(state, { silent = false } = {}) {
  wx.setStorageSync(STORAGE_KEY, state);
  if (!silent) listeners.forEach(listener => listener());
  return state;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function updateState(mutator) {
  const state = loadState();
  mutator(state);
  return saveState(state);
}

module.exports = { loadState, saveState, updateState, subscribe };
