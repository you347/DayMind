import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMemoryRateLimiter,
  createRateLimiter,
  createRedisRateLimiter,
} from './rate-limit';
import type { RedisLike } from './redis';

function createFakeRedis(ttlMs = 5_000) {
  const counts = new Map<string, number>();
  const evalCalls: { key: string; windowMs: number }[] = [];
  const deleted: string[] = [];
  const redis: RedisLike = {
    async eval(_script, numkeys, ...args) {
      const key = String(args[0]);
      const windowMs = Number(args[1]);
      if (numkeys !== 1) throw new Error('unexpected numkeys');
      evalCalls.push({ key, windowMs });
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return [next, ttlMs];
    },
    async del(...keys) {
      for (const key of keys) {
        counts.delete(String(key));
        deleted.push(String(key));
      }
      return keys.length;
    },
  };
  return { redis, counts, evalCalls, deleted };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createMemoryRateLimiter', () => {
  it('窗口内放行到上限，超出后拒绝并给出重试秒数', async () => {
    const limiter = createMemoryRateLimiter({ windowMs: 1_000, max: 2 });

    expect(await limiter.check('ip', 0)).toMatchObject({ allowed: true, remaining: 1 });
    expect(await limiter.check('ip', 100)).toMatchObject({ allowed: true, remaining: 0 });

    const blocked = await limiter.check('ip', 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBe(1);
  });

  it('窗口结束后重新计数', async () => {
    const limiter = createMemoryRateLimiter({ windowMs: 1_000, max: 1 });
    expect((await limiter.check('ip', 0)).allowed).toBe(true);
    expect((await limiter.check('ip', 500)).allowed).toBe(false);
    expect((await limiter.check('ip', 1_000)).allowed).toBe(true);
  });

  it('不同 key 之间互不影响', async () => {
    const limiter = createMemoryRateLimiter({ windowMs: 1_000, max: 1 });
    expect((await limiter.check('a', 0)).allowed).toBe(true);
    expect((await limiter.check('b', 0)).allowed).toBe(true);
    expect((await limiter.check('a', 10)).allowed).toBe(false);
  });

  it('条目数超过上限时保持内存有界', async () => {
    const limiter = createMemoryRateLimiter({ windowMs: 60_000, max: 5, maxEntries: 10 });
    for (let index = 0; index < 200; index += 1) {
      await limiter.check(`key-${index}`, 0);
    }
    expect(limiter.size).toBeLessThanOrEqual(10);
  });

  it('reset(key) 只解封指定键', async () => {
    const limiter = createMemoryRateLimiter({ windowMs: 1_000, max: 1 });
    await limiter.check('a', 0);
    await limiter.check('b', 0);

    await limiter.reset('a');
    expect((await limiter.check('a', 10)).allowed).toBe(true);
    expect((await limiter.check('b', 10)).allowed).toBe(false);
  });
});

describe('createRedisRateLimiter', () => {
  it('按 Redis 计数放行/拒绝，并带统一前缀与窗口参数', async () => {
    const fake = createFakeRedis(12_500);
    const limiter = createRedisRateLimiter({
      windowMs: 60_000,
      max: 2,
      redis: fake.redis,
    });

    expect(await limiter.check('login:ip:1.1.1.1')).toEqual({
      allowed: true,
      retryAfter: 0,
      remaining: 1,
    });
    expect(await limiter.check('login:ip:1.1.1.1')).toEqual({
      allowed: true,
      retryAfter: 0,
      remaining: 0,
    });
    expect(await limiter.check('login:ip:1.1.1.1')).toEqual({
      allowed: false,
      retryAfter: 13,
      remaining: 0,
    });
    expect(fake.evalCalls[0]).toEqual({
      key: 'daymind:rate-limit:login:ip:1.1.1.1',
      windowMs: 60_000,
    });
  });

  it('reset 只删除对应 Redis key，之后重新计数', async () => {
    const fake = createFakeRedis();
    const limiter = createRedisRateLimiter({
      windowMs: 1_000,
      max: 1,
      keyPrefix: 'custom:',
      redis: fake.redis,
    });

    await limiter.check('email');
    expect((await limiter.check('email')).allowed).toBe(false);

    await limiter.reset('email');
    expect(fake.deleted).toEqual(['custom:email']);
    expect((await limiter.check('email')).allowed).toBe(true);
  });
});

describe('createRateLimiter（Redis 选择与回退）', () => {
  it('注入 Redis 时走共享存储', async () => {
    const fake = createFakeRedis();
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1, redis: fake.redis });

    expect((await limiter.check('k')).allowed).toBe(true);
    expect((await limiter.check('k')).allowed).toBe(false);
    expect(fake.evalCalls).toHaveLength(2);
  });

  it('显式 redis=null 强制走进程内实现', async () => {
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1, redis: null });
    expect((await limiter.check('k', 0)).allowed).toBe(true);
    expect((await limiter.check('k', 10)).allowed).toBe(false);
  });

  it('Redis 调用失败时回退进程内限流并只告警一次', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken: RedisLike = {
      eval: vi.fn().mockRejectedValue(new Error('connection lost')),
      del: vi.fn().mockRejectedValue(new Error('connection lost')),
    };
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1, redis: broken });

    expect((await limiter.check('k', 0)).allowed).toBe(true);
    expect((await limiter.check('k', 10)).allowed).toBe(false);
    await limiter.reset('k');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
