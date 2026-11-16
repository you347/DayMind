import { prisma, TASK_WITH_SUBTASKS_INCLUDE } from './db';
import { todayKey } from './date';
import { AppSnapshot } from '@/app/types';
import { toServerState } from './mappers';

/** 首次启动时的示例任务，避免新用户面对空白页面 */
function seedTaskData() {
  const date = todayKey();
  return [
    {
      id: 'seed-1',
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
      id: 'seed-2',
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
      id: 'seed-3',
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

export async function ensurePreference() {
  return prisma.preference.upsert({
    where: { id: 'default' },
    update: {},
    create: { id: 'default' },
  });
}

/** 播种只做一次：此前每次读取状态都执行一次 COUNT */
let seedPromise: Promise<void> | null = null;

async function ensureSeedTasks(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const count = await prisma.task.count();
      if (count === 0) await prisma.task.createMany({ data: seedTaskData() });
    })().catch((error: unknown) => {
      // 失败不缓存，下次请求可以重试
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

/** 一次性加载前端所需的全部状态 */
export async function loadServerState(): Promise<AppSnapshot> {
  await ensureSeedTasks();
  const [tasks, recentMessages, preference] = await Promise.all([
    prisma.task.findMany({ include: TASK_WITH_SUBTASKS_INCLUDE, orderBy: [{ date: 'asc' }, { time: 'asc' }] }),
    // 先按时间倒序取最近 100 条，再反转回正序，避免消息超过 100 条后看不到最新对话
    prisma.chatMessage.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    }),
    ensurePreference(),
  ]);

  return toServerState(tasks, recentMessages.reverse(), preference);
}
