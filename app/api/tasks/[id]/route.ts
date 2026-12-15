import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { requireUser } from '@/lib/auth';
import { TASK_WITH_SUBTASKS_INCLUDE, prisma } from '@/lib/db';
import { toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { taskUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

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
    if (data.reminderAt !== undefined) {
      data.reminderAt = data.reminderAt ?? null;
      // 提醒时间变了（或清空）后重置服务端推送标记，下一轮到点才能重新推送
      const current = await prisma.task.findFirst({
        where: { id, userId: auth.user.id },
        select: { reminderAt: true },
      });
      if (current && current.reminderAt !== data.reminderAt) {
        data.reminderNotifiedFor = null;
      }
    }

    // where 里带 userId：别人的任务会命中 P2025，对外统一 404，不泄露存在性
    const task = await prisma.task.update({
      where: { id, userId: auth.user.id },
      data,
      include: TASK_WITH_SUBTASKS_INCLUDE,
    });
    return ok(toTaskData(task));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return toErrorResponse(error, 'api/tasks', 'TASK_NOT_FOUND');
    }
    logApi('api/tasks', 'error', 'update_failed', {
      id,
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'TASK_UPDATE_FAILED', '更新任务失败，请稍后重试');
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  try {
    await prisma.task.delete({ where: { id, userId: auth.user.id } });
    return ok({ id });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return toErrorResponse(error, 'api/tasks', 'TASK_NOT_FOUND');
    }
    logApi('api/tasks', 'error', 'delete_failed', {
      id,
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'TASK_DELETE_FAILED', '删除任务失败，请稍后重试');
  }
}
