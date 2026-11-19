import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { fail, logApi, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 读取最近 N 天（默认 28）的心情/能量历史，供数据洞察生成趋势 */
export async function GET(request: Request) {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const daysParam = Number(new URL(request.url).searchParams.get('days') ?? 28);
  const days = Math.min(Math.max(Number.isFinite(daysParam) ? daysParam : 28, 1), 90);
  const since = new Date(Date.now() - days * 86_400_000);

  try {
    const logs = await prisma.moodLog.findMany({
      where: { userId: auth.user.id, createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    });
    return ok(
      logs.map((log) => ({
        mood: log.mood,
        energy: log.energy,
        createdAt: log.createdAt.toISOString(),
      })),
    );
  } catch (error) {
    logApi('api/mood', 'error', 'query_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'DATABASE_ERROR', '心情记录读取失败');
  }
}
