import type { Prisma, PrismaClient } from '@prisma/client';
import { sendMail } from '../mail';
import {
  loginCodeMail,
  registerCodeMail,
  resetPasswordMail,
  verificationMail,
  type MailMessage,
} from '../mail/templates';
import {
  CODE_TTL_MS,
  MAX_CODE_ATTEMPTS,
  codeMatches,
  generateEmailCode,
  hashCode,
  type EmailCodePurpose,
} from './codes';
import type {
  ChangePasswordInput,
  LoginCodeInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from './credentials';
import { AuthError } from './errors';
import { getDummyHash, hashPassword, verifyPassword } from './password';
import {
  createSessionForUser,
  hashSessionToken,
  type AuthUser,
  type SessionTicket,
} from './session';

/**
 * 认证服务：组合根 + 依赖注入。
 *
 * 参考 eIsland 的「createXxx(deps) 工厂 + 组合根装配」写法：
 * 模块只依赖接口，不直接抓全局单例，密码哈希、会话签发与邮件发送都能在单测里替换。
 */

/** 升级前单用户版本的数据归属账号，不可登录；首个注册账号会接管它 */
export const LEGACY_USER_ID = 'legacy-owner';

export interface AuthServiceDeps {
  prisma: PrismaClient;
  hash?: typeof hashPassword;
  verify?: typeof verifyPassword;
  issueSession?: typeof createSessionForUser;
  /** 邮件发送，默认走 SMTP；测试里可替换成内存实现 */
  mail?: (message: MailMessage) => Promise<void>;
}

export interface AuthResult {
  user: AuthUser;
  session: SessionTicket;
}

function toAuthUser(user: {
  id: string;
  username: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}): AuthUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
  };
}

/** 没填昵称时用账号名（比邮箱前缀更好记，也不会泄露邮箱） */
function defaultDisplayName(username: string): string {
  return username.slice(0, 24) || 'DayMind 用户';
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export function createAuthService(deps: AuthServiceDeps) {
  const { prisma } = deps;
  const hash = deps.hash ?? hashPassword;
  const verify = deps.verify ?? verifyPassword;
  const issueSession = deps.issueSession ?? createSessionForUser;
  const mail = deps.mail ?? sendMail;

  /**
   * 生成 6 位验证码并发送；同一邮箱同一用途的旧验证码立即作废。
   * 邮件发送失败时删除刚写入的记录，避免留下一个用户永远收不到的码。
   */
  async function issueCode(
    email: string,
    purpose: EmailCodePurpose,
    displayName: string,
  ): Promise<void> {
    const code = generateEmailCode();
    const now = new Date();

    await prisma.emailToken.updateMany({
      where: { email, purpose, consumedAt: null },
      data: { consumedAt: now },
    });

    const token = await prisma.emailToken.create({
      data: {
        email,
        purpose,
        codeHash: hashCode(code, email, purpose),
        expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      },
    });

    const message =
      purpose === 'register'
        ? registerCodeMail(email, code, displayName)
        : purpose === 'login'
          ? loginCodeMail(email, code, displayName)
          : purpose === 'verify'
            ? verificationMail(email, code, displayName)
            : resetPasswordMail(email, code, displayName);

    try {
      await mail(message);
    } catch (error) {
      await prisma.emailToken.delete({ where: { id: token.id } }).catch(() => undefined);
      throw error;
    }

    // 顺手清理过期记录，避免表无限增长
    await prisma.emailToken
      .deleteMany({ where: { expiresAt: { lt: now } } })
      .catch(() => undefined);
  }

  /** 校验并消费验证码；错误次数超限后必须重新发送 */
  async function consumeCode(
    email: string,
    purpose: EmailCodePurpose,
    code: string,
  ): Promise<void> {
    const token = await prisma.emailToken.findFirst({
      where: { email, purpose, consumedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    if (!token) {
      throw new AuthError('CODE_INVALID', 400, '验证码不正确或已过期，请重新获取');
    }
    if (token.expiresAt.getTime() <= Date.now()) {
      throw new AuthError('CODE_INVALID', 400, '验证码已过期，请重新获取');
    }
    if (token.attempts >= MAX_CODE_ATTEMPTS) {
      throw new AuthError('CODE_TOO_MANY_ATTEMPTS', 429, '尝试次数过多，请重新获取验证码');
    }

    if (!codeMatches(code, token.codeHash, email, purpose)) {
      await prisma.emailToken.update({
        where: { id: token.id },
        data: { attempts: { increment: 1 } },
      });
      throw new AuthError('CODE_INVALID', 400, '验证码不正确或已过期，请重新获取');
    }

    await prisma.emailToken.update({
      where: { id: token.id },
      data: { consumedAt: new Date() },
    });
  }

  /**
   * 把单用户版本留下的数据交给第一个注册的账号：
   * 迁移时所有旧行都挂在 legacy-owner 上，这里整体改归属后删除占位账号。
   */
  async function claimLegacyData(tx: Prisma.TransactionClient, newUserId: string): Promise<void> {
    const legacy = await tx.user.findUnique({
      where: { id: LEGACY_USER_ID },
      select: { id: true },
    });
    if (!legacy) return;

    await tx.task.updateMany({
      where: { userId: LEGACY_USER_ID },
      data: { userId: newUserId },
    });
    await tx.habit.updateMany({
      where: { userId: LEGACY_USER_ID },
      data: { userId: newUserId },
    });
    await tx.chatMessage.updateMany({
      where: { userId: LEGACY_USER_ID },
      data: { userId: newUserId },
    });
    await tx.focusSession.updateMany({
      where: { userId: LEGACY_USER_ID },
      data: { userId: newUserId },
    });
    await tx.moodLog.updateMany({
      where: { userId: LEGACY_USER_ID },
      data: { userId: newUserId },
    });

    // 偏好是 userId 唯一的一对一关系：把旧配置（语调、城市、能量等）搬到新账号，
    // 只保留注册时填的昵称，然后删掉旧行。
    const legacyPreference = await tx.preference.findUnique({
      where: { userId: LEGACY_USER_ID },
    });
    if (legacyPreference) {
      await tx.preference.update({
        where: { userId: newUserId },
        data: {
          tone: legacyPreference.tone,
          detailed: legacyPreference.detailed,
          energy: legacyPreference.energy,
          mood: legacyPreference.mood,
          reminderSound: legacyPreference.reminderSound,
          city: legacyPreference.city,
        },
      });
      await tx.preference.deleteMany({ where: { userId: LEGACY_USER_ID } });
    }

    await tx.user.deleteMany({ where: { id: LEGACY_USER_ID } });
  }

  return {
    /** 注册第一步：给还没注册的邮箱发验证码 */
    async requestRegistrationCode(email: string, username?: string): Promise<void> {
      const [byEmail, byUsername] = await Promise.all([
        prisma.user.findUnique({ where: { email }, select: { id: true } }),
        username
          ? prisma.user.findUnique({ where: { username }, select: { id: true } })
          : Promise.resolve(null),
      ]);
      if (byEmail) throw new AuthError('EMAIL_TAKEN', 409, '这个邮箱已经注册过了');
      if (byUsername) throw new AuthError('USERNAME_TAKEN', 409, '这个账号已经被占用了');

      await issueCode(email, 'register', username ?? '新用户');
    },

    /** 注册第二步：账号 + 密码 + 邮箱 + 验证码 */
    async register(input: RegisterInput, userAgent?: string | null): Promise<AuthResult> {
      const [byEmail, byUsername] = await Promise.all([
        prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
        prisma.user.findUnique({ where: { username: input.username }, select: { id: true } }),
      ]);
      if (byEmail) {
        throw new AuthError('EMAIL_TAKEN', 409, '这个邮箱已经注册过了');
      }
      if (byUsername) {
        throw new AuthError('USERNAME_TAKEN', 409, '这个账号已经被占用了');
      }

      // 先验码再落库：码不对时不创建任何数据
      await consumeCode(input.email, 'register', input.code);

      const passwordHash = await hash(input.password);

      let user;
      try {
        user = await prisma.$transaction(async (tx) => {
          const created = await tx.user.create({
            data: {
              username: input.username,
              email: input.email,
              passwordHash,
              // 注册必须过验证码，等同于邮箱已验证
              emailVerified: true,
              displayName: input.displayName ?? defaultDisplayName(input.username),
            },
          });
          await tx.preference.create({
            data: { userId: created.id, displayName: created.displayName },
          });
          await claimLegacyData(tx, created.id);
          return created;
        });
      } catch (error) {
        // 并发注册时唯一索引会先命中；只有确认真的被占用才当成业务错误，
        // 其它 P2002 必须原样抛出，不能被误报成「已存在」
        if (isUniqueViolation(error)) {
          const [emailTaken, usernameTaken] = await Promise.all([
            prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
            prisma.user.findUnique({
              where: { username: input.username },
              select: { id: true },
            }),
          ]);
          if (emailTaken) throw new AuthError('EMAIL_TAKEN', 409, '这个邮箱已经注册过了');
          if (usernameTaken) throw new AuthError('USERNAME_TAKEN', 409, '这个账号已经被占用了');
        }
        throw error;
      }

      const session = await issueSession(user.id, userAgent);
      return { user: toAuthUser(user), session };
    },

    /** 密码登录：identifier 可以是账号，也可以是邮箱 */
    async login(input: LoginInput, userAgent?: string | null): Promise<AuthResult> {
      const identifier = input.identifier;
      const byEmail = identifier.includes('@');

      const user = byEmail
        ? await prisma.user.findUnique({ where: { email: identifier } })
        : await prisma.user.findUnique({ where: { username: identifier } });

      if (!user) {
        // 账号不存在也跑一次同等开销的哈希，避免用响应时间探测账号是否存在
        await verify(input.password, await getDummyHash());
        throw new AuthError('INVALID_CREDENTIALS', 401, '账号或密码不正确');
      }
      if (user.passwordHash.startsWith('!')) {
        throw new AuthError('ACCOUNT_DISABLED', 403, '该账号不可登录');
      }

      const matched = await verify(input.password, user.passwordHash);
      if (!matched) {
        throw new AuthError('INVALID_CREDENTIALS', 401, '账号或密码不正确');
      }

      const session = await issueSession(user.id, userAgent);
      return { user: toAuthUser(user), session };
    },

    /** 验证码登录第一步：给已注册邮箱发登录码 */
    async requestLoginCode(email: string): Promise<void> {
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) {
        throw new AuthError('ACCOUNT_NOT_FOUND', 404, '该邮箱还没有注册，请先创建账号');
      }
      if (user.passwordHash.startsWith('!')) {
        throw new AuthError('ACCOUNT_DISABLED', 403, '该账号不可登录');
      }
      await issueCode(user.email, 'login', user.displayName);
    },

    /** 验证码登录第二步：邮箱 + 码直接换会话 */
    async loginWithCode(input: LoginCodeInput, userAgent?: string | null): Promise<AuthResult> {
      const user = await prisma.user.findUnique({ where: { email: input.email } });
      if (!user) {
        throw new AuthError('ACCOUNT_NOT_FOUND', 404, '该邮箱还没有注册，请先创建账号');
      }
      if (user.passwordHash.startsWith('!')) {
        throw new AuthError('ACCOUNT_DISABLED', 403, '该账号不可登录');
      }

      await consumeCode(user.email, 'login', input.code);

      const session = await issueSession(user.id, userAgent);
      return { user: toAuthUser(user), session };
    },

    /** 退出登录：只删当前会话，其它设备不受影响 */
    async logout(token: string | null): Promise<void> {
      if (!token) return;
      await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
    },

    /** 改密码后踢掉其它设备，只保留当前会话 */
    async changePassword(
      userId: string,
      currentToken: string | null,
      input: ChangePasswordInput,
    ): Promise<void> {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new AuthError('UNAUTHORIZED', 401, '登录状态已失效');
      if (user.passwordHash.startsWith('!')) {
        throw new AuthError('ACCOUNT_DISABLED', 403, '该账号不可登录');
      }

      const matched = await verify(input.currentPassword, user.passwordHash);
      if (!matched) throw new AuthError('INVALID_PASSWORD', 400, '当前密码不正确');
      if (input.currentPassword === input.newPassword) {
        throw new AuthError('INVALID_PASSWORD', 400, '新密码不能与当前密码相同');
      }

      const passwordHash = await hash(input.newPassword);
      const keepTokenHash = currentToken ? hashSessionToken(currentToken) : null;

      await prisma.$transaction([
        prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
        prisma.session.deleteMany({
          where: keepTokenHash
            ? { userId, tokenHash: { not: keepTokenHash } }
            : { userId },
        }),
      ]);
    },

    /** 发送邮箱验证码（需要登录，用于老账号补验证） */
    async requestEmailVerification(user: AuthUser): Promise<void> {
      if (user.emailVerified) {
        throw new AuthError('ALREADY_VERIFIED', 409, '邮箱已经验证过了');
      }
      await issueCode(user.email, 'verify', user.displayName);
    },

    /** 确认邮箱验证码 */
    async confirmEmail(userId: string, code: string): Promise<AuthUser> {
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new AuthError('UNAUTHORIZED', 401, '登录状态已失效');

      await consumeCode(user.email, 'verify', code);
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: { emailVerified: true },
      });
      return toAuthUser(updated);
    },

    /**
     * 请求重置密码。
     * 邮箱不存在时静默返回，避免被用来枚举账号。
     */
    async requestPasswordReset(email: string): Promise<void> {
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user || user.passwordHash.startsWith('!')) return;
      await issueCode(user.email, 'reset', user.displayName);
    },

    /** 用验证码重置密码，并让所有设备下线 */
    async resetPassword(input: ResetPasswordInput): Promise<void> {
      const user = await prisma.user.findUnique({ where: { email: input.email } });
      if (!user || user.passwordHash.startsWith('!')) {
        throw new AuthError('CODE_INVALID', 400, '验证码不正确或已过期，请重新获取');
      }

      await consumeCode(user.email, 'reset', input.code);

      const passwordHash = await hash(input.newPassword);
      await prisma.$transaction([
        prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
        prisma.session.deleteMany({ where: { userId: user.id } }),
      ]);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
