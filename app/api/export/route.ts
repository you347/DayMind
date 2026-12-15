import { NextResponse } from 'next/server';
import { buildBackup } from '@/lib/backup';
import { requireUser } from '@/lib/auth';
import { fail, getClientIp, logApi } from '@/lib/http';
import { createRateLimiter } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 全量导出要扫所有表，限流避免被脚本反复触发 */
const exportLimiter = createRateLimiter({ windowMs: 60_000, max: 10 });

/** 全量数据导出（v2）：只导出当前用户的数据（不走统一 envelope，直接下载） */
export async function GET(request: Request): Promise<NextResponse> {
  // 导出等于把整个账号打包带走，只允许 admin scope（浏览器会话默认就是 admin）
  const auth = await requireUser({ admin: true });
  if (!auth.user) return auth.response;

  const rate = await exportLimiter.check(`export:${auth.user.id}:${getClientIp(request)}`);
  if (!rate.allowed) {
    return fail(429, 'RATE_LIMITED', `导出过于频繁，请 ${rate.retryAfter} 秒后再试`, {
      'Retry-After': String(rate.retryAfter),
    });
  }

  const userId = auth.user.id;

  try {
    const payload = await buildBackup(userId);
    const filename = `daymind-backup-${new Date().toISOString().slice(0, 10)}.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    logApi('api/export', 'error', 'export_failed', {
      userId,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'EXPORT_FAILED', '导出数据失败，请稍后重试');
  }
}
