import { expandOccurrenceDates, REPEAT_LABEL } from '../repeat';
import type { AiOp } from '../schemas';
import { prisma, TASK_WITH_SUBTASKS_INCLUDE } from '../db';
import { shiftDateKey, type ContextTaskRef } from './context';
import { UNDO_WINDOW_MS, type DeletedTaskUndo } from './undo';

export interface OpsResult {
  ok: number;
  failed: number;
  /** 每条指令的执行说明，拼进回复让用户看到「到底动了什么」 */
  notes: string[];
  /** 本轮被删除、可在撤销窗口内恢复的任务 */
  deletedTasks?: DeletedTaskUndo[];
}

/**
 * 本地 7B 倾向把「以后简洁点」当成闲聊口头答应，不稳妥地输出 ops。
 * 对这类明确的偏好指令做确定性兜底：模型没给 ops 时也能落库。
 */
export function inferPreferenceOps(text: string): AiOp[] {
  const ops: AiOp[] = [];
  if (!/(以后|今后|说话|语气|风格|回复)/.test(text)) return ops;
  if (/(简洁|直接|精简|简短|干脆)/.test(text)) {
    ops.push({ type: 'update_preferences', tone: 80 });
  } else if (/(温柔|耐心|暖一点|共情)/.test(text)) {
    ops.push({ type: 'update_preferences', tone: 20 });
  }
  if (/(详细|多写|细致|具体一点)/.test(text)) {
    ops.push({ type: 'update_preferences', detailed: true });
  } else if (/(简短|少写|别太长|精简)/.test(text)) {
    ops.push({ type: 'update_preferences', detailed: false });
  }
  return ops;
}

/**
 * 按白名单执行 AI 操作指令。
 * - 只能引用注入上下文里的短 ID，且强制 userId 归属校验，越权引用一律按「找不到」处理；
 * - 每条指令独立 try/catch，单条失败不影响其余指令，也绝不阻断聊天主流程。
 */
export async function applyOps(
  userId: string,
  ops: AiOp[],
  taskRefs: Map<string, ContextTaskRef>,
  today: string,
  currentTime: string,
): Promise<OpsResult> {
  const result: OpsResult = { ok: 0, failed: 0, notes: [] };
  const failNote = (note: string) => {
    result.failed += 1;
    result.notes.push(`${note}（未执行）`);
  };

  for (const op of ops) {
    try {
      switch (op.type) {
        case 'complete_task':
        case 'uncomplete_task': {
          const ref = taskRefs.get(op.target);
          if (!ref) {
            failNote(`找不到编号 #${op.target}`);
            break;
          }
          const updated = await prisma.task.updateMany({
            where: { id: ref.id, userId },
            data: { completed: op.type === 'complete_task' },
          });
          if (updated.count === 0) {
            failNote(`找不到任务「${ref.title}」`);
            break;
          }
          result.ok += 1;
          result.notes.push(
            `${op.type === 'complete_task' ? '完成' : '重新打开'}任务「${ref.title}」`,
          );
          break;
        }

        case 'update_task': {
          const ref = taskRefs.get(op.target);
          if (!ref) {
            failNote(`找不到编号 #${op.target}`);
            break;
          }
          const data: { time?: string; title?: string; date?: string } = {};
          if (op.time !== undefined) data.time = op.time;
          if (op.title !== undefined) data.title = op.title;
          if (op.date !== undefined) data.date = op.date;
          if (Object.keys(data).length === 0) {
            failNote(`#${op.target} 没有给出要修改的内容`);
            break;
          }
          const updated = await prisma.task.updateMany({ where: { id: ref.id, userId }, data });
          if (updated.count === 0) {
            failNote(`找不到任务「${ref.title}」`);
            break;
          }
          result.ok += 1;
          result.notes.push(`调整任务「${ref.title}」`);
          break;
        }

        case 'delete_task': {
          const ref = taskRefs.get(op.target);
          if (!ref) {
            failNote(`找不到编号 #${op.target}`);
            break;
          }
          const snapshot = await prisma.task.findFirst({
            where: { id: ref.id, userId },
            include: TASK_WITH_SUBTASKS_INCLUDE,
          });
          if (!snapshot) {
            failNote(`找不到任务「${ref.title}」`);
            break;
          }
          // 顺手清理该账号已过期的撤销记录，避免快照表无限增长
          await prisma.taskDeletion
            .deleteMany({ where: { userId, expiresAt: { lte: new Date() } } })
            .catch(() => undefined);

          const payload = {
            id: snapshot.id,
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
            createdAt: snapshot.createdAt.toISOString(),
            subtasks: snapshot.subtasks.map((subtask) => ({
              id: subtask.id,
              title: subtask.title,
              completed: subtask.completed,
              position: subtask.position,
            })),
          };
          const [deletion] = await prisma.$transaction([
            prisma.taskDeletion.create({
              data: {
                userId,
                taskId: snapshot.id,
                title: snapshot.title,
                snapshot: JSON.stringify(payload),
                expiresAt: new Date(Date.now() + UNDO_WINDOW_MS),
              },
            }),
            prisma.task.delete({ where: { id: snapshot.id, userId } }),
          ]);
          result.ok += 1;
          result.notes.push(`删除任务「${snapshot.title}」`);
          (result.deletedTasks ??= []).push({ token: deletion.id, title: snapshot.title });
          break;
        }

        case 'toggle_habit_check': {
          const habits = await prisma.habit.findMany({
            where: { userId },
            select: { id: true, name: true },
          });
          const habit = habits.find(
            (row) => row.name.trim().toLowerCase() === op.habit.trim().toLowerCase(),
          );
          if (!habit) {
            failNote(`找不到习惯「${op.habit}」`);
            break;
          }
          const date = op.date ?? today;
          const existing = await prisma.habitCheck.findUnique({
            where: { habitId_date: { habitId: habit.id, date } },
          });
          const target = op.checked ?? !existing;
          if (target && !existing) {
            await prisma.habitCheck.create({ data: { habitId: habit.id, date } });
          } else if (!target && existing) {
            await prisma.habitCheck.delete({
              where: { habitId_date: { habitId: habit.id, date } },
            });
          }
          result.ok += 1;
          result.notes.push(`${target ? '打卡' : '取消打卡'}「${habit.name}」`);
          break;
        }

        case 'create_recurring_task': {
          // 今天对应时间已过时从明天开始，避免创建一条刚生成就过期的重复任务
          const startBase = op.startDate ?? today;
          const shifted = startBase === today && op.time < currentTime;
          const start = shifted ? shiftDateKey(today, 1) : startBase;
          const dates = expandOccurrenceDates(start, op.repeatRule);
          await prisma.task.createMany({
            data: dates.map((date) => ({
              userId,
              date,
              time: op.time,
              title: op.title,
              desc: op.desc,
              color: 'blue',
              icon: 'Sparkles',
              priority: 'medium',
              estimatedMinutes: op.estimatedMinutes ?? null,
              repeatRule: op.repeatRule,
              source: 'ai',
            })),
          });
          result.ok += 1;
          result.notes.push(
            `创建重复任务「${op.title}」（${REPEAT_LABEL[op.repeatRule]}，共 ${dates.length} 天）`,
          );
          break;
        }

        case 'update_preferences': {
          const data: { tone?: number; detailed?: boolean; city?: string } = {};
          if (op.tone !== undefined) data.tone = op.tone;
          if (op.detailed !== undefined) data.detailed = op.detailed;
          if (op.city !== undefined) data.city = op.city;
          if (Object.keys(data).length === 0) {
            failNote('没有给出要修改的偏好');
            break;
          }
          await prisma.preference.upsert({
            where: { userId },
            update: data,
            create: { userId, ...data },
          });
          result.ok += 1;
          result.notes.push('更新了偏好设置');
          break;
        }
      }
    } catch (error) {
      failNote(`${op.type} 执行失败`);
      console.error('[chat] op_failed', op.type, error);
    }
  }

  return result;
}
