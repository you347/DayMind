import type { NextResponse } from 'next/server';
import { prisma } from '../db';
import { toErrorResponse } from '../errors';
import { fail, logApi } from '../http';
import { MailError } from '../mail';
import { AuthError } from './errors';
import { createAuthService } from './service';

/**
 * 认证模块的对外入口（组合根）。
 *
 * 路由层只 import 这里，不直接碰 password/session 的实现，
 * 这样替换哈希算法、会话存储或邮件通道时只需要改一处装配。
 */
export const authService = createAuthService({ prisma });

/** 把 AuthError / MailError 映射成统一 envelope 的错误响应，未知错误一律 500 且不泄露细节 */
export function authErrorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return toErrorResponse(error, 'auth');
  }
  if (error instanceof MailError) {
    // 具体原因（认证失败 / 超时 / 证书）只进服务端日志，不返回给客户端
    logApi('auth', 'error', 'mail_failed', { code: error.code, reason: error.message });
    return fail(
      503,
      error.code,
      error.code === 'MAIL_NOT_CONFIGURED'
        ? '邮件服务尚未配置，请联系管理员填写 SMTP 配置'
        : '邮件发送失败，请稍后重试',
    );
  }
  return toErrorResponse(error, 'auth');
}

export { AuthError } from './errors';
export { requireUser, type AuthContext } from './guard';
export { LEGACY_USER_ID } from './service';
export {
  SESSION_COOKIE,
  attachSessionCookie,
  clearSessionCookie,
  getSessionUser,
  readSessionToken,
  type AuthUser,
} from './session';
export type { AuthService } from './service';
