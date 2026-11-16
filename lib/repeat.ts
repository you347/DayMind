import { toDateKey } from './date';

export const REPEAT_RULES = ['none', 'daily', 'weekdays', 'weekly'] as const;

export type RepeatRule = (typeof REPEAT_RULES)[number];

export const REPEAT_LABEL: Record<RepeatRule, string> = {
  none: '不重复',
  daily: '每天',
  weekdays: '工作日',
  weekly: '每周',
};

/** 重复任务默认展开的天数（含开始当天） */
export const REPEAT_HORIZON_DAYS = 30;

function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/**
 * 把重复规则展开成具体日期（本地时区），从 startDate 开始最多 horizonDays 天。
 * none 只返回开始当天；weekly 取与开始日相同的星期几。
 */
export function expandOccurrenceDates(
  startDate: string,
  rule: RepeatRule,
  horizonDays = REPEAT_HORIZON_DAYS,
): string[] {
  if (rule === 'none') return [startDate];

  const start = parseDateKey(startDate);
  const dates: string[] = [];

  for (let offset = 0; offset < horizonDays; offset += 1) {
    if (rule === 'weekly' && offset % 7 !== 0) continue;

    const date = new Date(start);
    date.setDate(start.getDate() + offset);

    const weekday = date.getDay();
    if (rule === 'weekdays' && (weekday === 0 || weekday === 6)) continue;

    dates.push(toDateKey(date));
  }

  return dates;
}

/** 把本地时间字符串（YYYY-MM-DDTHH:mm[:ss]）按天数平移，用于重复任务的提醒时间 */
export function shiftLocalDateTime(value: string, dayOffset: number): string {
  if (dayOffset === 0) return value;

  const [datePart, timePart] = value.split('T');
  if (!timePart) return value;

  const date = parseDateKey(datePart);
  date.setDate(date.getDate() + dayOffset);
  return `${toDateKey(date)}T${timePart}`;
}

/** 两个本地日期相差的天数（later - earlier） */
export function daysBetween(earlier: string, later: string): number {
  const diff = parseDateKey(later).getTime() - parseDateKey(earlier).getTime();
  return Math.round(diff / 86_400_000);
}
