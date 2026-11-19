import { readFile } from 'node:fs/promises';
import { INBOX_PATH, MESSAGE_END } from './config';

function splitHeaders(raw: string): { headers: string; body: string } {
  const crlf = raw.indexOf('\r\n\r\n');
  if (crlf >= 0) return { headers: raw.slice(0, crlf), body: raw.slice(crlf + 4) };
  const lf = raw.indexOf('\n\n');
  if (lf >= 0) return { headers: raw.slice(0, lf), body: raw.slice(lf + 2) };
  return { headers: '', body: raw };
}

/**
 * 把 quoted-printable 解回可读文本。
 * 邮件正文里的中文会被编码成 =E4=BD=A0 这类字节序列，
 * 必须按字节拼回再整体按 UTF-8 解码，否则无法用中文正则定位验证码。
 */
function decodeQuotedPrintable(raw: string): string {
  const withoutSoftBreaks = raw.replace(/=\r?\n/g, '');
  const bytes: number[] = [];

  for (let i = 0; i < withoutSoftBreaks.length; i += 1) {
    const char = withoutSoftBreaks[i];
    if (char === '=' && /^[0-9A-Fa-f]{2}$/.test(withoutSoftBreaks.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(withoutSoftBreaks.slice(i + 1, i + 3), 16));
      i += 2;
      continue;
    }
    const codePoint = withoutSoftBreaks.codePointAt(i) ?? 0;
    const text = String.fromCodePoint(codePoint);
    for (const byte of Buffer.from(text, 'utf8')) bytes.push(byte);
    if (codePoint > 0xffff) i += 1;
  }

  return Buffer.from(bytes).toString('utf8');
}

/** 单个 MIME part：按 Content-Transfer-Encoding 解码正文 */
function decodePart(part: string): string {
  const { headers, body } = splitHeaders(part);
  if (/content-transfer-encoding:\s*base64/i.test(headers)) {
    return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  }
  if (/content-transfer-encoding:\s*quoted-printable/i.test(headers)) {
    return decodeQuotedPrintable(body);
  }
  return body;
}

/** 把 multipart 邮件拆成可读文本；nodemailer 对纯中文正文可能用 base64 */
function readableText(raw: string): string {
  const { headers, body } = splitHeaders(raw);
  const boundary = headers.match(/boundary="?([^"\r\n;]+)"?/i)?.[1];
  if (!boundary) return decodePart(raw);
  return body
    .split(`--${boundary}`)
    .map(decodePart)
    .join('\n');
}

function extractCode(message: string): string | null {
  const text = readableText(message);

  const anchored = text.match(/(?:验证码|code)[^0-9]{0,16}(\d{6})/i);
  if (anchored) return anchored[1];

  const loose = text.match(/(?<!\d)(\d{6})(?!\d)/);
  return loose ? loose[1] : null;
}

async function readInbox(): Promise<string | null> {
  try {
    return await readFile(INBOX_PATH, 'utf8');
  } catch {
    return null;
  }
}

/** 轮询 .e2e-inbox.log，取最近一封发给 email 的邮件里的 6 位验证码 */
export async function waitForVerificationCode(
  email: string,
  timeoutMs = 20_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const raw = await readInbox();
    if (raw) {
      const messages = raw.split(MESSAGE_END).filter((item) => item.includes(email));
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const code = extractCode(messages[i]);
        if (code) return code;
      }
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  throw new Error(`${timeoutMs}ms 内没有在 ${INBOX_PATH} 找到发给 ${email} 的验证码邮件`);
}
