function planDatesOf(dish) {
  const dates = Array.isArray(dish && dish.planDates)
    ? dish.planDates
    : (dish && dish.planDate ? [dish.planDate] : []);
  return [...new Set(dates.filter(Boolean))].sort();
}

function isPlannedOn(dish, date) {
  return planDatesOf(dish).includes(date);
}

function addPlanDate(dish, date) {
  dish.planDates = [...new Set([...planDatesOf(dish), date].filter(Boolean))].sort();
  delete dish.planDate;
}

function removePlanDate(dish, date) {
  dish.planDates = planDatesOf(dish).filter(item => item !== date);
  delete dish.planDate;
}

function doneDatesOf(dish) {
  return [...new Set((Array.isArray(dish && dish.doneDates) ? dish.doneDates : []).filter(Boolean))].sort();
}

function isDoneOn(dish, date) {
  return doneDatesOf(dish).includes(date);
}

function markDishDone(dish, date) {
  dish.doneDates = [...new Set([...doneDatesOf(dish), date].filter(Boolean))].sort();
}

function unmarkDishDone(dish, date) {
  dish.doneDates = doneDatesOf(dish).filter(item => item !== date);
}

module.exports = { planDatesOf, isPlannedOn, addPlanDate, removePlanDate, doneDatesOf, isDoneOn, markDishDone, unmarkDishDone };
