import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { toErrorResponse } from '@/lib/errors';
import { fail, guardWrite, ok, readJsonBody } from '@/lib/http';
import { toGoalData } from '@/lib/mappers';
import { goalCreateSchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 列表排序：进行中的目标排前面，其余按未完成 → 已归档 */
const STATUS_RANK: Record<string, number> = { active: 0, done: 1, archived: 2 };

/** 单个账号最多 20 个目标，避免并列卡片无限膨胀 */
const GOAL_LIMIT = 20;

export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    const goals = await prisma.goal.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: 'desc' },
    });

    // 一次 groupBy 同时拿到每个目标的「任务总数」与「已完成数」，避免逐条 count
    const grouped = await prisma.task.groupBy({
      by: ['goalId', 'completed'],
      where: { userId: auth.user.id, goalId: { not: null } },
      _count: { _all: true },
    });

    const stats = new Map<string, { taskCount: number; completedCount: number }>();
    for (const row of grouped) {
      if (!row.goalId) continue;
      const entry = stats.get(row.goalId) ?? { taskCount: 0, completedCount: 0 };
      entry.taskCount += row._count._all;
      if (row.completed) entry.completedCount += row._count._all;
      stats.set(row.goalId, entry);
    }

    // sort 稳定：同状态内保持 createdAt desc
    const ordered = [...goals].sort(
      (a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9),
    );

    return ok({
      goals: ordered.map((goal) =>
        toGoalData({ ...goal, ...(stats.get(goal.id) ?? { taskCount: 0, completedCount: 0 }) }),
      ),
    });
  } catch (error) {
    return toErrorResponse(error, 'api/goals', 'DATABASE_ERROR');
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const body = await readJsonBody(request);
  if (!body.valid) return body.response;

  const parsed = goalCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(
      400,
      'INVALID_REQUEST',
      `目标参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
    );
  }

  try {
    const count = await prisma.goal.count({ where: { userId: auth.user.id } });
    if (count >= GOAL_LIMIT) {
      return fail(
        409,
        'INVALID_REQUEST',
        `目标数量已达上限（${GOAL_LIMIT} 个），请先完成或删除不用的目标`,
      );
    }

    const goal = await prisma.goal.create({
      data: { ...parsed.data, userId: auth.user.id },
    });
    return ok({ goal: toGoalData({ ...goal, taskCount: 0, completedCount: 0 }) });
  } catch (error) {
    return toErrorResponse(error, 'api/goals', 'DATABASE_ERROR');
  }
}
