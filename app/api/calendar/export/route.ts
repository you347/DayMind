import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, logApi } from '@/lib/http';
import { exportIcs, type IcsTask } from '@/lib/ics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 单次导出的任务上限，避免超大日历拖慢客户端 */
const MAX_TASKS = 2000;

/** 导出为 .ics 附件：只含当前用户的任务，按日期与时间排序 */
export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    const tasks = await prisma.task.findMany({
      where: { userId: auth.user.id },
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
      take: MAX_TASKS,
    });

    const icsTasks: IcsTask[] = tasks.map((task) => ({
      id: task.id,
      title: task.title,
      date: task.date,
      time: task.time,
      desc: task.desc || undefined,
      estimatedMinutes: task.estimatedMinutes ?? undefined,
      completed: task.completed,
    }));

    const body = exportIcs(icsTasks, 'DayMind');

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="daymind.ics"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    logApi('api/calendar/export', 'error', 'export_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'EXPORT_FAILED', '导出日历失败，请稍后重试');
  }
}
