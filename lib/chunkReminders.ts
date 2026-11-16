import type { TaskData } from '../app/types';

/**
 * 分段追提醒：以任务创建时间为起点，按预计时长的固定比例节点各提醒一次。
 * 只做「到点判定」，不碰 DOM / 存储，便于单测。
 */
export const CHUNK_RATIOS = [0.05, 0.1, 0.25, 0.5] as const;

/** 节点过期超过这个窗口就不再补发，避免长时间离线后一次性轰炸 */
export const CHUNK_DUE_WINDOW_MS = 10 * 60 * 1000;

/** 创建超过这个时长的任务不再追提醒（早已不是当天的进行中任务） */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface ChunkReminder {
  /** 持久化去重键：任务 id + 节点百分比 */
  key: string;
  task: TaskData;
  percent: number;
  dueAt: number;
  /** 从创建到现在已经过去的分钟数 */
  elapsedMinutes: number;
  estimatedMinutes: number;
}

export interface ChunkCheckResult {
  /** 本轮最多只展示一个（最新的）到点节点 */
  due: ChunkReminder | null;
  /** 需要标记为「已提醒」的键，包含过期未展示的节点 */
  consumed: string[];
}

export function chunkKey(taskId: string, percent: number): string {
  return `${taskId}@${percent}`;
}

export function collectChunkReminders(
  tasks: TaskData[],
  notified: ReadonlySet<string>,
  now: number,
): ChunkCheckResult {
  let due: ChunkReminder | null = null;
  const consumed: string[] = [];

  for (const task of tasks) {
    // 已完成 / 没有预计时长 / 没有创建时间的任务不参与
    if (task.completed) continue;
    const estimated = task.estimatedMinutes;
    if (!estimated || estimated <= 0) continue;
    const created = task.createdAt ? Date.parse(task.createdAt) : NaN;
    if (!Number.isFinite(created) || now - created > MAX_AGE_MS) continue;

    const durationMs = estimated * 60_000;

    for (const ratio of CHUNK_RATIOS) {
      const percent = Math.round(ratio * 100);
      const key = chunkKey(task.id, percent);
      if (notified.has(key)) continue;

      const dueAt = created + durationMs * ratio;
      if (now < dueAt) continue;

      consumed.push(key);
      // 过期太久的节点只记账不弹窗
      if (now - dueAt > CHUNK_DUE_WINDOW_MS) continue;
      if (!due || dueAt > due.dueAt) {
        due = {
          key,
          task,
          percent,
          dueAt,
          elapsedMinutes: Math.max(1, Math.round((now - created) / 60_000)),
          estimatedMinutes: estimated,
        };
      }
    }
  }

  return { due, consumed };
}

/** 提醒文案：说明是哪个任务、已经用掉多少时间 */
export function chunkReminderText(reminder: ChunkReminder): string {
  return `「${reminder.task.title}」已进行 ${reminder.elapsedMinutes} 分钟（预计 ${reminder.estimatedMinutes} 分钟），还没完成哦`;
}
