import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { habitToggleSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * 打卡接口：传入 checked 时幂等设置目标状态（重复请求结果一致）；
 * 不传 checked 时保留旧的切换语义，兼容已有调用方。
 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = habitToggleSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, 'INVALID_HABIT_CHECK', `打卡参数不合法：${issue?.message ?? ''}`.trim());
  }

  const { date, checked } = parsed.data;
  try {
    const habit = await prisma.habit.findFirst({
      where: { id, userId: auth.user.id },
      select: { id: true },
    });
    if (!habit) {
      return fail(404, 'HABIT_NOT_FOUND', '习惯不存在或已被删除');
    }

    if (checked === undefined) {
      const existing = await prisma.habitCheck.findUnique({
        where: { habitId_date: { habitId: id, date } },
      });
      if (existing) {
        await prisma.habitCheck.delete({ where: { id: existing.id } });
        return ok({ checked: false });
      }
      await prisma.habitCheck.create({ data: { habitId: id, date } });
      return ok({ checked: true });
    }

    if (checked) {
      await prisma.habitCheck.upsert({
        where: { habitId_date: { habitId: id, date } },
        update: {},
        create: { habitId: id, date },
      });
      return ok({ checked: true });
    }

    await prisma.habitCheck.deleteMany({ where: { habitId: id, date } });
    return ok({ checked: false });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return toErrorResponse(error, 'api/habits', 'HABIT_NOT_FOUND');
    }
    logApi('api/habits', 'error', 'toggle_failed', {
      id,
      date,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'HABIT_TOGGLE_FAILED', '打卡失败，请稍后重试');
  }
}
