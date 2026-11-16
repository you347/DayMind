import { NextResponse } from 'next/server';

export const MAX_BODY_BYTES = 32 * 1024;

export function ok<T>(data: T): NextResponse {
  return NextResponse.json({ ok: true, data });
}

export function fail(
  status: number,
  code: string,
  message: string,
  headers?: Record<string, string>,
): NextResponse {
  return NextResponse.json({ ok: false, error: { code, message } }, { status, headers });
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

type JsonBodyResult =
  | { valid: true; value: unknown }
  | { valid: false; response: NextResponse };

/** 读取并限制请求体大小，返回统一错误响应（maxBytes 可按接口调整，默认 32KB） */
export async function readJsonBody(
  request: Request,
  maxBytes = MAX_BODY_BYTES,
): Promise<JsonBodyResult> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { valid: false, response: fail(413, 'BODY_TOO_LARGE', '请求内容过大') };
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return { valid: false, response: fail(400, 'INVALID_BODY', '无法读取请求内容') };
  }

  if (new TextEncoder().encode(raw).length > maxBytes) {
    return { valid: false, response: fail(413, 'BODY_TOO_LARGE', '请求内容过大') };
  }

  try {
    return { valid: true, value: JSON.parse(raw) };
  } catch {
    return { valid: false, response: fail(400, 'INVALID_JSON', '请求体必须是合法 JSON') };
  }
}
