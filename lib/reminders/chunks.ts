/**
 * 分段追提醒的服务端调度：以任务创建时间为起点，按预计时长的固定比例节点各提醒一次。
 * 通过 ChunkReminderDelivery 唯一约束（taskId + percent）做多实例原子认领；
 * 与页面内 chunkReminders.ts 共用比例与补发窗口常量。
 */
import { CHUNK_DUE_WINDOW_MS, CHUNK_RATIOS } from '../chunkReminders';
import {
  deliverToSubscriptions,
  type DeliveryDeps,
  type ProcessReminderResult,
  type PushSubscriptionRow,
  type ReminderPushPayload,
} from './core';

/** 创建超过这个时长的任务不再追提醒（早已不是当天的进行中任务） */
export const CHUNK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface ChunkTaskRow {
  id: string;
  userId: string;
  title: string;
  time: string;
  completed: boolean;
  estimatedMinutes: number | null;
  createdAt: Date | string;
}

export interface ChunkNode {
  percent: number;
  dueAt: number;
  /** 是否仍在补发窗口内（过期太久只记账不推送） */
  active: boolean;
}

function createdAtMs(task: ChunkTaskRow): number {
  return task.createdAt instanceof Date ? task.createdAt.getTime() : Date.parse(String(task.createdAt));
}

/** 列出任务已经到点的分段节点（按 dueAt 升序，最后一个是最近到点的） */
export function listDueChunkNodes(task: ChunkTaskRow, now: number): ChunkNode[] {
  if (task.completed) return [];
  const estimated = task.estimatedMinutes;
  if (!estimated || estimated <= 0) return [];
  const created = createdAtMs(task);
  if (!Number.isFinite(created) || now - created > CHUNK_MAX_AGE_MS) return [];

  const durationMs = estimated * 60_000;
  return CHUNK_RATIOS.map((ratio) => {
    const percent = Math.round(ratio * 100);
    const dueAt = created + durationMs * ratio;
    return { percent, dueAt, active: now - dueAt <= CHUNK_DUE_WINDOW_MS };
  }).filter((node) => now >= node.dueAt);
}

export function buildChunkPayload(
  task: ChunkTaskRow,
  node: ChunkNode,
  now: number,
): ReminderPushPayload {
  const elapsedMinutes = Math.max(1, Math.round((now - createdAtMs(task)) / 60_000));
  return {
    title: 'DayMind 进度提醒',
    body: `「${task.title}」已进行 ${elapsedMinutes} 分钟（预计 ${task.estimatedMinutes} 分钟），还没完成哦`,
    tag: `daymind-chunk-${task.id}-${node.percent}`,
    taskId: task.id,
    url: '/',
    kind: 'progress',
  };
}

export interface ProcessChunkDeps extends DeliveryDeps {
  now: number;
  findCandidates: () => Promise<ChunkTaskRow[]>;
  findDeliveredPercents: (taskId: string) => Promise<Set<number>>;
  /** 原子认领某个分段节点（写 ChunkReminderDelivery），已被认领返回 false */
  claim: (task: ChunkTaskRow, percent: number) => Promise<boolean>;
  findSubscriptions: (userId: string) => Promise<PushSubscriptionRow[]>;
}

export async function processDueChunkReminders(
  deps: ProcessChunkDeps,
): Promise<ProcessReminderResult> {
  const result: ProcessReminderResult = { claimed: 0, sent: 0, failed: 0, removed: 0 };
  const candidates = await deps.findCandidates();

  for (const task of candidates) {
    const due = listDueChunkNodes(task, deps.now);
    if (due.length === 0) continue;

    const delivered = await deps.findDeliveredPercents(task.id);
    const pending = due.filter((node) => !delivered.has(node.percent));
    if (pending.length === 0) continue;

    // 同一轮只推送最新到点的节点；更早的节点（无论是否过期）直接记账不再推送
    const latest = pending[pending.length - 1];

    if (latest.active) {
      const subscriptions = await deps.findSubscriptions(task.userId);
      // 没有订阅设备时先不认领，窗口内刚订阅上还能补收
      if (subscriptions.length === 0) continue;

      const claimed = await deps.claim(task, latest.percent);
      if (!claimed) continue;
      result.claimed += 1;

      for (const node of pending.slice(0, -1)) {
        await deps.claim(task, node.percent);
      }

      const payload = buildChunkPayload(task, latest, deps.now);
      await deliverToSubscriptions(deps, subscriptions, payload, result, {
        taskId: task.id,
        percent: latest.percent,
      });
    } else {
      // 最新节点也已过期：全部静默记账，避免后续重复扫描
      for (const node of pending) {
        await deps.claim(task, node.percent);
      }
    }
  }

  return result;
}
