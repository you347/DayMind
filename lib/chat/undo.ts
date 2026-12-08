import type { TaskData } from '../../app/types';
import { prisma, TASK_WITH_SUBTASKS_INCLUDE } from '../db';
import { toTaskData } from '../mappers';
import { taskDeletionSnapshotSchema } from '../schemas';

/** AI 删除后的撤销窗口：足够覆盖聊天生成与用户反应时间 */
export const UNDO_WINDOW_MS = 10 * 60_000;

/** 返回给前端的撤销凭证；token 只对当前账号有效 */
export interface DeletedTaskUndo {
  token: string;
  title: string;
}

export interface RestoreDeletedResult {
  tasks: TaskData[];
  restored: number;
  /** 过期、已恢复或快照损坏而被跳过的数量 */
  skipped: number;
  expired: number;
  missing: number;
}

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

async function dropRecord(id: string): Promise<void> {
  await prisma.taskDeletion.delete({ where: { id } }).catch(() => undefined);
}

/** 按 token 恢复 AI 删除的任务；逐条处理，单条失败不影响其它任务 */
export async function restoreDeletedTasks(
  userId: string,
  tokens: string[],
  now = new Date(),
): Promise<RestoreDeletedResult> {
  const unique = [...new Set(tokens)];
  const records = await prisma.taskDeletion.findMany({
    where: { id: { in: unique }, userId },
  });

  const result: RestoreDeletedResult = {
    tasks: [],
    restored: 0,
    skipped: 0,
    expired: 0,
    missing: unique.length - records.length,
  };

  for (const record of records) {
    if (record.expiresAt <= now) {
      await dropRecord(record.id);
      result.expired += 1;
      result.skipped += 1;
      continue;
    }

    const parsed = taskDeletionSnapshotSchema.safeParse(
      (() => {
        try {
          return JSON.parse(record.snapshot);
        } catch {
          return null;
        }
      })(),
    );
    if (!parsed.success) {
      await dropRecord(record.id);
      result.skipped += 1;
      console.error('[chat] undo_snapshot_invalid', { userId, token: record.id });
      continue;
    }

    const snapshot = parsed.data;
    try {
      const task = await prisma.$transaction(async (tx) => {
        await tx.task.create({
          data: {
            id: snapshot.id,
            userId,
            date: snapshot.date,
            time: snapshot.time,
            title: snapshot.title,
            desc: snapshot.desc,
            color: snapshot.color,
            icon: snapshot.icon,
            duration: snapshot.duration,
            location: snapshot.location,
            completed: snapshot.completed,
            priority: snapshot.priority,
            estimatedMinutes: snapshot.estimatedMinutes,
            reminderAt: snapshot.reminderAt,
            source: snapshot.source,
            repeatRule: snapshot.repeatRule,
            createdAt: new Date(snapshot.createdAt),
          },
        });
        if (snapshot.subtasks.length > 0) {
          await tx.subtask.createMany({
            data: snapshot.subtasks.map((subtask) => ({
              id: subtask.id,
              taskId: snapshot.id,
              title: subtask.title,
              completed: subtask.completed,
              position: subtask.position,
            })),
          });
        }
        await tx.taskDeletion.delete({ where: { id: record.id } });
        return tx.task.findUniqueOrThrow({
          where: { id: snapshot.id },
          include: TASK_WITH_SUBTASKS_INCLUDE,
        });
      });

      result.tasks.push(toTaskData(task));
      result.restored += 1;
    } catch (error) {
      result.skipped += 1;
      // 任务已存在（并发点击或已恢复）时清掉陈旧记录，其它错误保留记录供重试
      if (isUniqueConflict(error)) {
        await dropRecord(record.id);
      } else {
        console.error('[chat] undo_restore_failed', {
          userId,
          token: record.id,
          reason: error instanceof Error ? error.message : 'unknown',
        });
      }
    }
  }

  return result;
}
