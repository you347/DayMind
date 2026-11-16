import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 读取最近 N 天（默认 28）的心情/能量历史，供数据洞察生成趋势 */
export async function GET(request: Request) {
  const daysParam = Number(new URL(request.url).searchParams.get('days') ?? 28);
  const days = Math.min(Math.max(Number.isFinite(daysParam) ? daysParam : 28, 1), 90);
  const since = new Date(Date.now() - days * 86_400_000);

  try {
    const logs = await prisma.moodLog.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: 'asc' },
    });
    return NextResponse.json({
      ok: true,
      data: logs.map((log) => ({
        mood: log.mood,
        energy: log.energy,
        createdAt: log.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        scope: 'api/mood',
        level: 'error',
        event: 'query_failed',
        reason: error instanceof Error ? error.message : 'unknown',
      }),
    );
    return NextResponse.json(
      { ok: false, error: { code: 'DATABASE_ERROR', message: '心情记录读取失败' } },
      { status: 500 },
    );
  }
}
