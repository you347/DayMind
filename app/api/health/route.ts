import { NextResponse } from 'next/server';
import packageJson from '../../../package.json';
import { prisma } from '@/lib/db';
import { getAiEnv } from '@/lib/env';
import { AppError, toErrorResponse } from '@/lib/errors';
import { logApi, ok, withRequestId } from '@/lib/http';
import { isMailConfigured } from '@/lib/mail/config';
import { createRequestLogger } from '@/lib/observability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/health', request);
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

    const response = withRequestId(
      ok({
        status: 'ok',
        db: 'up',
        aiConfigured,
        aiModel,
        mailConfigured: isMailConfigured(),
        latencyMs: Date.now() - startedAt,
        uptimeSec: Math.round(process.uptime()),
        version: packageJson.version,
        timestamp: new Date().toISOString(),
      }),
      logger.requestId,
    );
    logger.finish(200, { db: 'up', aiConfigured, mailConfigured: isMailConfigured() });
    return response;
  } catch (error) {
    logApi('api/health', 'error', 'health_check_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    const response = withRequestId(
      toErrorResponse(new AppError('DB_UNAVAILABLE'), 'api/health'),
      logger.requestId,
    );
    logger.finish(503, { db: 'down' });
    return response;
  }
}
