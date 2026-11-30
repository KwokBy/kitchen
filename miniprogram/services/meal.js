const { consumeInventory } = require('../utils/ingredients');
const { formatDate } = require('../utils/date');
const { isDoneOn, markDishDone, unmarkDishDone, addPlanDate, removePlanDate } = require('../utils/schedule');

// 记录一顿饭：写历史、扣冰箱、当天标记「已做好」。
// 注意：计划日期会从当天移除（避免之后出现在「没做的菜」里），
// 但菜本身仍会以「已做好」状态留在当日食谱中，不会消失。
function completeMeal(state, dishes, date) {
  const ids = new Set(dishes.map(dish => dish.id));
  dishes = state.dishes.filter(dish => ids.has(dish.id) && !isDoneOn(dish, date));
  const now = new Date().toISOString();
  const result = consumeInventory(state.inventory, dishes, { usableOn: date });
  state.inventory = result.inventory;
  dishes.forEach(dish => {
    state.history.unshift({ id: `h-${date}-${dish.id}`, dishId: dish.id, date, at: now });
    const storedDish = state.dishes.find(item => item.id === dish.id);
    if (!storedDish) return;
    markDishDone(storedDish, date);
    removePlanDate(storedDish, date);
  });
  return state;
}

// 撤销某天误点的「做完了」：恢复到当日食谱，清掉当天的吃饭记录。
// 冰箱扣减不自动退回，避免食材数量来回跳。
function undoMeal(state, dishIds, date) {
  (dishIds || []).forEach(id => {
    const storedDish = state.dishes.find(item => item.id === id);
    if (!storedDish || !isDoneOn(storedDish, date)) return;
    unmarkDishDone(storedDish, date);
    addPlanDate(storedDish, date);
    state.history = state.history.filter(item => {
      const mealDate = item.date || (item.at ? formatDate(new Date(item.at)) : '');
      return item.dishId !== id || mealDate !== date;
    });
  });
  return state;
}

module.exports = { completeMeal, undoMeal };
