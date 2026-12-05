/** 以本地时区输出 YYYY-MM-DD，避免使用 toISOString 导致的日期偏移 */
export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayKey(): string {
  return toDateKey(new Date());
}

/** 以本地时区输出 HH:mm，供 AI 判断当天哪些时间已经过去 */
export function toTimeKey(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function dateKeyOf(year: number, monthIndex: number, day: number): string {
  return toDateKey(new Date(year, monthIndex, day));
}

/** 在指定日期键上加减天数（YYYY-MM-DD），用于把溢出任务顺延到次日 */
export function shiftDateKey(dateKey: string, offsetDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offsetDays);
  return toDateKey(date);
}

export function dateKeyFromOffset(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return toDateKey(date);
}

/** 最近 count 天（含今天），从旧到新 */
export function recentDateKeys(count: number): string[] {
  return Array.from({ length: count }, (_, index) => dateKeyFromOffset(index - (count - 1)));
}

export function weekdayLabel(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('zh-CN', { weekday: 'short' });
}
