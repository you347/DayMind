import { NextResponse } from 'next/server';
import type { ErrorCode } from './errors';

export const MAX_BODY_BYTES = 32 * 1024;

/** API 响应一律不缓存：单用户数据实时变化，缓存只会带来陈旧读 */
const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export function ok<T>(data: T): NextResponse {
  return NextResponse.json({ ok: true, data }, { headers: NO_STORE });
}

/** 错误码必须来自 lib/errors.ts 的注册表，避免路由里出现裸字符串 */
export function fail(
  status: number,
  code: ErrorCode,
  message: string,
  headers?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers: { ...NO_STORE, ...headers } },
  );
}

/** 把请求级 requestId 回写到响应头，客户端/网关可据此串日志 */
export function withRequestId<T extends Response>(response: T, requestId: string): T {
  response.headers.set('x-request-id', requestId);
  return response;
}

export function logApi(
  scope: string,
  level: 'info' | 'warn' | 'error',
  event: string,
  data: Record<string, unknown> = {},
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    scope,
    level,
    event,
    ...data,
  });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

/**
 * 写请求来源守卫：挡掉跨站表单提交与 DNS rebinding。
 *
 * - `Sec-Fetch-Site: cross-site` 由浏览器自动带上，脚本无法伪造；
 * - `Origin` 与 `Host` 不一致说明请求来自别的站点（rebinding 时 Host 是目标域名、Origin 是攻击者域名）。
 *
 * 没有 Origin / Sec-Fetch-Site 的请求（curl、脚本、服务端调用）放行，
 * 因为它们本来就绕不过「能直连本机端口」这个前提。
 */
export function guardWrite(request: Request): NextResponse | null {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return fail(403, 'CROSS_SITE_BLOCKED', '不允许跨站写入');
  }

  const origin = request.headers.get('origin');
  if (!origin) return null;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    // Origin: null（沙箱 iframe / file://）无法解析，直接拒绝
    return fail(403, 'ORIGIN_INVALID', '请求来源无法识别');
  }

  const forwardedHost = request.headers.get('x-forwarded-host');
  const host = (forwardedHost ?? request.headers.get('host') ?? '').split(',')[0]?.trim();
  if (!host || originHost !== host) {
    return fail(403, 'ORIGIN_MISMATCH', '请求来源与站点不一致');
  }

  return null;
}

/**
 * 取客户端 IP 用于限流。
 * 反向代理一般会覆盖 x-real-ip；直连时两个头都可能被伪造，只能算粗粒度防护。
 */
export function getClientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return 'unknown';
}

type JsonBodyResult =
  | { valid: true; value: unknown }
  | { valid: false; response: NextResponse };

/** 按字节上限读取请求体；超过上限立即取消读取，避免 chunked 大包把内存打满 */
async function readLimitedText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

/** 读取并限制请求体大小，返回统一错误响应（maxBytes 可按接口调整，默认 32KB） */
export async function readJsonBody(
  request: Request,
  maxBytes = MAX_BODY_BYTES,
): Promise<JsonBodyResult> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { valid: false, response: fail(413, 'BODY_TOO_LARGE', '请求内容过大') };
  }

  let raw: string | null;
  try {
    raw = await readLimitedText(request, maxBytes);
  } catch {
    return { valid: false, response: fail(400, 'INVALID_BODY', '无法读取请求内容') };
  }
  if (raw === null) {
    return { valid: false, response: fail(413, 'BODY_TOO_LARGE', '请求内容过大') };
  }

  try {
    return { valid: true, value: JSON.parse(raw) };
  } catch {
    return { valid: false, response: fail(400, 'INVALID_JSON', '请求体必须是合法 JSON') };
  }
}
