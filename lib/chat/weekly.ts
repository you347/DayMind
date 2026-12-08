import { prisma } from '../db';
import { toDateKey } from '../date';
import { shiftDateKey } from './context';

/** 每周洞察：汇总截至 today 的近 7 天任务完成率、专注时长、心情曲线与习惯打卡率 */
export async function loadWeeklyDataSummary(userId: string, today: string): Promise<string> {
  // 以请求传入的本地日期为锚点，避免客户端时区与服务端不一致时统计窗口错位
  const days = Array.from({ length: 7 }, (_, index) => shiftDateKey(today, index - 6));
  const start = days[0];
  const dayStart = new Date(`${start}T00:00:00`);
  const endExclusive = new Date(`${today}T00:00:00`);
  endExclusive.setDate(endExclusive.getDate() + 1);

  const [tasks, sessions, moods, habits] = await Promise.all([
    prisma.task.findMany({
      where: { userId, date: { in: days } },
      select: { date: true, completed: true },
    }),
    prisma.focusSession.findMany({
      where: { userId, startedAt: { gte: dayStart, lt: endExclusive } },
      select: { startedAt: true, durationMs: true },
    }),
    prisma.moodLog.findMany({
      where: { userId, createdAt: { gte: dayStart, lt: endExclusive } },
      orderBy: { createdAt: 'asc' },
      select: { mood: true, energy: true },
    }),
    prisma.habit.findMany({
      where: { userId },
      select: { name: true, checks: { where: { date: { in: days } }, select: { date: true } } },
    }),
  ]);

  const lines = [`统计区间：${start} 至 ${today}（7 天）`];

  if (tasks.length === 0) {
    lines.push('任务：这周没有安排任务。');
  } else {
    const done = tasks.filter((task) => task.completed).length;
    const rate = Math.round((done / tasks.length) * 100);
    const perDay = days
      .map((date) => {
        const dayTasks = tasks.filter((task) => task.date === date);
        if (dayTasks.length === 0) return null;
        return `${date.slice(5)} ${dayTasks.filter((task) => task.completed).length}/${dayTasks.length}`;
      })
      .filter(Boolean)
      .join('、');
    lines.push(`任务：共 ${tasks.length} 项，完成 ${done} 项（${rate}%）。每日：${perDay}`);
  }

  const totalMinutes = Math.round(sessions.reduce((sum, s) => sum + s.durationMs, 0) / 60_000);
  if (sessions.length === 0) {
    lines.push('专注：这周没有专注记录。');
  } else {
    const byDay = new Map<string, number>();
    for (const session of sessions) {
      const key = toDateKey(session.startedAt);
      byDay.set(key, (byDay.get(key) ?? 0) + session.durationMs);
    }
    const peak = [...byDay.entries()].sort((a, b) => b[1] - a[1])[0];
    lines.push(
      `专注：共 ${totalMinutes} 分钟、${sessions.length} 次，日均 ${Math.round(totalMinutes / 7)} 分钟；最长 ${peak[0].slice(5)} ${Math.round(peak[1] / 60_000)} 分钟。`,
    );
  }

  if (moods.length === 0) {
    lines.push('心情：这周没有记录。');
  } else {
    const avgEnergy = Math.round(moods.reduce((sum, m) => sum + m.energy, 0) / moods.length);
    const counts = new Map<string, number>();
    moods.forEach((m) => counts.set(m.mood, (counts.get(m.mood) ?? 0) + 1));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    lines.push(
      `心情：记录 ${moods.length} 次，平均能量 ${avgEnergy}；最常见心情 ${top[0]}（${top[1]} 次）。`,
    );
  }

  if (habits.length === 0) {
    lines.push('习惯：还没有设置习惯。');
  } else {
    lines.push(
      `习惯打卡：${habits.map((habit) => `${habit.name} ${habit.checks.length}/7 天`).join('、')}。`,
    );
  }

  return lines.join('\n');
}
