import type { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { fail, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 当前登录用户；未登录返回 401，前端据此跳转登录页 */
export async function GET(): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) return fail(401, 'UNAUTHORIZED', '未登录');
  return ok({ user });
}
