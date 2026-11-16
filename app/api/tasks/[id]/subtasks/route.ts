import { NextResponse } from 'next/server';
import { prisma, TASK_WITH_SUBTASKS_INCLUDE } from '@/lib/db';
import { fail, logApi, ok, readJsonBody } from '@/lib/http';
import { toTaskData } from '@/lib/mappers';
import { subtaskCreateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** 给任务新增子任务，返回携带子任务列表的完整任务 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = subtaskCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_SUBTASK',
      `子任务参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const count = await prisma.subtask.count({ where: { taskId: id } });
    const task = await prisma.task.update({
      where: { id },
      data: { subtasks: { create: { title: parsed.data.title, position: count } } },
      include: TASK_WITH_SUBTASKS_INCLUDE,
    });
    return ok(toTaskData(task));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return fail(404, 'TASK_NOT_FOUND', '任务不存在或已被删除');
    }
    logApi('api/subtasks', 'error', 'create_failed', {
      id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'SUBTASK_CREATE_FAILED', '创建子任务失败，请稍后重试');
  }
}
