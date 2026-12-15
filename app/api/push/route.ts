import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { getVapidConfig } from '@/lib/push';
import { ok } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 返回 Web Push 公共配置：客户端据此决定是否订阅，publicKey 用于生成浏览器订阅 */
export async function GET(): Promise<NextResponse> {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const config = getVapidConfig();
  return ok({ configured: Boolean(config), publicKey: config?.publicKey ?? null });
}
