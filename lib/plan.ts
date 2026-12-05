/**
 * AI 重新规划时的落库判定。
 *
 * 背景：早期实现直接 `deleteMany({ date, repeatRule: 'none' })` 再重建，
 * 于是「帮我加一条明天下午的会」（只走 plan 通道）会把当天所有手写安排一起删掉。
 *
 * 规则：
 * - 只有 `source === 'ai'` 的条目允许被 AI 替换；
 * - 手写任务一律保留；
 * - 与手写任务同名的计划条目跳过，不覆盖用户自己定的时间。
 */

export interface ExistingTaskRef {
  id: string;
  title: string;
  source: string;
}

export interface PlanPartition<T> {
  /** 可以落库的条目 */
  kept: T[];
  /** 与手写任务同名、因而被跳过的条目 */
  skipped: T[];
  /** 允许删除的旧 AI 条目 id */
  aiTaskIds: string[];
}

export function partitionPlan<T extends { title: string }>(
  existing: ExistingTaskRef[],
  plan: T[],
): PlanPartition<T> {
  const manualTitles = new Set(
    existing.filter((task) => task.source !== 'ai').map((task) => task.title.trim().toLowerCase()),
  );

  const kept: T[] = [];
  const skipped: T[] = [];
  for (const task of plan) {
    if (manualTitles.has(task.title.trim().toLowerCase())) skipped.push(task);
    else kept.push(task);
  }

  return {
    kept,
    skipped,
    aiTaskIds: existing.filter((task) => task.source === 'ai').map((task) => task.id),
  };
}
