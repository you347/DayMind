import type { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { fail } from '../http';
import { getSessionUser, type AuthUser } from './session';
import { isApiKeyToken, resolveApiKeyUser, type ApiKeyIdentity, type ApiKeyScope } from './api-keys';

/**
 * API 路由的登录守卫。
 *
 * 用法：
 *   const auth = await requireUser();
 *   if (!auth.user) return auth.response;
 *
 * 两种凭证：
 * - 浏览器：HttpOnly cookie 会话（默认，scope 视为 admin）；
 * - 外部智能体：Authorization: Bearer dmak_xxx，按 Key 自身 scope 限权。
 * 带 Bearer 但无效时直接 401，不静默回退到 cookie，避免排查困难。
 */
export interface AuthGrant {
  user: AuthUser;
  response: null;
  /** cookie 会话 = admin；Bearer Key 取库里的 scope */
  scope: ApiKeyScope;
  /** 是否通过 API Key 认证（Key 不能管理 Key，防提权） */
  viaApiKey: boolean;
}

export type AuthContext =
  | AuthGrant
  | { user: null; response: NextResponse; scope?: never; viaApiKey?: never };

export interface RequireUserOptions {
  /** 写操作传 true：只读 Key 会被 403 拒绝 */
  write?: boolean;
  /** 管理凭证/导出全量数据时传 true：要求 admin scope */
  admin?: boolean;
}

const UNAUTHORIZED_MESSAGE = '请先登录后再操作';

/** 返回 undefined 表示没带 Bearer（走会话）；null 表示带了但无效 */
async function resolveBearerUser(): Promise<ApiKeyIdentity | null | undefined> {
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

export async function requireUser(options: RequireUserOptions = {}): Promise<AuthContext> {
  const bearer = await resolveBearerUser();
  if (bearer === null) {
    return { user: null, response: fail(401, 'UNAUTHORIZED', 'API Key 无效或已吊销') };
  }
  if (bearer) {
    if (options.admin && bearer.scope !== 'admin') {
      return {
        user: null,
        response: fail(403, 'KEY_SCOPE_FORBIDDEN', '这把 API Key 没有 admin 权限，不能导出或管理凭证'),
      };
    }
    if (options.write && bearer.scope === 'read') {
      return {
        user: null,
        response: fail(403, 'KEY_SCOPE_FORBIDDEN', '这把 API Key 是只读的，不能执行写操作'),
      };
    }
    return { user: bearer.user, response: null, scope: bearer.scope, viaApiKey: true };
  }

  const user = await getSessionUser();
  if (!user) {
    return { user: null, response: fail(401, 'UNAUTHORIZED', UNAUTHORIZED_MESSAGE) };
  }
  return { user, response: null, scope: 'admin', viaApiKey: false };
}
