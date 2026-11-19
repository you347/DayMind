/**
 * SMTP 配置：只从环境变量读取，缺 user/pass 视为未配置。
 * QQ 邮箱的 SMTP_PASS 是「授权码」，不是登录密码。
 */

export interface MailConfig {
  host: string;
  port: number;
  /** true = 直接 TLS（465）；false = STARTTLS（587/25） */
  secure: boolean;
  user: string;
  pass: string;
  /** 发件人，QQ 邮箱要求与登录账号一致 */
  from: string;
}

const DEFAULT_HOST = 'smtp.qq.com';
const DEFAULT_PORT = 465;

function readBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const value = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['0', 'false', 'no', 'off'].includes(value)) return false;
  return fallback;
}

export function readMailConfig(): MailConfig | null {
  const user = (process.env.SMTP_USER ?? '').trim();
  const pass = (process.env.SMTP_PASS ?? '').trim();
  if (!user || !pass) return null;

  const host = (process.env.SMTP_HOST ?? '').trim() || DEFAULT_HOST;
  const portRaw = Number(process.env.SMTP_PORT ?? DEFAULT_PORT);
  const port = Number.isInteger(portRaw) && portRaw > 0 && portRaw < 65_536 ? portRaw : DEFAULT_PORT;
  const secure = readBoolean(process.env.SMTP_SECURE, port === 465);
  const from = (process.env.SMTP_FROM ?? '').trim() || user;

  return { host, port, secure, user, pass, from };
}

export function isMailConfigured(): boolean {
  return readMailConfig() !== null;
}
