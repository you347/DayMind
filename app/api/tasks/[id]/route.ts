import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { TASK_WITH_SUBTASKS_INCLUDE, prisma } from '@/lib/db';
import { fail, logApi, ok, readJsonBody } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { taskUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = taskUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_TASK',
      `任务参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const data: Prisma.TaskUpdateInput = { ...parsed.data };
    if (data.duration !== undefined) data.duration = data.duration || null;
    if (data.location !== undefined) data.location = data.location || null;
    if (data.estimatedMinutes !== undefined) data.estimatedMinutes = data.estimatedMinutes ?? null;
    if (data.reminderAt !== undefined) data.reminderAt = data.reminderAt ?? null;

    const task = await prisma.task.update({
      where: { id },
      data,
      include: TASK_WITH_SUBTASKS_INCLUDE,
    });
    return ok(toTaskData(task));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return fail(404, 'TASK_NOT_FOUND', '任务不存在或已被删除');
    }
    logApi('api/tasks', 'error', 'update_failed', {
      id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'TASK_UPDATE_FAILED', '更新任务失败，请稍后重试');
  }
}

export async function DELETE(_request: Request, context: RouteContext): Promise<NextResponse> {
  const { id } = await context.params;
  try {
    await prisma.task.delete({ where: { id } });
    return ok({ id });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return fail(404, 'TASK_NOT_FOUND', '任务不存在或已被删除');
    }
    logApi('api/tasks', 'error', 'delete_failed', {
      id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'TASK_DELETE_FAILED', '删除任务失败，请稍后重试');
  }
}
