import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../errors';
import { maskKey, openSecret, sealSecret } from './crypto';

/** 32 字节主密钥的 base64；测试里固定下来，避免依赖 .env.local */
const MASTER_KEY = Buffer.alloc(32, 7).toString('base64');

describe('模型 Key 加解密', () => {
  beforeEach(() => {
    vi.stubEnv('SECRETS_KEY', MASTER_KEY);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('加密后可原样解出，格式为 iv.tag.cipher', () => {
    const sealed = sealSecret('sk-1234567890abcdef');
    expect(sealed.split('.')).toHaveLength(3);
    expect(sealed).not.toContain('sk-1234567890abcdef');
    expect(openSecret(sealed)).toBe('sk-1234567890abcdef');
  });

  it('同一明文两次加密结果不同（随机 IV）', () => {
    expect(sealSecret('same')).not.toBe(sealSecret('same'));
  });

  it('密文被篡改时返回 null 而不是抛错', () => {
    const [iv, tag, cipher] = sealSecret('sk-secret').split('.');

    const cipherBytes = Buffer.from(cipher, 'base64');
    cipherBytes[0] = cipherBytes[0] ^ 0xff;
    const tamperedCipher = `${iv}.${tag}.${cipherBytes.toString('base64')}`;
    expect(openSecret(tamperedCipher)).toBeNull();

    const tagBytes = Buffer.from(tag, 'base64');
    tagBytes[0] = tagBytes[0] ^ 0xff;
    const tamperedTag = `${iv}.${tagBytes.toString('base64')}.${cipher}`;
    expect(openSecret(tamperedTag)).toBeNull();
  });

  it('格式不合法或为空时返回 null', () => {
    expect(openSecret('')).toBeNull();
    expect(openSecret('not-a-sealed-value')).toBeNull();
    expect(openSecret('a.b')).toBeNull();
  });

  it('SECRETS_KEY 缺失时加密抛 SECRETS_KEY_MISSING，解密返回 null', () => {
    vi.stubEnv('SECRETS_KEY', '');
    expect(() => sealSecret('sk-x')).toThrowError(AppError);
    try {
      sealSecret('sk-x');
    } catch (error) {
      expect((error as AppError).code).toBe('SECRETS_KEY_MISSING');
    }
    expect(openSecret('a.b.c')).toBeNull();
  });

  it('SECRETS_KEY 长度不是 32 字节时同样拒绝', () => {
    vi.stubEnv('SECRETS_KEY', Buffer.alloc(16, 1).toString('base64'));
    expect(() => sealSecret('sk-x')).toThrowError(AppError);
  });

  it('maskKey 只保留末四位，空串原样返回', () => {
    expect(maskKey('sk-1234567890abcd')).toBe('••••abcd');
    expect(maskKey('ab')).toBe('••••ab');
    expect(maskKey('')).toBe('');
  });
});
