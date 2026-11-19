import { describe, expect, it } from 'vitest';
import { createSessionToken, hashSessionToken, sessionExpiry } from './session';

describe('会话令牌', () => {
  it('生成 256 位随机令牌', () => {
    const token = createSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createSessionToken()).not.toBe(token);
  });

  it('只把摘要存库，摘要稳定且不可逆', () => {
    const token = createSessionToken();
    const hash = hashSessionToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSessionToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
  });

  it('会话默认 30 天过期', () => {
    const now = Date.UTC(2026, 10, 17, 12, 0, 0);
    expect(sessionExpiry(now).getTime() - now).toBe(30 * 24 * 60 * 60 * 1000);
  });
});
