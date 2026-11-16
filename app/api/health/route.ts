import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getAiEnv } from '@/lib/env';
import { fail, logApi, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const startedAt = Date.now();

  try {
    await prisma.task.count();

    let aiConfigured = true;
    let aiModel: string | null = null;
    try {
      const env = getAiEnv();
      aiModel = env.AI_MODEL;
    } catch {
      aiConfigured = false;
    }

    return ok({
      status: 'ok',
      db: 'up',
      aiConfigured,
      aiModel,
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logApi('api/health', 'error', 'health_check_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(503, 'DB_UNAVAILABLE', '数据库连接异常');
  }
}
