/**
 * 请求级可观测性：一个请求一个 requestId，把该请求内的日志与耗时串起来。
 *
 * 输出保持单行 JSON（方便 grep / 日志采集），字段风格与 lib/http.ts 的 logApi 一致。
 */

export type LogLevel = 'info' | 'warn' | 'error';

export interface RequestLogger {
  requestId: string;
  log(level: LogLevel, event: string, data?: Record<string, unknown>): void;
  finish(status: number, data?: Record<string, unknown>): void;
}

const REDACTED = '[REDACTED]';

/** 键名命中即脱敏；大小写不敏感，覆盖常见凭据字段 */
const SENSITIVE_PARTS = [
  'authorization',
  'cookie',
  'password',
  'passwd',
  'secret',
  'token',
  'apikey',
  'api_key',
  'credential',
  'session',
];

function isSensitiveKey(key: string, value: unknown): boolean {
  const lower = key.toLowerCase();
  // code 有两种含义：错误码（TASK_NOT_FOUND，排障必需）与验证码/授权码（必须脱敏）。
  // 用值形态区分：全大写常量按错误码保留，其余（6 位数字等）一律脱敏。
  if (lower === 'code') {
    if (typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/.test(value)) return false;
    return true;
  }
  return SENSITIVE_PARTS.some((part) => lower.includes(part));
}

/** 递归脱敏，限制深度并处理循环引用，避免日志序列化本身出错 */
function sanitize(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (depth > 8) return '[TRUNCATED]';
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitize(item, seen, depth + 1));
  }

  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    output[key] = isSensitiveKey(key, item) ? REDACTED : sanitize(item, seen, depth + 1);
  }
  return output;
}

function emit(
  scope: string,
  requestId: string,
  extraUserId: string | undefined,
  level: LogLevel,
  event: string,
  data: Record<string, unknown> | undefined,
): void {
  const payload = {
    ...(sanitize(data ?? {}, new WeakSet<object>(), 0) as Record<string, unknown>),
    ts: new Date().toISOString(),
    requestId,
    scope,
    level,
    event,
    ...(extraUserId ? { userId: extraUserId } : {}),
  };
  const line = JSON.stringify(payload);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export function createRequestLogger(
  scope: string,
  request: Request,
  extra: { userId?: string } = {},
): RequestLogger {
  const headerId = request.headers.get('x-request-id')?.trim();
  const requestId = headerId ? headerId.slice(0, 128) : crypto.randomUUID();
  const startedAt = Date.now();
  const route = new URL(request.url).pathname;
  let finished = false;

  return {
    requestId,

    log(level, event, data) {
      emit(scope, requestId, extra.userId, level, event, data);
    },

    finish(status, data) {
      // 流式响应可能在 close 与异常分支各触发一次，只记一次
      if (finished) return;
      finished = true;
      emit(scope, requestId, extra.userId, status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', 'request_finished', {
        ...data,
        status,
        durationMs: Date.now() - startedAt,
        route,
      });
    },
  };
}
