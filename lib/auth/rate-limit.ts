import { createRateLimiter } from '@/lib/rate-limit';

/**
 * 账号接口的限流：
 * - 登录按 IP 与邮箱各算一份，防撞库也防单账号被爆破；
 * - 注册按 IP 限制，避免被脚本批量刷号；
 * - 改密码按用户限制，避免当前会话被用来反复试旧密码。
 *
 * 存储由 lib/rate-limit.ts 统一决定：优先 Redis，未配置/不可用时回退进程内。
 */

export const loginIpLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  max: 20,
  maxEntries: 5_000,
});

export const loginEmailLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  max: 10,
  maxEntries: 5_000,
});

export const registerLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 5,
  maxEntries: 2_000,
});

export const passwordLimiter = createRateLimiter({
  windowMs: 5 * 60_000,
  max: 5,
  maxEntries: 2_000,
});

/** 发送邮箱验证码：每个账号 10 分钟 3 封，避免被当成发信机 */
export const verifyEmailLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 3,
  maxEntries: 5_000,
});

/** 找回密码：按邮箱 3 封 / 10 分钟，按 IP 10 封 / 小时 */
export const forgotEmailLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 3,
  maxEntries: 5_000,
});

export const forgotIpLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 10,
  maxEntries: 2_000,
});

/** 重置密码：按邮箱限制验证码尝试与接口调用 */
export const resetPasswordLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 10,
  maxEntries: 5_000,
});

/** 注册验证码：按邮箱 3 封 / 10 分钟，按 IP 10 封 / 小时（注册前还没有账号可计） */
export const registerCodeEmailLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 3,
  maxEntries: 5_000,
});

export const registerCodeIpLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 10,
  maxEntries: 5_000,
});

/** 验证码登录：按邮箱 3 封 / 10 分钟，按 IP 10 封 / 小时 */
export const loginCodeEmailLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 3,
  maxEntries: 5_000,
});

export const loginCodeIpLimiter = createRateLimiter({
  windowMs: 60 * 60_000,
  max: 10,
  maxEntries: 5_000,
});
