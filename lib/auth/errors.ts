import { AppError } from '../errors';

/**
 * 账号相关的可预期错误：路由层统一映射成 HTTP 状态码，
 * 避免把「邮箱已注册」这类业务错误混进 500。
 *
 * 继承 AppError 后仍保留 (code, status, message) 构造签名：
 * status 由调用方显式给出（历史行为），message 覆盖注册表默认文案。
 */
export type AuthErrorCode =
  | 'EMAIL_TAKEN'
  | 'USERNAME_TAKEN'
  | 'ACCOUNT_NOT_FOUND'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_DISABLED'
  | 'INVALID_PASSWORD'
  | 'UNAUTHORIZED'
  | 'CODE_INVALID'
  | 'CODE_TOO_MANY_ATTEMPTS'
  | 'ALREADY_VERIFIED';

export class AuthError extends AppError {
  declare readonly code: AuthErrorCode;

  constructor(
    code: AuthErrorCode,
    status: number,
    message: string,
  ) {
    super(code, undefined, message);
    this.name = 'AuthError';
    this.status = status;
  }
}
