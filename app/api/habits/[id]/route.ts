import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { toDateKey } from '@/lib/date';
import { toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { toHabitData } from '@/lib/mappers';
import { habitUpdateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

function checksInclude() {
  return {
    checks: {
      where: { date: { gte: toDateKey(new Date(Date.now() - 89 * 86_400_000)) } },
      orderBy: { date: 'asc' as const },
    },
  };
}

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = habitUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_HABIT',
      `习惯参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const habit = await prisma.habit.update({
      where: { id, userId: auth.user.id },
      data: parsed.data,
      include: checksInclude(),
    });
    return ok(toHabitData(habit));
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return toErrorResponse(error, 'api/habits', 'HABIT_NOT_FOUND');
    }
    logApi('api/habits', 'error', 'update_failed', {
      id,
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'HABIT_UPDATE_FAILED', '更新习惯失败，请稍后重试');
  }
}

export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  try {
    await prisma.habit.delete({ where: { id, userId: auth.user.id } });
    return ok({ id });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return toErrorResponse(error, 'api/habits', 'HABIT_NOT_FOUND');
    }
    logApi('api/habits', 'error', 'delete_failed', {
      id,
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'HABIT_DELETE_FAILED', '删除习惯失败，请稍后重试');
  }
}
