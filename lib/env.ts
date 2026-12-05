import { z } from 'zod';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0']);

/**
 * RFC1918 私有网段与链路本地地址。
 * 局域网里跑的 llama.cpp / Ollama 与 127.0.0.1 等价：同样不需要 API Key，
 * 也同样受 CPU 推理慢的影响，应当走放宽后的超时。
 */
function isPrivateHost(hostname: string): boolean {
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;

  const v4 = hostname.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (v4) {
    const second = Number(v4[1]);
    return second >= 16 && second <= 31;
  }

  const host = hostname.toLowerCase();
  // IPv6 唯一本地地址 fc00::/7、链路本地 fe80::/10
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]?:/.test(host)) return true;
  return false;
}

/** URL.hostname 对 IPv6 会返回带方括号的形式（[::1]），比较前统一剥掉 */
function bareHostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

export function isLocalUrl(url: string): boolean {
  const host = bareHostname(url);
  if (host === null) return false;
  return LOCAL_HOSTS.has(host) || host === '::1' || isPrivateHost(host);
}

const envSchema = z
  .object({
    AI_API_URL: z
      .string()
      .min(1, 'AI_API_URL 不能为空')
      .refine((value) => {
        try {
          new URL(value);
          return true;
        } catch {
          return false;
        }
      }, 'AI_API_URL 必须是合法的 URL'),
    /** 本地 / 局域网模型服务可以不填；云端服务必须填写 */
    AI_API_KEY: z.string().optional().default(''),
    AI_MODEL: z.string().min(1).default('qwen2.5-7b'),
  })
  .superRefine((env, ctx) => {
    if (!env.AI_API_KEY && !isLocalUrl(env.AI_API_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_API_KEY'],
        message: '非本地 AI 服务必须配置 AI_API_KEY',
      });
    }
  });

export type AiEnv = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvError';
  }
}

/** 兼容只填服务根地址或 /v1 的写法，统一补全 chat/completions 路径 */
export function normalizeAiUrl(raw: string): string {
  const url = new URL(raw);
  const path = url.pathname.replace(/\/+$/, '');
  if (path.endsWith('/chat/completions')) return url.toString();
  if (path.endsWith('/v1')) {
    url.pathname = `${path}/chat/completions`;
    return url.toString();
  }
  if (path === '') {
    url.pathname = '/v1/chat/completions';
    return url.toString();
  }
  return url.toString();
}

let cached: AiEnv | null = null;

/** 首次调用时校验环境变量，缺失时抛出可读错误（仅服务端使用） */
export function getAiEnv(): AiEnv {
  if (cached) return cached;

  const parsed = envSchema.safeParse({
    AI_API_URL: process.env.AI_API_URL,
    AI_API_KEY: process.env.AI_API_KEY ?? '',
    AI_MODEL: process.env.AI_MODEL,
  });

  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new EnvError(`AI 环境变量配置无效 -> ${detail}`);
  }

  cached = { ...parsed.data, AI_API_URL: normalizeAiUrl(parsed.data.AI_API_URL) };
  return cached;
}
