export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** 验证码邮件的有效期，与 lib/auth/codes.ts 的 TTL 保持一致 */
export const CODE_TTL_MINUTES = 10;

/** 昵称是用户输入，拼进 HTML 前必须转义，避免邮件里被注入标签 */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
  <body style="margin:0;padding:24px;background:#F4F7FB;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;color:#1E293B;">
    <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:24px;padding:32px;border:1px solid #E2E8F0;">
      <p style="margin:0 0 4px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#94A3B8;">DayMind</p>
      <h1 style="margin:0 0 20px;font-size:20px;color:#1E3A8A;">${escapeHtml(title)}</h1>
      ${body}
      <p style="margin:24px 0 0;font-size:12px;color:#94A3B8;line-height:1.6;">
        如果这不是你本人的操作，请忽略这封邮件，你的账号不会有任何变化。
      </p>
    </div>
  </body>
</html>`;
}

function codeBlock(code: string): string {
  return `<div style="margin:20px 0;padding:16px;background:#EFF6FF;border-radius:16px;text-align:center;">
      <span style="font-size:30px;font-weight:800;letter-spacing:8px;color:#1D4ED8;">${code}</span>
    </div>`;
}

export function verificationMail(to: string, code: string, displayName: string): MailMessage {
  const title = '验证你的邮箱';
  const body = `<p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
      ${escapeHtml(displayName)}，你好：这是你的邮箱验证码，${CODE_TTL_MINUTES} 分钟内有效。
    </p>
    ${codeBlock(code)}
    <p style="margin:0;font-size:13px;color:#64748B;">验证后，忘记密码时可以用这个邮箱重置。</p>`;

  return {
    to,
    subject: `DayMind 邮箱验证码：${code}`,
    text: `${displayName}，你好：\n\n你的 DayMind 邮箱验证码是 ${code}，${CODE_TTL_MINUTES} 分钟内有效。\n如果不是你本人的操作，请忽略这封邮件。`,
    html: layout(title, body),
  };
}

export function resetPasswordMail(to: string, code: string, displayName: string): MailMessage {
  const title = '重置登录密码';
  const body = `<p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
      ${escapeHtml(displayName)}，你好：有人请求重置 DayMind 的登录密码。验证码 ${CODE_TTL_MINUTES} 分钟内有效。
    </p>
    ${codeBlock(code)}
    <p style="margin:0;font-size:13px;color:#64748B;">重置成功后，所有设备上的登录都会失效，需要用新密码重新登录。</p>`;

  return {
    to,
    subject: `DayMind 密码重置验证码：${code}`,
    text: `${displayName}，你好：\n\n你的 DayMind 密码重置验证码是 ${code}，${CODE_TTL_MINUTES} 分钟内有效。\n如果不是你本人的操作，请忽略这封邮件。`,
    html: layout(title, body),
  };
}

/** 注册验证码：账号还不存在时发送，用来证明邮箱归属 */
export function registerCodeMail(to: string, code: string, username: string): MailMessage {
  const title = '创建 DayMind 账号';
  const body = `<p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
      ${escapeHtml(username)}，你好：这是你的注册验证码，${CODE_TTL_MINUTES} 分钟内有效，填到注册页即可完成创建。
    </p>
    ${codeBlock(code)}
    <p style="margin:0;font-size:13px;color:#64748B;">如果这不是你本人的操作，忽略即可，不会创建任何账号。</p>`;

  return {
    to,
    subject: `DayMind 注册验证码：${code}`,
    text: `${username}，你好：\n\n你的 DayMind 注册验证码是 ${code}，${CODE_TTL_MINUTES} 分钟内有效。\n如果不是你本人的操作，请忽略这封邮件。`,
    html: layout(title, body),
  };
}

/** 验证码登录：已经注册过的邮箱，用一次性验证码代替密码 */
export function loginCodeMail(to: string, code: string, displayName: string): MailMessage {
  const title = '登录 DayMind';
  const body = `<p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
      ${escapeHtml(displayName)}，你好：有人正在用验证码登录你的 DayMind 账号，验证码 ${CODE_TTL_MINUTES} 分钟内有效。
    </p>
    ${codeBlock(code)}
    <p style="margin:0;font-size:13px;color:#64748B;">登录后可在设置页修改密码；如果你没有发起登录，请立即修改密码。</p>`;

  return {
    to,
    subject: `DayMind 登录验证码：${code}`,
    text: `${displayName}，你好：\n\n你的 DayMind 登录验证码是 ${code}，${CODE_TTL_MINUTES} 分钟内有效。\n如果不是你本人的操作，请忽略这封邮件并修改密码。`,
    html: layout(title, body),
  };
}
