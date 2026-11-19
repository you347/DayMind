import nodemailer, { type Transporter } from 'nodemailer';
import { AppError } from '../errors';
import { readMailConfig, type MailConfig } from './config';
import type { MailMessage } from './templates';

/**
 * 邮件发送：nodemailer + 懒创建的连接池。
 * 发送失败统一抛 MailError，路由层据此返回 503，不影响本地主流程。
 */

export type MailErrorCode = 'MAIL_NOT_CONFIGURED' | 'MAIL_SEND_FAILED';

/** status 取自 ERROR_CODES（两者都是 503），保留 (code, message) 构造签名 */
export class MailError extends AppError {
  declare readonly code: MailErrorCode;

  constructor(code: MailErrorCode, message: string) {
    super(code, undefined, message);
    this.name = 'MailError';
  }
}

let cached: { key: string; transport: Transporter } | null = null;

function getTransport(config: MailConfig): Transporter {
  // 配置没变就复用连接；参数变更（测试里换 SMTP）时重新创建
  const key = `${config.host}:${config.port}:${config.secure}:${config.user}`;
  if (cached?.key === key) return cached.transport;

  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    // 外部服务不可用时快速失败，别把接口拖到 30 秒
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  cached = { key, transport };
  return transport;
}

export async function sendMail(message: MailMessage): Promise<void> {
  const config = readMailConfig();
  if (!config) {
    throw new MailError('MAIL_NOT_CONFIGURED', '邮件服务尚未配置');
  }

  try {
    await getTransport(config).sendMail({
      from: config.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } catch (error) {
    throw new MailError(
      'MAIL_SEND_FAILED',
      error instanceof Error ? `邮件发送失败：${error.message}` : '邮件发送失败',
    );
  }
}

/** 测试用：清掉缓存的连接 */
export function resetMailTransport(): void {
  cached = null;
}
