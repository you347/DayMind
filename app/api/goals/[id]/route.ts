import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, guardWrite, ok, readJsonBody } from '@/lib/http';
import { toGoalData } from '@/lib/mappers';
import { goalUpdateSchema } from '@/lib/schemas';
import { toErrorResponse } from '@/lib/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

const GOAL_NOT_FOUND_MESSAGE = '目标不存在或已被删除';

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = goalUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `目标参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    // updateMany 命中 0 条说明目标不存在或不属于当前账号，统一 404，不泄露存在性
    const { count } = await prisma.goal.updateMany({
      where: { id, userId: auth.user.id },
      data: parsed.data,
    });
    if (count === 0) {
      return fail(404, 'GOAL_NOT_FOUND', GOAL_NOT_FOUND_MESSAGE);
    }

    const goal = await prisma.goal.findFirst({ where: { id, userId: auth.user.id } });
    if (!goal) {
      return fail(404, 'GOAL_NOT_FOUND', GOAL_NOT_FOUND_MESSAGE);
    }

    // 单条更新不回统计，保持 undefined，由列表接口补全
    return ok({ goal: toGoalData(goal) });
  } catch (error) {
    return toErrorResponse(error, 'api/goals', 'DATABASE_ERROR');
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  try {
    // 关系上 Task.goalId 是 onDelete: SetNull，删目标时任务自动脱钩，无需手动清理
    const { count } = await prisma.goal.deleteMany({ where: { id, userId: auth.user.id } });
    if (count === 0) {
      return fail(404, 'GOAL_NOT_FOUND', GOAL_NOT_FOUND_MESSAGE);
    }
    return ok({ deleted: true });
  } catch (error) {
    return toErrorResponse(error, 'api/goals', 'DATABASE_ERROR');
  }
}
