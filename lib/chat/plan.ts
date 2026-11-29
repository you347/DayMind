import type { TaskData } from '../../app/types';
import { prisma } from '../db';

/** 用新计划替换目标日期的任务，并保留数据库中生成的 id */
export async function persistPlan(
  userId: string,
  plan: TaskData[],
  planDate: string,
): Promise<TaskData[]> {
  const operations = [
    // 只替换当前用户当天的普通任务，重复任务的单次条目保留，避免重新规划时被清空
    prisma.task.deleteMany({ where: { userId, date: planDate, repeatRule: 'none' } }),
    ...plan.map((task) =>
      prisma.task.create({
        data: {
          id: task.id,
          userId,
          date: planDate,
          time: task.time,
          title: task.title,
          desc: task.desc,
          color: task.color,
          icon: task.icon,
          duration: task.duration ?? null,
          location: task.location ?? null,
          completed: false,
          priority: task.priority ?? 'medium',
          estimatedMinutes: task.estimatedMinutes ?? null,
          reminderAt: task.reminderAt ?? null,
          source: 'ai',
        },
      }),
    ),
  ];

  await prisma.$transaction(operations);
  return plan;
}
