import { prisma } from '../db';
import { configureWebPush, sendWebPush } from '../push';
import {
  processDueReminders,
  REMINDER_POLL_MS,
  type DeliveryDeps,
  type ProcessReminderDeps,
  type PushSubscriptionRow,
  type ReminderPushPayload,
} from './core';
import {
  CHUNK_MAX_AGE_MS,
  processDueChunkReminders,
  type ProcessChunkDeps,
} from './chunks';

/**
 * 服务端提醒调度器：在 Next.js 进程内定时扫库，把到点提醒推给订阅设备。
 * - webpush 订阅：走 VAPID Web Push（浏览器页面/浏览器关闭后仍可提醒）；
 * - desktop 订阅：写入 DesktopNotification 队列，由 Electron 主进程轮询后弹原生通知；
 * - 同一轮同时处理「任务到点提醒」与「分段进度追提醒」。
 *
 * 多实例部署时通过原子认领保证同一条提醒只会被一个实例推送。
 */

type GlobalWithScheduler = typeof globalThis & {
  __daymindReminderScheduler?: boolean;
};

function logScheduler(
  level: 'info' | 'warn' | 'error',
  event: string,
  data?: Record<string, unknown>,
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    scope: 'reminder-scheduler',
    level,
    event,
    ...data,
  });
  if (level === 'info') console.log(line);
  else console.warn(line);
}

/** 桌面壳没有 Web Push 端点：把通知写入队列，由 Electron 主进程拉取 */
async function queueDesktopNotification(
  subscription: PushSubscriptionRow,
  payload: ReminderPushPayload,
): Promise<void> {
  await prisma.desktopNotification.create({
    data: {
      userId: subscription.userId,
      subscriptionId: subscription.id,
      payload: JSON.stringify(payload),
    },
  });
}

export function startReminderScheduler(): void {
  // 构建期不启动，避免构建进程持有定时器或连库
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  const globalState = globalThis as GlobalWithScheduler;
  if (globalState.__daymindReminderScheduler) return;
  globalState.__daymindReminderScheduler = true;

  let pushConfigured = false;
  try {
    pushConfigured = Boolean(configureWebPush());
  } catch (error) {
    logScheduler('error', 'push_config_error', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return;
  }
  if (!pushConfigured) {
    logScheduler('info', 'push_disabled', {
      reason: 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY 未配置或无效，后台推送不启用（页面内提醒照常）',
    });
    return;
  }

  let running = false;

  const findSubscriptions = (userId: string): Promise<PushSubscriptionRow[]> =>
    prisma.pushSubscription.findMany({
      where: { userId },
      select: {
        id: true,
        userId: true,
        kind: true,
        endpoint: true,
        p256dh: true,
        auth: true,
        failureCount: true,
      },
    });

  const deliveryDeps: DeliveryDeps = {
    send: (subscription, payload) =>
      subscription.kind === 'desktop'
        ? queueDesktopNotification(subscription, payload)
        : sendWebPush(subscription, payload),
    markSuccess: (id) =>
      prisma.pushSubscription
        .update({
          where: { id },
          data: { lastSuccessAt: new Date(), failureCount: 0 },
        })
        .then(() => undefined),
    markFailure: (id, failureCount) =>
      prisma.pushSubscription
        .update({ where: { id }, data: { failureCount } })
        .then(() => undefined),
    removeSubscription: (id) =>
      prisma.pushSubscription.deleteMany({ where: { id } }).then(() => undefined),
    log: logScheduler,
  };

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();

      const reminderDeps: ProcessReminderDeps = {
        ...deliveryDeps,
        now,
        findCandidates: () =>
          prisma.task.findMany({
            where: { completed: false, reminderAt: { not: null } },
            select: {
              id: true,
              userId: true,
              title: true,
              time: true,
              reminderAt: true,
              reminderNotifiedFor: true,
              completed: true,
            },
            orderBy: { reminderAt: 'asc' },
            take: 200,
          }),
        findSubscriptions,
        claim: async (task) => {
          const updated = await prisma.task.updateMany({
            where: {
              id: task.id,
              userId: task.userId,
              completed: false,
              reminderAt: task.reminderAt,
              OR: [
                { reminderNotifiedFor: null },
                { reminderNotifiedFor: { not: task.reminderAt } },
              ],
            },
            data: { reminderNotifiedFor: task.reminderAt },
          });
          return updated.count === 1;
        },
      };

      const chunkDeps: ProcessChunkDeps = {
        ...deliveryDeps,
        now,
        findCandidates: () =>
          prisma.task.findMany({
            where: {
              completed: false,
              estimatedMinutes: { not: null },
              createdAt: { gte: new Date(now - CHUNK_MAX_AGE_MS) },
            },
            select: {
              id: true,
              userId: true,
              title: true,
              time: true,
              completed: true,
              estimatedMinutes: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'asc' },
            take: 200,
          }),
        findDeliveredPercents: async (taskId) => {
          const rows = await prisma.chunkReminderDelivery.findMany({
            where: { taskId },
            select: { percent: true },
          });
          return new Set(rows.map((row) => row.percent));
        },
        claim: async (task, percent) => {
          try {
            await prisma.chunkReminderDelivery.create({
              data: { taskId: task.id, userId: task.userId, percent },
            });
            return true;
          } catch (error) {
            const code =
              typeof error === 'object' && error !== null && 'code' in error
                ? String((error as { code?: unknown }).code)
                : '';
            // P2002 = 已被其它实例认领；P2003 = 任务已被删除
            if (code === 'P2002' || code === 'P2003') return false;
            throw error;
          }
        },
        findSubscriptions,
      };

      const reminders = await processDueReminders(reminderDeps);
      const chunks = await processDueChunkReminders(chunkDeps);

      if (reminders.claimed > 0 || reminders.failed > 0) {
        logScheduler('info', 'reminders_processed', { ...reminders });
      }
      if (chunks.claimed > 0 || chunks.failed > 0) {
        logScheduler('info', 'chunks_processed', { ...chunks });
      }
    } catch (error) {
      logScheduler('error', 'scheduler_tick_failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    } finally {
      running = false;
    }
  };

  // 启动后稍等一会儿再首轮扫描，避免与进程启动阶段的其它初始化抢资源
  const initial = setTimeout(() => void tick(), 3_000);
  initial.unref?.();
  const timer = setInterval(() => void tick(), REMINDER_POLL_MS);
  timer.unref?.();

  logScheduler('info', 'scheduler_started', { intervalMs: REMINDER_POLL_MS });
}
