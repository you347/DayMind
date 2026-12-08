import { toDateKey, weekdayLabel } from '../date';
import { prisma } from '../db';

/** 注入上下文时给每条任务分配的一次性短 ID 引用 */
export interface ContextTaskRef {
  id: string;
  date: string;
  time: string;
  title: string;
  completed: boolean;
}

export interface UserContext {
  /** 注入 system prompt 的紧凑数据块 */
  block: string;
  /** 短 ID -> 任务引用，ops 执行时用于归属校验 */
  taskRefs: Map<string, ContextTaskRef>;
}

/** 按本地日期平移，供上下文日期计算与重复任务起始日使用 */
export function shiftDateKey(dateKey: string, offsetDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + offsetDays);
  return toDateKey(date);
}

function contextDateLabel(dateKey: string, today: string): string {
  if (dateKey === today) return '今天';
  if (dateKey === shiftDateKey(today, 1)) return '明天';
  if (dateKey === shiftDateKey(today, 2)) return '后天';
  const [, month, day] = dateKey.split('-').map(Number);
  return `${month}月${day}日 ${weekdayLabel(dateKey)}`;
}

/**
 * 读取近三天（含 planDate）的任务与习惯打卡状态，注入模型上下文。
 * 短 ID 是本次请求内的一次性编号，ops 只能引用它们，服务端再映射回真实任务并校验归属。
 */
export async function loadUserContext(
  userId: string,
  today: string,
  planDate: string,
): Promise<UserContext> {
  const dates = Array.from(
    new Set([today, shiftDateKey(today, 1), shiftDateKey(today, 2), planDate]),
  ).sort();

  const [tasks, habits] = await Promise.all([
    prisma.task.findMany({
      where: { userId, date: { in: dates } },
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
      select: { id: true, date: true, time: true, title: true, completed: true },
    }),
    prisma.habit.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: { name: true, checks: { where: { date: today }, select: { id: true } } },
    }),
  ]);

  const taskRefs = new Map<string, ContextTaskRef>();
  const taskLines: string[] = [];
  let currentDate = '';

  tasks.forEach((task) => {
    const shortId = String(taskRefs.size + 1);
    taskRefs.set(shortId, {
      id: task.id,
      date: task.date,
      time: task.time,
      title: task.title,
      completed: task.completed,
    });
    if (task.date !== currentDate) {
      currentDate = task.date;
      taskLines.push(`— ${contextDateLabel(task.date, today)}（${task.date}）`);
    }
    taskLines.push(`#${shortId} ${task.time} ${task.title}${task.completed ? '（已完成）' : ''}`);
  });

  const habitLine =
    habits.length === 0
      ? '还没有设置任何习惯。'
      : habits
          .map((habit) => `${habit.name}${habit.checks.length > 0 ? ' ✓已打卡' : ' ○未打卡'}`)
          .join('、');

  const block = `【当前数据】以下是你已经掌握的真实数据，回答日程类问题时直接引用，不要编造：
任务（短 ID 供后续操作引用）：
${taskLines.length > 0 ? taskLines.join('\n') : '近三天还没有任何任务安排。'}
习惯（今天 ${today} 的打卡状态）：${habitLine}`;

  return { block, taskRefs };
}
