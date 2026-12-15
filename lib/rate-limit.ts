/**
 * 限流：优先使用 Redis 共享固定窗口（多实例/无状态部署可用），
 * 未配置 REDIS_URL 或 Redis 暂时不可用时回退到进程内固定窗口。
 *
 * - Redis 路径用 Lua 脚本把「自增 + 首次设置过期」做成原子操作；
 * - 进程内路径保留原实现，用于本地开发、单测与 Redis 故障兜底；
 * - 限流 key 统一带 `daymind:rate-limit:` 前缀，方便与业务 key 区分与清理。
 */
import { getSharedRedis, isRedisConfigured, type RedisLike } from './redis';

export interface RateLimitResult {
  allowed: boolean;
  /** 被限流时建议的重试等待秒数 */
  retryAfter: number;
  /** 本窗口内剩余可用次数 */
  remaining: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  /** 超过这个条目数时触发清理，避免内存 Map 无界增长（仅进程内回退生效） */
  maxEntries?: number;
  /** 覆盖 Redis key 前缀，仅用于测试或特殊命名空间 */
  keyPrefix?: string;
  /**
   * 注入 Redis 实现：不传时按 REDIS_URL 使用共享连接；
   * 传 null 强制使用进程内实现（便于单测）。
   */
  redis?: RedisLike | null;
}

export interface RateLimiter {
  check: (key: string, now?: number) => Promise<RateLimitResult>;
  /** 清除指定键的计数（如登录成功后解封邮箱） */
  reset: (key: string) => Promise<void>;
}

export interface MemoryRateLimiter extends RateLimiter {
  readonly size: number;
}

const DEFAULT_KEY_PREFIX = 'daymind:rate-limit:';

/** 固定窗口：自增；首次写入时设置窗口过期；返回当前值与剩余 TTL（毫秒） */
const FIXED_WINDOW_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {current, ttl}
`;

interface Bucket {
  count: number;
  resetAt: number;
}

export function createMemoryRateLimiter({
  windowMs,
  max,
  maxEntries = 10_000,
}: RateLimiterOptions): MemoryRateLimiter {
  const buckets = new Map<string, Bucket>();

  function evict(now: number): void {
    // 留一个空位给即将写入的新 key，保证 check 之后 size 不会超过 maxEntries
    if (buckets.size < maxEntries) return;

    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    if (buckets.size < maxEntries) return;

    // 全部都在窗口内（例如被大量随机 key 刷）：按插入顺序丢弃最老的一半，保证内存有界
    let removed = 0;
    const target = Math.ceil(maxEntries / 2);
    for (const key of buckets.keys()) {
      buckets.delete(key);
      removed += 1;
      if (removed >= target) break;
    }
  }

  return {
    async check(key, now = Date.now()) {
      evict(now);

      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, retryAfter: 0, remaining: Math.max(0, max - 1) };
      }

      bucket.count += 1;
      if (bucket.count > max) {
        return {
          allowed: false,
          retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
          remaining: 0,
        };
      }
      return { allowed: true, retryAfter: 0, remaining: Math.max(0, max - bucket.count) };
    },
    async reset(key) {
      buckets.delete(key);
    },
    get size() {
      return buckets.size;
    },
  };
}

export function createRedisRateLimiter(
  options: RateLimiterOptions & { redis: RedisLike },
): RateLimiter {
  const { windowMs, max, redis } = options;
  const prefix = options.keyPrefix ?? DEFAULT_KEY_PREFIX;

  return {
    async check(key) {
      const raw = await redis.eval(FIXED_WINDOW_SCRIPT, 1, `${prefix}${key}`, windowMs);
      const pair = Array.isArray(raw) ? raw : [];
      const count = Number(pair[0]);
      const ttlMs = Number(pair[1]);
      if (!Number.isFinite(count)) {
        throw new Error('Redis 限流脚本返回格式异常');
      }

      if (count > max) {
        const effectiveTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : windowMs;
        return {
          allowed: false,
          retryAfter: Math.max(1, Math.ceil(effectiveTtl / 1000)),
          remaining: 0,
        };
      }
      return { allowed: true, retryAfter: 0, remaining: Math.max(0, max - count) };
    },
    async reset(key) {
      await redis.del(`${prefix}${key}`);
    },
  };
}

const FALLBACK_WARN_INTERVAL_MS = 30_000;
let lastFallbackWarnAt = 0;

function warnFallback(reason: unknown): void {
  const now = Date.now();
  if (now - lastFallbackWarnAt < FALLBACK_WARN_INTERVAL_MS) return;
  lastFallbackWarnAt = now;
  console.warn('[rate-limit] Redis 不可用，暂时回退到进程内限流', {
    reason: reason instanceof Error ? reason.message : 'unknown',
  });
}

/**
 * 统一入口：在 Redis 与进程内实现之间自动选择/回退。
 * 路由侧只需 `await limiter.check(key)`，无需关心当前用的是哪种存储。
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const prefix = options.keyPrefix ?? DEFAULT_KEY_PREFIX;
  const memory = createMemoryRateLimiter(options);
  let cached: { redis: RedisLike; limiter: RateLimiter } | null = null;

  async function resolveRedis(): Promise<RedisLike | null> {
    if (options.redis !== undefined) return options.redis;
    return getSharedRedis();
  }

  return {
    async check(key, now) {
      const redis = await resolveRedis();
      if (!redis) {
        if (options.redis === undefined && isRedisConfigured()) {
          warnFallback(new Error('Redis 连接不可用'));
        }
        return memory.check(key, now);
      }

      try {
        if (!cached || cached.redis !== redis) {
          cached = { redis, limiter: createRedisRateLimiter({ ...options, redis }) };
        }
        return await cached.limiter.check(key);
      } catch (error) {
        warnFallback(error);
        return memory.check(key, now);
      }
    },
    async reset(key) {
      await memory.reset(key);
      const redis = await resolveRedis();
      if (!redis) return;
      try {
        await redis.del(`${prefix}${key}`);
      } catch (error) {
        warnFallback(error);
      }
    },
  };
}
