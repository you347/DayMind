import { prisma, TASK_WITH_SUBTASKS_INCLUDE } from './db';
import { dateKeyFromOffset, todayKey } from './date';
import { listActiveNotifications } from './notifications';
import { ensureSeededOnce } from './seed';
import type { AuthUser } from './auth/session';
import { AppSnapshot } from '@/app/types';
import { toServerState } from './mappers';

/** 首次启动时的示例任务，避免新用户面对空白页面 */
function seedTaskData(userId: string) {
  const date = todayKey();
  return [
    {
      userId,
      date,
      time: '10:00',
      title: '深度专注（低能耗）',
      desc: '处理基础邮件，不消耗过多脑力。',
      icon: 'Briefcase',
      color: 'blue',
      duration: '90 分钟',
      location: 'Home Office',
      priority: 'high',
      estimatedMinutes: 90,
      source: 'seed',
    },
    {
      userId,
      date,
      time: '11:30',
      title: '正念休息',
      desc: '泡一杯热茶，做 5 分钟冥想。',
      icon: 'Sparkles',
      color: 'purple',
      duration: '30 分钟',
      location: 'Living Room',
      priority: 'medium',
      estimatedMinutes: 30,
      source: 'seed',
    },
    {
      userId,
      date,
      time: '12:30',
      title: '慢节奏午餐',
      desc: '远离屏幕，好好吃饭。',
      icon: 'Coffee',
      color: 'slate',
      duration: '60 分钟',
      location: '餐厅',
      priority: 'low',
      estimatedMinutes: 60,
      source: 'seed',
    },
  ];
}

export async function ensurePreference(userId: string) {
  return prisma.preference.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });
}

/** 每个用户只播种一次；失败不缓存，下次请求可以重试 */
const seedPromises = new Map<string, Promise<void>>();

function ensureSeedTasks(userId: string): Promise<void> {
  const cached = seedPromises.get(userId);
  if (cached) return cached;

  const pending = ensureSeededOnce(
    `seed:tasks:${userId}`,
    async () => (await prisma.task.count({ where: { userId } })) === 0,
    async () => {
      await prisma.task.createMany({ data: seedTaskData(userId) });
    },
  ).catch((error: unknown) => {
    seedPromises.delete(userId);
    throw error;
  });

  seedPromises.set(userId, pending);
  return pending;
}

/** 一次性加载当前用户所需的状态；默认按时间窗口裁剪任务，all=true 保持旧全量行为 */
export async function loadServerState(
  user: AuthUser,
  options?: { taskDays?: number; all?: boolean },
): Promise<AppSnapshot> {
  await ensureSeedTasks(user.id);

  const all = options?.all === true;
  const taskDays = options?.taskDays ?? 180;
  const from = dateKeyFromOffset(-taskDays);
  const to = dateKeyFromOffset(60);
  const taskWhere = all
    ? { userId: user.id }
    : {
        userId: user.id,
        // 窗口内任务 + 全部未完成任务（未完成的不受日期限制）
        OR: [{ date: { gte: from, lte: to } }, { completed: false }],
      };

  const [tasks, recentMessages, preference, notifications] = await Promise.all([
    prisma.task.findMany({
      where: taskWhere,
      include: TASK_WITH_SUBTASKS_INCLUDE,
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
    }),
    // 先按时间倒序取最近 100 条，再反转回正序，避免消息超过 100 条后看不到最新对话
    prisma.chatMessage.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    }),
    ensurePreference(user.id),
    listActiveNotifications(user.id),
  ]);

  const snapshot = toServerState(
    tasks,
    recentMessages.reverse(),
    preference,
    {
      id: user.id,
      username: user.username,
      email: user.email,
      emailVerified: user.emailVerified,
    },
    notifications,
  );

  return { ...snapshot, taskWindow: all ? null : { from, to } };
}
