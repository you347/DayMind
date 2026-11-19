import { describe, expect, it } from 'vitest';
import { codeMatches, generateEmailCode, hashCode } from './codes';

describe('邮箱验证码', () => {
  it('生成 6 位数字', () => {
    for (let index = 0; index < 20; index += 1) {
      expect(generateEmailCode()).toMatch(/^\d{6}$/);
    }
  });

  it('同一邮箱/用途/验证码得到同样的摘要，且与其它用途不同', () => {
    const code = '123456';
    const verify = hashCode(code, 'a@b.com', 'verify');
    expect(verify).toHaveLength(64);
    expect(hashCode(code, 'a@b.com', 'verify')).toBe(verify);
    expect(hashCode(code, 'a@b.com', 'reset')).not.toBe(verify);
    expect(hashCode(code, 'c@b.com', 'verify')).not.toBe(verify);
    expect(hashCode('123457', 'a@b.com', 'verify')).not.toBe(verify);
  });

  it('只有正确的验证码能通过（含长度不匹配的脏数据）', () => {
    const hash = hashCode('654321', 'a@b.com', 'reset');
    expect(codeMatches('654321', hash, 'a@b.com', 'reset')).toBe(true);
    expect(codeMatches('654322', hash, 'a@b.com', 'reset')).toBe(false);
    expect(codeMatches('654321', hash, 'a@b.com', 'verify')).toBe(false);
    expect(codeMatches('654321', 'abcd', 'a@b.com', 'reset')).toBe(false);
  });
});
