import { describe, expect, it } from 'vitest';
import { dateKeyFromOffset, dateKeyOf, recentDateKeys, todayKey, toDateKey, toTimeKey } from './date';

describe('toDateKey', () => {
  it('使用本地时区输出 YYYY-MM-DD', () => {
    expect(toDateKey(new Date(2026, 9, 24))).toBe('2026-10-24');
    expect(toDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('toTimeKey', () => {
  it('使用本地时区输出 HH:mm', () => {
    expect(toTimeKey(new Date(2026, 10, 16, 21, 32))).toBe('21:32');
    expect(toTimeKey(new Date(2026, 10, 16, 8, 5))).toBe('08:05');
  });
});

describe('dateKeyOf', () => {
  it('按年月日构造日期键', () => {
    expect(dateKeyOf(2026, 9, 24)).toBe('2026-10-24');
  });
});

describe('dateKeyFromOffset', () => {
  it('偏移 0 天等于今天', () => {
    expect(dateKeyFromOffset(0)).toBe(todayKey());
  });

  it('跨月偏移正确', () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(dateKeyFromOffset(1)).toBe(toDateKey(tomorrow));
  });
});

describe('recentDateKeys', () => {
  it('返回指定天数且从旧到新', () => {
    const keys = recentDateKeys(3);
    expect(keys).toHaveLength(3);
    expect(keys[2]).toBe(todayKey());
    expect(keys[0]).toBe(dateKeyFromOffset(-2));
    expect(keys[0] < keys[1] && keys[1] < keys[2]).toBe(true);
  });
});
