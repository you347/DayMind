/**
 * 服务端提醒核心：判定到期任务、生成推送载荷、按订阅逐个投递并维护订阅健康度。
 * 不直接依赖 Prisma / web-push，便于用假实现单测；实际装配见 scheduler.ts。
 */

/** 到期后超过这个窗口不再补发，避免服务重启后一次性轰炸历史提醒 */
export const REMINDER_DUE_WINDOW_MS = 15 * 60 * 1000;
/** 调度轮询间隔 */
export const REMINDER_POLL_MS = 20_000;
/** 连续失败达到该次数后清理订阅 */
export const MAX_SUBSCRIPTION_FAILURES = 5;

export interface ReminderTaskRow {
  id: string;
  userId: string;
  title: string;
  time: string;
  reminderAt: string | null;
  reminderNotifiedFor: string | null;
  completed: boolean;
}

export interface PushSubscriptionRow {
  id: string;
  userId: string;
  /** webpush = 浏览器 PWA；desktop = Electron 桌面壳队列 */
  kind: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failureCount: number;
}

export interface ReminderPushPayload {
  title: string;
  body: string;
  tag: string;
  taskId: string;
  url: string;
  kind: 'reminder' | 'progress';
}

export function isReminderDue(
  task: ReminderTaskRow,
  now: number,
  windowMs = REMINDER_DUE_WINDOW_MS,
): boolean {
  if (task.completed || !task.reminderAt) return false;
  // 同一个 reminderAt 只推送一次；任务改到新时间后会重新匹配
  if (task.reminderNotifiedFor === task.reminderAt) return false;
  const dueAt = Date.parse(task.reminderAt);
  if (!Number.isFinite(dueAt)) return false;
  if (dueAt > now) return false;
  return now - dueAt <= windowMs;
}

export function buildReminderPayload(task: ReminderTaskRow): ReminderPushPayload {
  return {
    title: 'DayMind 提醒',
    body: `该做「${task.title}」了（${task.time}）`,
    tag: `daymind-task-${task.id}`,
    taskId: task.id,
    url: '/',
    kind: 'reminder',
  };
}

/** 订阅投递与维护所需的依赖（Web Push 与桌面壳队列共用） */
export interface DeliveryDeps {
  send: (subscription: PushSubscriptionRow, payload: ReminderPushPayload) => Promise<void>;
  markSuccess?: (subscriptionId: string) => Promise<void>;
  markFailure?: (subscriptionId: string, failureCount: number) => Promise<void>;
  removeSubscription: (subscriptionId: string) => Promise<void>;
  log?: (level: 'info' | 'warn' | 'error', event: string, data?: Record<string, unknown>) => void;
}

export interface DeliveryResult {
  sent: number;
  failed: number;
  removed: number;
}

export function pushErrorStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const status = Number((error as { statusCode?: unknown }).statusCode);
    return Number.isFinite(status) ? status : undefined;
  }
  return undefined;
}

/** 把载荷投递给目标用户的全部订阅设备，并维护订阅健康度 */
export async function deliverToSubscriptions(
  deps: DeliveryDeps,
  subscriptions: PushSubscriptionRow[],
  payload: ReminderPushPayload,
  result: DeliveryResult,
  context: Record<string, unknown> = {},
): Promise<void> {
  for (const subscription of subscriptions) {
    try {
      await deps.send(subscription, payload);
      result.sent += 1;
      await deps.markSuccess?.(subscription.id);
    } catch (error) {
      result.failed += 1;
      const status = pushErrorStatus(error);
      const nextFailures = subscription.failureCount + 1;
      deps.log?.('warn', 'push_failed', {
        ...context,
        subscriptionId: subscription.id,
        subscriptionKind: subscription.kind,
        status: status ?? 0,
        failureCount: nextFailures,
        reason: error instanceof Error ? error.message : 'unknown',
      });
      // 404/410 表示订阅已失效（浏览器卸载/清数据），直接清理；其余错误累计后清理
      if (status === 404 || status === 410 || nextFailures >= MAX_SUBSCRIPTION_FAILURES) {
        await deps.removeSubscription(subscription.id);
        result.removed += 1;
      } else {
        await deps.markFailure?.(subscription.id, nextFailures);
      }
    }
  }
}

export interface ProcessReminderDeps extends DeliveryDeps {
  now: number;
  windowMs?: number;
  findCandidates: () => Promise<ReminderTaskRow[]>;
  findSubscriptions: (userId: string) => Promise<PushSubscriptionRow[]>;
  /** 原子认领任务（写入 reminderNotifiedFor），多实例下只有一个能成功 */
  claim: (task: ReminderTaskRow) => Promise<boolean>;
}

export interface ProcessReminderResult {
  claimed: number;
  sent: number;
  failed: number;
  removed: number;
}

export async function processDueReminders(
  deps: ProcessReminderDeps,
): Promise<ProcessReminderResult> {
  const result: ProcessReminderResult = { claimed: 0, sent: 0, failed: 0, removed: 0 };
  const windowMs = deps.windowMs ?? REMINDER_DUE_WINDOW_MS;
  const candidates = await deps.findCandidates();

  for (const task of candidates) {
    if (!isReminderDue(task, deps.now, windowMs)) continue;

    // 没有任何订阅设备时先不认领：窗口内用户刚订阅上还能收到这一条
    const subscriptions = await deps.findSubscriptions(task.userId);
    if (subscriptions.length === 0) continue;

    const claimed = await deps.claim(task);
    if (!claimed) continue;
    result.claimed += 1;

    const payload = buildReminderPayload(task);
    await deliverToSubscriptions(deps, subscriptions, payload, result, { taskId: task.id });
  }

  return result;
}
