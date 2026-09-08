const { planDatesOf, isPlannedOn, addPlanDate, removePlanDate, doneDatesOf, isDoneOn, markDishDone, unmarkDishDone } = require('../../miniprogram/utils/schedule');

describe('utils/schedule', () => {
  test('planDatesOf 兼容旧 planDate 单值字段并排序去重', () => {
    expect(planDatesOf({ planDate: '2026-09-08' })).toEqual(['2026-09-08']);
    expect(planDatesOf({ planDates: ['2026-09-10', '2026-09-08', '2026-09-10', ''] }))
      .toEqual(['2026-09-08', '2026-09-10']);
    expect(planDatesOf(null)).toEqual([]);
  });

  test('isPlannedOn 只认精确匹配的日期', () => {
    const dish = { planDates: ['2026-10-01'] };
    expect(isPlannedOn(dish, '2026-10-01')).toBe(true);
    expect(isPlannedOn(dish, '2026-10-02')).toBe(false);
  });

  test('addPlanDate 追加去重并清除旧字段', () => {
    const dish = { planDate: '2026-09-08' };
    addPlanDate(dish, '2026-09-09');
    addPlanDate(dish, '2026-09-09');
    expect(dish.planDates).toEqual(['2026-09-08', '2026-09-09']);
    expect(dish.planDate).toBeUndefined();
  });

  test('removePlanDate 只移除指定日期', () => {
    const dish = { planDates: ['2026-09-08', '2026-09-09'] };
    removePlanDate(dish, '2026-09-08');
    expect(dish.planDates).toEqual(['2026-09-09']);
  });
  test('doneDatesOf 兼容无 doneDates 字段的旧数据', () => {
    expect(doneDatesOf({})).toEqual([]);
    expect(doneDatesOf(null)).toEqual([]);
    expect(doneDatesOf({ doneDates: ['2026-09-08', '', '2026-09-08'] })).toEqual(['2026-09-08']);
  });
  test('isDoneOn / markDishDone / unmarkDishDone 精确增删', () => {
    const dish = {};
    expect(isDoneOn(dish, '2026-09-08')).toBe(false);
    markDishDone(dish, '2026-09-08');
    markDishDone(dish, '2026-09-08');
    expect(dish.doneDates).toEqual(['2026-09-08']);
    expect(isDoneOn(dish, '2026-09-08')).toBe(true);
    unmarkDishDone(dish, '2026-09-08');
    expect(dish.doneDates).toEqual([]);
    expect(isDoneOn(dish, '2026-09-08')).toBe(false);
  });
});
