import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { toDateKey } from '@/lib/date';
import { fail, guardWrite, logApi, ok, readJsonBody } from '@/lib/http';
import { toHabitData } from '@/lib/mappers';
import { habitCreateSchema } from '@/lib/schemas';
import { ensureSeededOnce } from '@/lib/seed';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 首次使用时的示例习惯，避免空白页面；按用户各播种一次 */
const seedPromises = new Map<string, Promise<void>>();

function ensureSeedHabits(userId: string): Promise<void> {
  const cached = seedPromises.get(userId);
  if (cached) return cached;

  const pending = ensureSeededOnce(
    `seed:habits:${userId}`,
    async () => (await prisma.habit.count({ where: { userId } })) === 0,
    async () => {
      await prisma.habit.createMany({
        data: [
          { userId, name: '喝 8 杯水', icon: 'Droplets', color: 'blue' },
          { userId, name: '阅读 20 分钟', icon: 'BookOpen', color: 'purple' },
          { userId, name: '23:30 前睡觉', icon: 'Moon', color: 'slate' },
        ],
      });
    },
  ).catch((error: unknown) => {
    seedPromises.delete(userId);
    throw error;
  });

  seedPromises.set(userId, pending);
  return pending;
}

/** 打卡历史只需要能算出连续天数，取最近 90 天即可 */
function checksSince(): string {
  return toDateKey(new Date(Date.now() - 89 * 86_400_000));
}

function checksInclude() {
  return {
    checks: {
      where: { date: { gte: checksSince() } },
      orderBy: { date: 'asc' as const },
    },
  };
}

export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    await ensureSeedHabits(auth.user.id);
    const habits = await prisma.habit.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: 'asc' },
      include: checksInclude(),
    });
    return ok(habits.map(toHabitData));
  } catch (error) {
    logApi('api/habits', 'error', 'list_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'HABIT_LIST_FAILED', '读取习惯失败，请稍后重试');
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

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
      data: { ...parsed.data, userId: auth.user.id },
      include: checksInclude(),
    });
    return ok(toHabitData(habit));
  } catch (error) {
    logApi('api/habits', 'error', 'create_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'HABIT_CREATE_FAILED', '创建习惯失败，请稍后重试');
  }
}
