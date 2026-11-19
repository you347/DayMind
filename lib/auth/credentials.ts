import { z } from 'zod';

/**
 * 账号相关的输入契约，集中在 schema 里做归一化：
 * - 邮箱统一去空格 + 小写，避免 A@b.com 与 a@b.com 被当成两个账号
 * - 账号（username）统一小写，登录时不区分大小写
 * - 密码只做长度约束，不强制字符类型（NIST 建议不要限制符号组合）
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export const emailSchema = z
  .string()
  .trim()
  .min(3, '请输入邮箱')
  .max(254, '邮箱过长')
  .refine((value) => EMAIL_PATTERN.test(value), '请输入有效的邮箱地址')
  .transform((value) => value.toLowerCase());

/** 登录账号：3–20 位字母/数字/下划线/短横线，存储与比较都用小写 */
export const usernameSchema = z
  .string()
  .trim()
  .min(3, '账号至少 3 个字符')
  .max(20, '账号最多 20 个字符')
  .refine((value) => USERNAME_PATTERN.test(value), '账号只能包含字母、数字、下划线和短横线')
  .transform((value) => value.toLowerCase());

export const passwordSchema = z.string().min(8, '密码至少 8 位').max(128, '密码最多 128 位');

export const displayNameSchema = z.string().trim().min(1, '请输入昵称').max(24, '昵称最多 24 个字符');

/** 6 位数字验证码：注册、邮箱验证、验证码登录、找回密码共用 */
export const emailCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, '验证码为 6 位数字');

export const registerSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  code: emailCodeSchema,
  displayName: displayNameSchema.optional(),
});

/**
 * 登录：identifier 可以是账号或邮箱。
 * 保留 `email` 字段作为别名，避免破坏已经存在的脚本与旧客户端。
 */
export const loginSchema = z
  .object({
    identifier: z.string().trim().max(254).optional(),
    email: z.string().trim().max(254).optional(),
    password: z.string().min(1, '请输入密码').max(128),
  })
  .transform((value) => ({
    identifier: (value.identifier || value.email || '').trim().toLowerCase(),
    password: value.password,
  }))
  .refine((value) => value.identifier.length >= 3, {
    message: '请输入账号或邮箱',
    path: ['identifier'],
  });

/** 只带邮箱的请求：验证码登录发码、找回密码 */
export const emailOnlySchema = z.object({ email: emailSchema });

/** 注册发码：顺带校验账号是否已被占用，避免收完验证码才发现 */
export const registerCodeSchema = z.object({
  email: emailSchema,
  username: usernameSchema.optional(),
});

/** 验证码登录 */
export const loginCodeSchema = z.object({
  email: emailSchema,
  code: emailCodeSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '请输入当前密码').max(128),
  newPassword: passwordSchema,
});

export const verifyEmailSchema = z.object({
  code: emailCodeSchema,
});

export const forgotPasswordSchema = emailOnlySchema;

export const resetPasswordSchema = z.object({
  email: emailSchema,
  code: emailCodeSchema,
  newPassword: passwordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type LoginCodeInput = z.infer<typeof loginCodeSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
