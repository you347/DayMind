import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { testProvider } from '@/lib/ai/providers';
import { toErrorResponse } from '@/lib/errors';
import { guardWrite, logApi, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SCOPE = 'api/ai/providers';

type RouteContext = { params: Promise<{ id: string }> };

/** 测试连接：失败也返回 200 + ok:false，前端据此展示原因并保留配置 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const auth = await requireUser({ write: true });
  if (!auth.user) return auth.response;

  const { id } = await context.params;

  try {
    const result = await testProvider(auth.user.id, id);
    logApi('api/ai/providers', result.ok ? 'info' : 'warn', 'tested', {
      userId: auth.user.id,
      providerId: id,
      ok: result.ok,
      latencyMs: result.latencyMs,
    });
    return ok(result);
  } catch (error) {
    return toErrorResponse(error, SCOPE);
  }
}
