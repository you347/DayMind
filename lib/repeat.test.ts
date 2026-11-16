import { describe, expect, it } from 'vitest';
import { daysBetween, expandOccurrenceDates, shiftLocalDateTime } from './repeat';

describe('expandOccurrenceDates', () => {
  it('不重复时只返回开始当天', () => {
    expect(expandOccurrenceDates('2026-11-16', 'none')).toEqual(['2026-11-16']);
  });

  it('每天按窗口天数展开并跨月正确', () => {
    const dates = expandOccurrenceDates('2026-11-28', 'daily', 5);
    expect(dates).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });

  it('工作日跳过周六日', () => {
    // 2026-11-20 是周五；窗口 6 天覆盖到 11-25（周三）
    const dates = expandOccurrenceDates('2026-11-20', 'weekdays', 6);
    expect(dates).toEqual(['2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25']);
  });

  it('每周保持同一个星期几', () => {
    const dates = expandOccurrenceDates('2026-11-16', 'weekly', 30);
    expect(dates).toEqual([
      '2026-11-16',
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);
  });
});

describe('shiftLocalDateTime', () => {
  it('按天平移并保留时刻', () => {
    expect(shiftLocalDateTime('2026-11-16T08:30', 1)).toBe('2026-11-17T08:30');
    expect(shiftLocalDateTime('2026-11-30T23:05:00', 2)).toBe('2026-12-02T23:05:00');
  });

  it('偏移为 0 时原样返回', () => {
    expect(shiftLocalDateTime('2026-11-16T08:30', 0)).toBe('2026-11-16T08:30');
  });
});

describe('daysBetween', () => {
  it('计算本地日期差值', () => {
    expect(daysBetween('2026-11-16', '2026-11-23')).toBe(7);
    expect(daysBetween('2026-11-30', '2026-12-02')).toBe(2);
  });
});
