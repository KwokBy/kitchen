const { buildXinjiangPlan, buildWishes, buildActivities } = require('../../miniprogram/data/plan-template');
const { formatDate } = require('../../miniprogram/utils/date');

describe('data/plan-template', () => {
  describe('buildXinjiangPlan', () => {
    const plan = buildXinjiangPlan();

    test('基础字段齐全', () => {
      expect(plan.id).toBe('plan-xinjiang');
      expect(plan.type).toBe('travel');
      expect(plan.typeLabel).toBe('旅行');
      expect(plan.status).toBe('active');
      expect(plan.cover).toBeTruthy();
      expect(plan.mapImage).toBeTruthy();
      expect(plan.mapCities.length).toBeGreaterThan(0);
    });

    test('日期为 2026-09-24 至 2026-10-05', () => {
      expect(plan.startDate).toBe('2026-09-24');
      expect(plan.endDate).toBe('2026-10-05');
    });

    test('行程覆盖 12 天且日期连续', () => {
      expect(plan.itinerary).toHaveLength(12);
      plan.itinerary.forEach((day, index) => {
        expect(day.day).toBe(index + 1);
        expect(day.date).toBe(formatDate(new Date(2026, 8, 24 + index)));
      });
      expect(plan.itinerary[0].date).toBe(plan.startDate);
      expect(plan.itinerary[11].date).toBe(plan.endDate);
    });

    test('模块数据非空且进度单元可计算', () => {
      expect(plan.todos.length).toBeGreaterThan(0);
      expect(plan.checklist.length).toBeGreaterThan(0);
      expect(plan.bookings.length).toBeGreaterThan(0);
      expect(plan.forms.length).toBeGreaterThan(0);
      plan.forms.forEach(form => {
        expect(form.questions.length).toBeGreaterThan(0);
        form.questions.forEach(question => {
          expect(typeof question.answer === 'string' || Array.isArray(question.options)).toBe(true);
        });
      });
    });

    test('预算初始为空，由使用者自行添加', () => {
      expect(plan.budget.total).toBe(0);
      expect(plan.budget.entries).toHaveLength(0);
    });
  });

  describe('buildWishes / buildActivities', () => {
    test('愿望包含已转换的计划引用与双人标记', () => {
      const wishes = buildWishes();
      expect(wishes.length).toBeGreaterThanOrEqual(3);
      const converted = wishes.find(wish => wish.convertedPlanId);
      expect(converted.convertedPlanId).toBe('plan-xinjiang');
      wishes.forEach(wish => {
        expect(Array.isArray(wish.wantedBy)).toBe(true);
        expect(wish.cover).toBeTruthy();
      });
    });

    test('动态时间戳为过去时间且按新到旧', () => {
      const activities = buildActivities();
      expect(activities.length).toBeGreaterThanOrEqual(3);
      const times = activities.map(item => new Date(item.at).getTime());
      times.forEach(time => expect(time).toBeLessThanOrEqual(Date.now()));
      for (let i = 1; i < times.length; i += 1) {
        expect(times[i - 1]).toBeGreaterThanOrEqual(times[i]);
      }
    });
  });
});
