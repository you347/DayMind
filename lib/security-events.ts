import { prisma } from './db';
import { logApi } from './http';

export interface LoginEventInput {
  userId?: string | null;
  email: string;
  success: boolean;
  reason?: string | null;
  ip: string;
  userAgent?: string | null;
}

/** 登录事件是旁路审计：写入异常只记日志，绝不影响登录流程本身。 */
export async function recordLoginEvent(input: LoginEventInput): Promise<void> {
  try {
    await prisma.loginEvent.create({
      data: {
        userId: input.userId ?? null,
        email: input.email,
        success: input.success,
        reason: input.reason ?? null,
        ip: input.ip,
        userAgent: input.userAgent?.slice(0, 200) ?? null,
      },
    });
  } catch (error) {
    logApi('security-events', 'error', 'record_login_event_failed', {
      email: input.email,
      success: input.success,
      reason: error instanceof Error ? error.message : 'unknown',
    });
  }
}