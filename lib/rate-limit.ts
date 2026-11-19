/**
 * 进程内固定窗口限流。
 *
 * 单实例部署够用；多实例需要换成 Redis 等共享存储（见 README「已知限制」）。
 * 单独抽出来是为了让限流逻辑可测试，并让各接口共用同一份内存清理策略。
 */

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
  /** 超过这个条目数时触发清理，避免 Map 无界增长 */
  maxEntries?: number;
}

export interface RateLimiter {
  check: (key: string, now?: number) => RateLimitResult;
  /** 传 key 只清该键（如登录成功后解封邮箱），不传清空全部 */
  reset: (key?: string) => void;
  readonly size: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter({
  windowMs,
  max,
  maxEntries = 10_000,
}: RateLimiterOptions): RateLimiter {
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
    check(key, now = Date.now()) {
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
    reset(key) {
      if (key) buckets.delete(key);
      else buckets.clear();
    },
    get size() {
      return buckets.size;
    },
  };
}
