const { formatDate, addDays, dateChoices } = require('../../miniprogram/utils/date');

describe('utils/date', () => {
  describe('formatDate', () => {
    test('格式化为 YYYY-MM-DD 并补零', () => {
      expect(formatDate(new Date(2026, 8, 7))).toBe('2026-09-07');
      expect(formatDate(new Date(2026, 11, 31))).toBe('2026-12-31');
      expect(formatDate(new Date(2026, 0, 1))).toBe('2026-01-01');
    });
  });

  describe('addDays', () => {
    test('不修改原日期并支持跨月', () => {
      const base = new Date(2026, 8, 30);
      const next = addDays(base, 1);
      expect(formatDate(next)).toBe('2026-10-01');
      expect(formatDate(base)).toBe('2026-09-30');
    });

    test('负数回退', () => {
      expect(formatDate(addDays(new Date(2026, 0, 1), -1))).toBe('2025-12-31');
    });
  });

  describe('dateChoices', () => {
    test('包含今天和明天', () => {
      const choices = dateChoices();
      const today = formatDate(new Date());
      const tomorrow = formatDate(addDays(new Date(), 1));
      expect(choices.map(item => item.value)).toContain(today);
      expect(choices.map(item => item.value)).toContain(tomorrow);
      expect(choices[0].label).toBe('今天');
    });

    test('去重：周六/周日若与今天明天重合不会重复出现', () => {
      const choices = dateChoices();
      const values = choices.map(item => item.value);
      expect(new Set(values).size).toBe(values.length);
    });
  });
});
