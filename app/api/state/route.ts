import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { fail, logApi, ok } from '@/lib/http';
import { loadServerState } from '@/lib/server-state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  try {
    const windowParam = new URL(request.url).searchParams.get('window');
    const state = await loadServerState(auth.user, { all: windowParam === 'all' });
    return ok(state);
  } catch (error) {
    logApi('api/state', 'error', 'load_failed', {
      userId: auth.user.id,
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'STATE_LOAD_FAILED', '无法读取本地数据，请稍后重试');
  }
}
