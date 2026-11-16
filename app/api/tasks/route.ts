import { NextResponse } from 'next/server';
import { TASK_WITH_SUBTASKS_INCLUDE, prisma } from '@/lib/db';
import { fail, logApi, ok, readJsonBody } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { daysBetween, expandOccurrenceDates, shiftLocalDateTime } from '@/lib/repeat';
import { taskDraftSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = taskDraftSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_TASK',
      `任务参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  const { repeatRule, ...draft } = parsed.data;
  const reminderAt = draft.reminderAt ?? null;

  try {
    // 重复任务按规则展开成具体日期的独立条目，前端与统计都按日期处理
    const dates = expandOccurrenceDates(draft.date, repeatRule);
    const created = await prisma.$transaction(
      dates.map((date) =>
        prisma.task.create({
          data: {
            ...draft,
            date,
            repeatRule,
            duration: draft.duration || null,
            location: draft.location || null,
            estimatedMinutes: draft.estimatedMinutes ?? null,
            reminderAt: reminderAt
              ? shiftLocalDateTime(reminderAt, daysBetween(draft.date, date))
              : null,
            source: 'user',
          },
          include: TASK_WITH_SUBTASKS_INCLUDE,
        }),
      ),
    );
    return ok(created.map(toTaskData));
  } catch (error) {
    logApi('api/tasks', 'error', 'create_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'TASK_CREATE_FAILED', '创建任务失败，请稍后重试');
  }
}

export async function GET(): Promise<NextResponse> {
  try {
    const tasks = await prisma.task.findMany({
      include: TASK_WITH_SUBTASKS_INCLUDE,
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
    });
    return ok(tasks.map(toTaskData));
  } catch (error) {
    logApi('api/tasks', 'error', 'list_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'TASK_LIST_FAILED', '读取任务失败，请稍后重试');
  }
}
