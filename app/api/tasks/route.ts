import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { TASK_WITH_SUBTASKS_INCLUDE, prisma } from '@/lib/db';
import { fail, guardWrite, logApi, ok, readJsonBody, withRequestId } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { createRequestLogger } from '@/lib/observability';
import { daysBetween, expandOccurrenceDates, shiftLocalDateTime } from '@/lib/repeat';
import { taskDraftSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/tasks', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const blocked = guardWrite(request);
  if (blocked) return respond(blocked);

  const auth = await requireUser({ write: true });
  if (!auth.user) return respond(auth.response);

  const body = await readJsonBody(request);
  if (!body.valid) return respond(body.response);

  const parsed = taskDraftSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return respond(
      fail(
        400,
        'INVALID_TASK',
        `任务参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
      ),
      { userId: auth.user.id },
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
            userId: auth.user.id,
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
    return respond(ok(created.map(toTaskData)), { userId: auth.user.id });
  } catch (error) {
    logApi('api/tasks', 'error', 'create_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return respond(fail(500, 'TASK_CREATE_FAILED', '创建任务失败，请稍后重试'), {
      userId: auth.user.id,
    });
  }
}

export async function GET(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/tasks', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const auth = await requireUser();
  if (!auth.user) return respond(auth.response);

  try {
    const tasks = await prisma.task.findMany({
      where: { userId: auth.user.id },
      include: TASK_WITH_SUBTASKS_INCLUDE,
      orderBy: [{ date: 'asc' }, { time: 'asc' }],
    });
    return respond(ok(tasks.map(toTaskData)), { userId: auth.user.id });
  } catch (error) {
    logApi('api/tasks', 'error', 'list_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return respond(fail(500, 'TASK_LIST_FAILED', '读取任务失败，请稍后重试'), {
      userId: auth.user.id,
    });
  }
}
