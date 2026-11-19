import type { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { fail } from '../http';
import { getSessionUser, type AuthUser } from './session';
import { isApiKeyToken, resolveApiKeyUser } from './api-keys';

/**
 * API 路由的登录守卫。
 *
 * 用法：
 *   const auth = await requireUser();
 *   if (!auth.user) return auth.response;
 *
 * 两种凭证：
 * - 浏览器：HttpOnly cookie 会话（默认）；
 * - 外部智能体：Authorization: Bearer dmak_xxx。
 * 带 Bearer 但无效时直接 401，不静默回退到 cookie，避免排查困难。
 */
export type AuthContext =
  | { user: AuthUser; response: null }
  | { user: null; response: NextResponse };

const UNAUTHORIZED_MESSAGE = '请先登录后再操作';

/** 返回 undefined 表示没带 Bearer（走会话）；null 表示带了但无效 */
async function resolveBearerUser(): Promise<AuthUser | null | undefined> {
  let authorization: string | null = null;
  try {
    // headers() 只在请求上下文可用；非请求上下文直接回退到 cookie 会话
    authorization = (await headers()).get('authorization');
  } catch {
    return undefined;
  }
  if (!authorization) return undefined;

  if (!authorization.toLowerCase().startsWith('bearer ')) return null;
  const token = authorization.slice(7).trim();
  if (!isApiKeyToken(token)) return null;

  try {
    return await resolveApiKeyUser(token);
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<AuthContext> {
  const bearer = await resolveBearerUser();
  if (bearer === null) {
    return { user: null, response: fail(401, 'UNAUTHORIZED', 'API Key 无效或已吊销') };
  }
  if (bearer) {
    return { user: bearer, response: null };
  }

  const user = await getSessionUser();
  if (!user) {
    return { user: null, response: fail(401, 'UNAUTHORIZED', UNAUTHORIZED_MESSAGE) };
  }
  return { user, response: null };
}
