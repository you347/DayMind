import { NextResponse } from 'next/server';
import { fail, logApi, ok } from '@/lib/http';
import { loadServerState } from '@/lib/server-state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    const state = await loadServerState();
    return ok(state);
  } catch (error) {
    logApi('api/state', 'error', 'load_failed', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return fail(500, 'STATE_LOAD_FAILED', '无法读取本地数据，请稍后重试');
  }
}
