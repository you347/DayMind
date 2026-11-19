import { describe, expect, it } from 'vitest';
import { getDummyHash, hashPassword, verifyPassword } from './password';

describe('hashPassword / verifyPassword', () => {
  it('生成带参数信息的 scrypt 哈希', async () => {
    const hash = await hashPassword('correct horse battery staple');
    const parts = hash.split('$');
    expect(parts[0]).toBe('scrypt');
    expect(parts).toHaveLength(6);
    expect(parts[4]).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(parts[5]).toMatch(/^[A-Za-z0-9_-]{86}$/);
  });

  it('正确密码通过，错误密码拒绝', async () => {
    const hash = await hashPassword('s3cret-pass');
    await expect(verifyPassword('s3cret-pass', hash)).resolves.toBe(true);
    await expect(verifyPassword('s3cret-pass ', hash)).resolves.toBe(false);
    await expect(verifyPassword('S3cret-pass', hash)).resolves.toBe(false);
  });

  it('同一密码每次哈希都不同（随机盐）', async () => {
    const [first, second] = await Promise.all([
      hashPassword('same-password'),
      hashPassword('same-password'),
    ]);
    expect(first).not.toBe(second);
    await expect(verifyPassword('same-password', first)).resolves.toBe(true);
    await expect(verifyPassword('same-password', second)).resolves.toBe(true);
  });

  it('拒绝被篡改或不可用的哈希', async () => {
    await expect(verifyPassword('x', '!unusable')).resolves.toBe(false);
    await expect(verifyPassword('x', 'scrypt$16384$8$1$onlyfive')).resolves.toBe(false);
    await expect(verifyPassword('x', 'bcrypt$whatever')).resolves.toBe(false);
    // 参数超出上限的哈希直接判失败，避免被手改数据库拖垮进程
    await expect(verifyPassword('x', 'scrypt$99999999$8$1$AAAA$AAAA')).resolves.toBe(false);
  });

  it('dummy 哈希用于不存在的账号，同样不会匹配任何密码', async () => {
    const dummy = await getDummyHash();
    expect(dummy.startsWith('scrypt$')).toBe(true);
    await expect(verifyPassword('anything', dummy)).resolves.toBe(false);
  });
});
