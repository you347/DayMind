import { prisma } from '../db';
import { MESSAGE_MEMORY_LIMIT } from '../constants';
import type { RequestLogger } from '../observability';
import type { AiHabit } from '../schemas';

export type LogFn = RequestLogger['log'];

export const FALLBACK_INVALID_REPLY =
  '我收到了你的消息，但这次生成计划时格式出了点问题。当前计划保持不变，请再试一次 🌸';

/** 数据落库失败不应阻断聊天，只记录日志 */
export async function safePersist(
  log: LogFn,
  event: string,
  task: () => Promise<unknown>,
): Promise<void> {
  try {
    await task();
  } catch (error) {
    log('error', event, { reason: error instanceof Error ? error.message : 'unknown' });
  }
}

/** 给增强信息设置等待上限，超时返回 null，不拖慢主流程 */
export async function withTimeout<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function persistUserMessage(userId: string, content: string): Promise<void> {
  // 只对「短时间内的同一条消息」去重：网络失败后点重试不该把这句话记两遍，
  // 但隔一段时间又说同样一句（例如「好的」）时应该照常记录。
  const since = new Date(Date.now() - 60_000);
  const latest = await prisma.chatMessage.findFirst({
    where: { userId, role: 'user', createdAt: { gte: since } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  if (latest?.content === content) return;
  await prisma.chatMessage.create({ data: { userId, role: 'user', content } });
}

/** 从数据库读取当前用户最近对话作为模型记忆，避免客户端每次重复携带全部历史 */
export async function loadMemoryMessages(
  userId: string,
): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
  const rows = await prisma.chatMessage.findMany({
    where: { userId },
    // 同一毫秒写入的消息靠 id 兜底排序，避免记忆顺序在边界上抖动
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MESSAGE_MEMORY_LIMIT,
  });
  return rows.reverse().map((row) => ({
    role: row.role === 'ai' ? 'assistant' : 'user',
    content: row.content,
  }));
}

export async function persistAssistantMessage(
  userId: string,
  content: string,
  showTasks: boolean,
): Promise<void> {
  await prisma.chatMessage.create({ data: { userId, role: 'ai', content, showTasks } });
}

export async function persistMeta(
  userId: string,
  meta: { mood: string; energy: number },
): Promise<void> {
  await prisma.preference.upsert({
    where: { userId },
    update: { mood: meta.mood, energy: meta.energy },
    create: { userId, mood: meta.mood, energy: meta.energy },
  });
  // 追加历史记录，供数据洞察生成心情/能量趋势
  await prisma.moodLog.create({ data: { userId, mood: meta.mood, energy: meta.energy } });
}

/** 复盘模式：汇总某天的任务与专注数据（查询失败由调用方兜底） */
export async function loadTodayDataSummary(userId: string, today: string): Promise<string> {
  const dayStart = new Date(`${today}T00:00:00`);
  const [dayTasks, sessions] = await Promise.all([
    prisma.task.findMany({
      where: { userId, date: today },
      orderBy: { time: 'asc' },
    }),
    prisma.focusSession.findMany({
      where: {
        userId,
        startedAt: { gte: dayStart, lt: new Date(dayStart.getTime() + 86_400_000) },
      },
    }),
  ]);
  const focusMinutes = Math.round(sessions.reduce((sum, s) => sum + s.durationMs, 0) / 60_000);

  if (dayTasks.length === 0 && sessions.length === 0) {
    return '今天没有安排任务，也没有专注记录。';
  }

  const lines = [`共 ${dayTasks.length} 项任务，完成 ${dayTasks.filter((task) => task.completed).length} 项。`];
  const done = dayTasks.filter((task) => task.completed);
  if (done.length > 0) {
    lines.push(`已完成：${done.map((task) => `${task.time} ${task.title}`).join('、')}。`);
  }
  const pending = dayTasks.filter((task) => !task.completed);
  if (pending.length > 0) {
    lines.push(`未完成：${pending.map((task) => `${task.time} ${task.title}`).join('、')}。`);
  }
  lines.push(`专注 ${focusMinutes} 分钟（${sessions.length} 次）。`);
  return lines.join('\n');
}

/** 创建 AI 输出的习惯：同名（忽略大小写）习惯已存在时跳过，不重复创建 */
export async function persistHabits(
  userId: string,
  habits: AiHabit[],
): Promise<{ created: { id: string; name: string; icon: string; color: string }[]; skippedNames: string[] }> {
  const existing = await prisma.habit.findMany({ where: { userId }, select: { name: true } });
  const existingNames = new Set(existing.map((row) => row.name.trim().toLowerCase()));

  const created: { id: string; name: string; icon: string; color: string }[] = [];
  const skippedNames: string[] = [];
  // 同一轮里模型重复输出同名习惯也只创建一次
  const seen = new Set<string>();

  for (const habit of habits) {
    const key = habit.name.trim().toLowerCase();
    if (existingNames.has(key) || seen.has(key)) {
      skippedNames.push(habit.name);
      continue;
    }
    const row = await prisma.habit.create({
      data: { userId, name: habit.name, icon: habit.icon, color: habit.color },
    });
    seen.add(key);
    created.push({ id: row.id, name: row.name, icon: row.icon, color: row.color });
  }

  return { created, skippedNames };
}
