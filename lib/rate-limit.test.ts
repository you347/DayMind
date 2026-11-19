import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rate-limit';

describe('createRateLimiter', () => {
  it('窗口内放行到上限，超出后拒绝并给出重试秒数', () => {
    const limiter = createRateLimiter({ windowMs: 1_000, max: 2 });

    expect(limiter.check('ip', 0)).toMatchObject({ allowed: true, remaining: 1 });
    expect(limiter.check('ip', 100)).toMatchObject({ allowed: true, remaining: 0 });

    const blocked = limiter.check('ip', 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfter).toBe(1);
  });

  it('窗口结束后重新计数', () => {
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1 });
    expect(limiter.check('ip', 0).allowed).toBe(true);
    expect(limiter.check('ip', 500).allowed).toBe(false);
    expect(limiter.check('ip', 1_000).allowed).toBe(true);
  });

  it('不同 key 之间互不影响', () => {
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1 });
    expect(limiter.check('a', 0).allowed).toBe(true);
    expect(limiter.check('b', 0).allowed).toBe(true);
    expect(limiter.check('a', 10).allowed).toBe(false);
  });

  it('条目数超过上限时保持内存有界', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 5, maxEntries: 10 });
    for (let index = 0; index < 200; index += 1) {
      limiter.check(`key-${index}`, 0);
    }
    expect(limiter.size).toBeLessThanOrEqual(10);
  });

  it('reset 清空计数', () => {
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1 });
    limiter.check('ip', 0);
    limiter.reset();
    expect(limiter.check('ip', 10).allowed).toBe(true);
  });

  it('reset(key) 只解封指定键', () => {
    const limiter = createRateLimiter({ windowMs: 1_000, max: 1 });
    limiter.check('a', 0);
    limiter.check('b', 0);

    limiter.reset('a');
    expect(limiter.check('a', 10).allowed).toBe(true);
    expect(limiter.check('b', 10).allowed).toBe(false);
  });
});
