import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { detectConflicts } from '@/lib/conflicts';
import { prisma } from '@/lib/db';
import { fail, logApi, ok, withRequestId } from '@/lib/http';
import { createRequestLogger } from '@/lib/observability';
import { dateKeySchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/tasks/conflicts', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  // 只读接口：不需要 guardWrite，也不要求 write scope
  const auth = await requireUser();
  if (!auth.user) return respond(auth.response);

  const rawDate = new URL(request.url).searchParams.get('date');
  if (!rawDate) {
    return respond(fail(400, 'INVALID_REQUEST', '缺少 date 参数（YYYY-MM-DD）'), {
      userId: auth.user.id,
    });
  }

  const parsed = dateKeySchema.safeParse(rawDate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return respond(
      fail(400, 'INVALID_REQUEST', `date 参数不合法：${issue?.message ?? '请使用 YYYY-MM-DD'}`),
      { userId: auth.user.id },
    );
  }

  const date = parsed.data;

  try {
    const tasks = await prisma.task.findMany({
      where: { userId: auth.user.id, date },
      select: { id: true, title: true, time: true, estimatedMinutes: true },
    });

    const conflicts = detectConflicts(
      tasks.map((task) => ({
        id: task.id,
        title: task.title,
        time: task.time,
        estimatedMinutes: task.estimatedMinutes ?? undefined,
      })),
    );

    return respond(ok({ conflicts }), {
      userId: auth.user.id,
      date,
      conflicts: conflicts.length,
    });
  } catch {
    // 只记必需字段，不落任务标题
    logApi('api/tasks/conflicts', 'error', 'conflicts_failed', {
      userId: auth.user.id,
      date,
    });
    return respond(fail(500, 'DATABASE_ERROR', '读取任务冲突失败，请稍后重试'), {
      userId: auth.user.id,
      date,
    });
  }
}
