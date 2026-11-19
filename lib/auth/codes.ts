import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * 邮箱验证码：6 位数字、10 分钟有效、最多尝试 5 次。
 *
 * 数据库只存 HMAC 摘要。用 HMAC 而不是裸 SHA-256，是因为 6 位数字只有 100 万种，
 * 裸哈希被拿到库后可以瞬间反查；带密钥的 HMAC 让拿到数据库的人无法离线还原。
 * 密钥来自 AUTH_SECRET，未配置时按进程随机生成（重启会让未使用的验证码失效）。
 */

const SECRET = process.env.AUTH_SECRET?.trim() || randomBytes(32).toString('hex');

export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_CODE_ATTEMPTS = 5;

/**
 * 验证码用途：
 * - register：注册前验证邮箱归属
 * - login：邮箱验证码登录
 * - verify：已登录账号补验证邮箱
 * - reset：忘记密码
 * 不同用途的摘要互相隔离（purpose 参与 HMAC），拿注册码不能当登录码用。
 */
export type EmailCodePurpose = 'register' | 'login' | 'verify' | 'reset';

export function generateEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashCode(code: string, email: string, purpose: EmailCodePurpose): string {
  return createHmac('sha256', SECRET)
    .update(`${purpose}:${email}:${code}`)
    .digest('hex');
}

export function codeMatches(
  code: string,
  expectedHash: string,
  email: string,
  purpose: EmailCodePurpose,
): boolean {
  const actual = Buffer.from(hashCode(code, email, purpose), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
