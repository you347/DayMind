import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { fail, ok, readJsonBody } from '@/lib/http';
import { habitToggleSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/** 切换某天的打卡：已打卡则取消，未打卡则记上 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const { id } = await context.params;
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = habitToggleSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, 'INVALID_HABIT_CHECK', `打卡参数不合法：${issue?.message ?? ''}`.trim());
  }

  const { date } = parsed.data;
  try {
    const existing = await prisma.habitCheck.findUnique({
      where: { habitId_date: { habitId: id, date } },
    });
    if (existing) {
      await prisma.habitCheck.delete({ where: { id: existing.id } });
      return ok({ checked: false });
    }
    await prisma.habitCheck.create({ data: { habitId: id, date } });
    return ok({ checked: true });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return fail(404, 'HABIT_NOT_FOUND', '习惯不存在或已被删除');
    }
    return fail(500, 'HABIT_TOGGLE_FAILED', '打卡失败，请稍后重试');
  }
}
