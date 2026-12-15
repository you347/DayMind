import { randomUUID } from 'node:crypto';
import { aiOutputSchema } from '../schemas';
import type { ContextTaskRef } from './context';
import { applyOps, inferPreferenceOps, type OpsResult } from './ops';
import { persistPlan } from './plan';
import {
  FALLBACK_INVALID_REPLY,
  persistAssistantMessage,
  persistHabits,
  persistMeta,
  safePersist,
  type LogFn,
} from './persist';
import { TaskData, ChatReply } from '../../app/types';

export type ChatResultContext = {
  userId: string;
  startedAt: number;
  attempt: number;
  today: string;
  currentTime: string;
  /** 本次请求注入上下文的短 ID 映射，ops 只能引用其中的任务 */
  taskRefs: Map<string, ContextTaskRef>;
  /** 用户本轮原话，用于偏好类指令的确定性兜底 */
  lastUserText: string;
  log: LogFn;
};

export function extractJsonObject(text: string): unknown | null {
  let candidate = text.trim();

  const fenced = candidate.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) candidate = fenced[1].trim();

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * 校验模型完整输出并落库，返回最终给客户端的数据。
 * 解析/校验失败时不清空已有任务，只返回兜底文案（planApplied=false）。
 */
export async function buildChatResult(
  content: string,
  planDate: string,
  context: ChatResultContext,
  allowPlan = true,
): Promise<ChatReply> {
  const invalidReply = (reason: 'not_json' | 'schema_mismatch', issues?: string[]) =>
    fallbackResult(context, reason, issues);

  const json = extractJsonObject(content);
  if (json === null) {
    return invalidReply('not_json');
  }

  const validated = aiOutputSchema.safeParse(json);
  if (!validated.success) {
    return invalidReply(
      'schema_mismatch',
      validated.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`),
    );
  }

  const output = validated.data;

  // 今日计划里早于当前时刻的任务直接剔除：整轮拒绝会让用户一无所获，
  // 只保留还能执行的部分，并在回复里说明被略过了几条。
  const requested = allowPlan && output.plan ? output.plan : [];
  const kept =
    planDate === context.today
      ? requested.filter((task) => task.time >= context.currentTime)
      : requested;
  const droppedCount = requested.length - kept.length;
  if (droppedCount > 0) {
    context.log('warn', 'past_plan_dropped', {
      currentTime: context.currentTime,
      planDate,
      dropped: droppedCount,
      kept: kept.length,
    });
  }

  // 复盘模式不产出计划：即使模型越权输出了 plan 也直接忽略
  const plan: TaskData[] | null =
    kept.length > 0
      ? kept.map((task) => ({
          id: randomUUID(),
          // 计划刚落库，createdAt 取当前时间即可作为分段提醒的计时起点
          createdAt: new Date().toISOString(),
          date: planDate,
          time: task.time,
          title: task.title,
          desc: task.desc,
          color: task.color,
          icon: task.icon,
          duration: task.duration,
          location: task.location,
          completed: false,
          priority: task.priority,
          estimatedMinutes: task.estimatedMinutes,
          reminderAt: task.reminderAt ?? null,
          source: 'ai' as const,
        }))
      : null;

  // qwen 偶发输出空白回复，展示时兜底为固定文案
  const baseReply =
    output.reply.trim() || '我收到了你的消息，但这次没能组织好语言，请再试一次 🌸';
  const dropNote =
    droppedCount === 0
      ? ''
      : plan === null
        ? `\n\n（今天 ${context.currentTime} 之前的时间都已过去，这次没有可执行的新任务安排，原计划保持不变）`
        : `\n\n（已略过 ${droppedCount} 个早于 ${context.currentTime} 的安排）`;

  // 习惯创建与当日时间无关：即使对应时段已过，习惯也会落库供明天开始打卡。
  // 复盘模式（allowPlan=false）不创建任何东西。
  // 两道确定性去重：与同一轮 ops 里的重复任务/打卡同名的习惯不再重复创建。
  const recurringTitles = (allowPlan && output.ops ? output.ops : [])
    .filter((op) => op.type === 'create_recurring_task')
    .map((op) => op.title);
  const checkedHabits = (allowPlan && output.ops ? output.ops : [])
    .filter((op) => op.type === 'toggle_habit_check')
    .map((op) => op.habit);
  const requestedHabits = (allowPlan && output.habits ? output.habits : []).filter((habit) => {
    const name = habit.name.trim().toLowerCase();
    const overlapsTask = recurringTitles.some((title) => {
      const lower = title.toLowerCase();
      return lower.includes(name) || name.includes(lower);
    });
    const overlapsCheck = checkedHabits.some((value) => value.trim().toLowerCase() === name);
    return !overlapsTask && !overlapsCheck;
  });
  let habitsCreated: ChatReply['habitsCreated'] = [];
  let habitNote = '';
  if (requestedHabits.length > 0) {
    try {
      const { created, skippedNames } = await persistHabits(context.userId, requestedHabits);
      habitsCreated = created;
      if (created.length > 0) {
        habitNote += `\n\n（已为你创建习惯：${created.map((h) => `「${h.name}」`).join('')}，可在「习惯」页每天打卡）`;
      }
      if (skippedNames.length > 0) {
        habitNote += `\n\n（习惯 ${skippedNames.map((name) => `「${name}」`).join('')} 已存在，未重复创建）`;
      }
      if (created.length > 0) {
        context.log('info', 'habits_created', {
          userId: context.userId,
          count: created.length,
          skipped: skippedNames.length,
        });
      }
    } catch (error) {
      context.log('error', 'persist_habits_failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  // 先落计划（会替换当天普通任务），再执行 ops，避免操作结果被随后的计划替换覆盖
  if (plan) {
    await safePersist(context.log, 'persist_plan_failed', () =>
      persistPlan(context.userId, plan, planDate),
    );
  }

  // 操作指令：复盘模式不执行；单条失败只记说明，不阻断聊天
  let requestedOps = allowPlan && output.ops ? output.ops : [];
  if (allowPlan && requestedOps.length === 0) {
    const inferred = inferPreferenceOps(context.lastUserText);
    if (inferred.length > 0) {
      requestedOps = inferred;
      context.log('info', 'ops_inferred', { count: inferred.length });
    }
  }
  let opsResult: OpsResult = { ok: 0, failed: 0, notes: [] };
  if (requestedOps.length > 0) {
    opsResult = await applyOps(
      context.userId,
      requestedOps,
      context.taskRefs,
      context.today,
      context.currentTime,
    );
    context.log('info', 'ops_applied', {
      total: requestedOps.length,
      ok: opsResult.ok,
      failed: opsResult.failed,
    });
  }
  const opsNote = opsResult.notes.length > 0 ? `\n\n（${opsResult.notes.join('；')}）` : '';

  const reply = `${baseReply}${dropNote}${habitNote}${opsNote}`;
  await safePersist(context.log, 'persist_reply_failed', () =>
    persistAssistantMessage(
      context.userId,
      reply,
      Boolean(plan) || habitsCreated.length > 0 || opsResult.ok > 0,
    ),
  );
  if (output.meta) {
    await safePersist(context.log, 'persist_meta_failed', () =>
      persistMeta(context.userId, output.meta!),
    );
  }

  context.log('info', 'success', {
    userId: context.userId,
    latencyMs: Date.now() - context.startedAt,
    attempt: context.attempt,
    planDate,
    planSize: plan?.length ?? 0,
    habitsCreated: habitsCreated.length,
    opsOk: opsResult.ok,
    opsFailed: opsResult.failed,
    hasMeta: Boolean(output.meta),
  });

  return {
    reply,
    plan,
    habitsCreated,
    opsApplied: { ok: opsResult.ok, failed: opsResult.failed },
    deletedTasks: opsResult.deletedTasks ?? [],
    meta: output.meta ?? null,
    planApplied: Boolean(plan),
  };
}

async function fallbackResult(
  context: ChatResultContext,
  reason: 'not_json' | 'schema_mismatch',
  issues?: string[],
): Promise<ChatReply> {
  context.log('warn', 'invalid_ai_output', {
    reason,
    ...(issues ? { issues } : {}),
    attempt: context.attempt,
  });
  await safePersist(context.log, 'persist_reply_failed', () =>
    persistAssistantMessage(context.userId, FALLBACK_INVALID_REPLY, false),
  );
  return {
    reply: FALLBACK_INVALID_REPLY,
    plan: null,
    habitsCreated: [],
    opsApplied: { ok: 0, failed: 0 },
    deletedTasks: [],
    meta: null,
    planApplied: false,
  };
}
