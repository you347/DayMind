import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma, TASK_WITH_SUBTASKS_INCLUDE } from '@/lib/db';
import { toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { subtaskUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** 子任务必须属于当前用户的任务，否则当作不存在 */
async function ownedSubtask(subtaskId: string, userId: string) {
  return prisma.subtask.findFirst({
    where: { id: subtaskId, task: { userId } },
    select: { id: true, taskId: true },
  });
}

/** 子任务更新/删除都返回其父任务的完整数据，客户端直接整条替换 */
async function parentTaskOf(taskId: string) {
  return prisma.task.findUnique({
    where: { id: taskId },
    include: TASK_WITH_SUBTASKS_INCLUDE,
  });
}

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = subtaskUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_SUBTASK',
      `子任务参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const owned = await ownedSubtask(id, auth.user.id);
    if (!owned) return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');

    await prisma.subtask.update({ where: { id }, data: parsed.data });
    const task = await parentTaskOf(owned.taskId);
    if (!task) return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');
    return ok(toTaskData(task));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return toErrorResponse(error, 'api/subtasks', 'SUBTASK_NOT_FOUND');
    }
    logApi('api/subtasks', 'error', 'update_failed', {
      id,
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'SUBTASK_UPDATE_FAILED', '更新子任务失败，请稍后重试');
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  try {
    const owned = await ownedSubtask(id, auth.user.id);
    if (!owned) return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');

    const task = await parentTaskOf(owned.taskId);
    if (!task) return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');

    await prisma.subtask.delete({ where: { id } });
    const refreshed = await prisma.task.findUnique({
      where: { id: owned.taskId },
      include: TASK_WITH_SUBTASKS_INCLUDE,
    });
    return ok(toTaskData(refreshed ?? task));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return toErrorResponse(error, 'api/subtasks', 'SUBTASK_NOT_FOUND');
    }
    logApi('api/subtasks', 'error', 'delete_failed', {
      id,
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'SUBTASK_DELETE_FAILED', '删除子任务失败，请稍后重试');
  }
}
