import { NextResponse } from 'next/server';
import { prisma, TASK_WITH_SUBTASKS_INCLUDE } from '@/lib/db';
import { fail, logApi, ok, readJsonBody } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { subtaskUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** 子任务更新/删除都返回其父任务的完整数据，客户端直接整条替换 */
async function parentTaskOf(subtaskId: string) {
  const subtask = await prisma.subtask.findUnique({ where: { id: subtaskId } });
  if (!subtask) return null;
  return prisma.task.findUnique({
    where: { id: subtask.taskId },
    include: TASK_WITH_SUBTASKS_INCLUDE,
  });
}

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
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
    await prisma.subtask.update({ where: { id }, data: parsed.data });
    const task = await parentTaskOf(id);
    if (!task) return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');
    return ok(toTaskData(task));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');
    }
    logApi('api/subtasks', 'error', 'update_failed', {
      id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'SUBTASK_UPDATE_FAILED', '更新子任务失败，请稍后重试');
  }
}

export async function DELETE(_request: Request, context: RouteContext): Promise<NextResponse> {
  const { id } = await context.params;
  try {
    const task = await parentTaskOf(id);
    if (!task) return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');
    await prisma.subtask.delete({ where: { id } });
    const refreshed = await prisma.task.findUnique({
      where: { id: task.id },
      include: TASK_WITH_SUBTASKS_INCLUDE,
    });
    return ok(toTaskData(refreshed ?? task));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return fail(404, 'SUBTASK_NOT_FOUND', '子任务不存在或已被删除');
    }
    logApi('api/subtasks', 'error', 'delete_failed', {
      id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'SUBTASK_DELETE_FAILED', '删除子任务失败，请稍后重试');
  }
}
