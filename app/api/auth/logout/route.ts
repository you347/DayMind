import type { NextResponse } from 'next/server';
import { authService, clearSessionCookie, readSessionToken } from '@/lib/auth';
import { guardWrite, ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 退出登录：删除当前会话并清 cookie，重复调用也安全 */
export async function POST(request: Request): Promise<NextResponse> {
  const blocked = guardWrite(request);
  if (blocked) return blocked;

  const token = await readSessionToken();
  await authService.logout(token).catch(() => undefined);

  const response = ok({ loggedOut: true });
  clearSessionCookie(response);
  return response;
}
