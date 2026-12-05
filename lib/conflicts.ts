/**
 * 同日任务冲突检测（纯函数）。
 *
 * DayMind 的任务只有「某天几点」，没有真实的日历占位概念，
 * 所以同一天两条 15:00 的任务不会自己暴露出来。这里用估算时长
 * 把任务还原成 [start, start + duration) 区间，做确定性重叠计算。
 *
 * 不读数据库、不读时钟、不读环境变量——输入什么就输出什么。
 */

export interface ConflictCandidate {
  id: string;
  title: string;
  /** HH:mm */
  time: string;
  estimatedMinutes?: number;
}

export interface ConflictResult {
  /** 较早开始的任务 id（起点相同则取 id 字典序较小者） */
  a: string;
  b: string;
  overlapMinutes: number;
  /** 重叠区间起点 HH:mm */
  at: string;
}

/** 未提供 estimatedMinutes 时的默认时长 */
const DEFAULT_DURATION_MINUTES = 30;
/** 时长下限 / 上限，与 lib/schemas.ts 的 estimatedMinutes 约束一致 */
const MIN_DURATION_MINUTES = 5;
const MAX_DURATION_MINUTES = 720;

/** 与 timeKeySchema 同源的 HH:mm 判定，非法时间整条跳过而不是抛错 */
const TIME_KEY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

interface Interval {
  id: string;
  start: number;
  end: number;
}

function parseTimeKey(value: string): number | null {
  if (!TIME_KEY_PATTERN.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function formatTimeKey(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/** 缺省 30 分钟，并夹紧到 [5, 720]；非有限数一律按缺省处理 */
function resolveDuration(estimatedMinutes?: number): number {
  const raw =
    typeof estimatedMinutes === 'number' && Number.isFinite(estimatedMinutes)
      ? estimatedMinutes
      : DEFAULT_DURATION_MINUTES;
  return Math.min(MAX_DURATION_MINUTES, Math.max(MIN_DURATION_MINUTES, raw));
}

function compareIds(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function sortIntervals(intervals: Interval[]): void {
  // 起点相同按 id 排序，保证 a/b 归属与输入顺序无关
  intervals.sort((x, y) => x.start - y.start || compareIds(x.id, y.id));
}

export function detectConflicts(tasks: ConflictCandidate[]): ConflictResult[] {
  const intervals: Interval[] = [];

  for (const task of tasks) {
    const start = parseTimeKey(task.time);
    if (start === null) continue; // 非法时间直接忽略，不阻断其余任务
    intervals.push({ id: task.id, start, end: start + resolveDuration(task.estimatedMinutes) });
  }

  if (intervals.length < 2) return [];

  sortIntervals(intervals);

  const results: ConflictResult[] = [];
  /** 活跃集合：end > 当前 start 的区间；其 start 一定不晚于当前区间 */
  let active: Interval[] = [];

  for (const current of intervals) {
    // 结束时间不晚于当前 start 的区间已经不可能再与后续任务重叠，直接淘汰
    active = active.filter((item) => item.end > current.start);

    for (const other of active) {
      const overlapStart = Math.max(other.start, current.start);
      const overlapEnd = Math.min(other.end, current.end);
      // 端点相接（10:00-11:00 与 11:00 开始）不算冲突
      if (overlapEnd <= overlapStart) continue;

      results.push({
        // 排序后 active 里的区间一定不晚于 current（起点相同则 id 更小）
        a: other.id,
        b: current.id,
        overlapMinutes: Math.max(1, Math.ceil(overlapEnd - overlapStart)),
        at: formatTimeKey(overlapStart),
      });
    }

    active.push(current);
  }

  // 稳定输出：先按重叠起点，再按 a、b 的 id 字典序
  results.sort(
    (x, y) =>
      (x.at < y.at ? -1 : x.at > y.at ? 1 : 0) || compareIds(x.a, y.a) || compareIds(x.b, y.b),
  );

  return results;
}
