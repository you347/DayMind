import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { toDateKey } from '@/lib/date';
import { fail, logApi, ok, readJsonBody } from '@/lib/http';
import { toHabitData } from '@/lib/mappers';
import { habitCreateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 首次使用时的示例习惯，避免空白页面；只检查一次，避免每次读取都 COUNT */
let seedPromise: Promise<void> | null = null;

async function ensureSeedHabits(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const count = await prisma.habit.count();
      if (count > 0) return;
      await prisma.habit.createMany({
        data: [
          { name: '喝 8 杯水', icon: 'Droplets', color: 'blue' },
          { name: '阅读 20 分钟', icon: 'BookOpen', color: 'purple' },
          { name: '23:30 前睡觉', icon: 'Moon', color: 'slate' },
        ],
      });
    })().catch((error: unknown) => {
      seedPromise = null;
      throw error;
    });
  }
  return seedPromise;
}

/** 打卡历史只需要能算出连续天数，取最近 90 天即可 */
function checksSince(): string {
  return toDateKey(new Date(Date.now() - 89 * 86_400_000));
}

export async function GET(): Promise<NextResponse> {
  try {
    await ensureSeedHabits();
    const habits = await prisma.habit.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        checks: { where: { date: { gte: checksSince() } }, orderBy: { date: 'asc' } },
      },
    });
    return ok(habits.map(toHabitData));
  } catch (error) {
    logApi('api/habits', 'error', 'list_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'HABIT_LIST_FAILED', '读取习惯失败，请稍后重试');
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = habitCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_HABIT',
      `习惯参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const habit = await prisma.habit.create({
      data: parsed.data,
      include: { checks: { where: { date: { gte: checksSince() } }, orderBy: { date: 'asc' } } },
    });
    return ok(toHabitData(habit));
  } catch (error) {
    logApi('api/habits', 'error', 'create_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'HABIT_CREATE_FAILED', '创建习惯失败，请稍后重试');
  }
}
