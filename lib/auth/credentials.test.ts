import { describe, expect, it } from 'vitest';
import {
  changePasswordSchema,
  loginCodeSchema,
  loginSchema,
  registerCodeSchema,
  registerSchema,
  usernameSchema,
} from './credentials';

const validRegister = {
  username: 'Xiaoman_01',
  email: '  User@Example.COM ',
  password: 'password123',
  code: '123456',
};

describe('邮箱归一化', () => {
  it('去空格并转小写', () => {
    const parsed = registerSchema.parse(validRegister);
    expect(parsed.email).toBe('user@example.com');
  });

  it('拒绝明显非法的邮箱', () => {
    for (const email of ['', 'foo', 'foo@', 'foo@bar', 'a b@c.com']) {
      expect(loginCodeSchema.safeParse({ email, code: '123456' }).success).toBe(false);
    }
  });
});

describe('usernameSchema', () => {
  it('统一小写，允许字母数字下划线与短横线', () => {
    expect(usernameSchema.parse('  XiaoMing-01 ')).toBe('xiaoming-01');
    expect(usernameSchema.parse('abc_123')).toBe('abc_123');
  });

  it('长度 3–20 且拒绝非法字符', () => {
    expect(usernameSchema.safeParse('ab').success).toBe(false);
    expect(usernameSchema.safeParse('a'.repeat(21)).success).toBe(false);
    expect(usernameSchema.safeParse('a'.repeat(20)).success).toBe(true);
    expect(usernameSchema.safeParse('张三').success).toBe(false);
    expect(usernameSchema.safeParse('a b').success).toBe(false);
    expect(usernameSchema.safeParse('a@b').success).toBe(false);
  });
});

describe('registerSchema', () => {
  it('账号、密码、邮箱、验证码都必填', () => {
    expect(registerSchema.safeParse(validRegister).success).toBe(true);
    for (const key of ['username', 'email', 'password', 'code'] as const) {
      const broken: Record<string, unknown> = { ...validRegister };
      delete broken[key];
      expect(registerSchema.safeParse(broken).success, `缺少 ${key} 应当失败`).toBe(false);
    }
  });

  it('密码至少 8 位，最多 128 位', () => {
    expect(registerSchema.safeParse({ ...validRegister, password: '1234567' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, password: '12345678' }).success).toBe(true);
    expect(registerSchema.safeParse({ ...validRegister, password: 'x'.repeat(129) }).success).toBe(
      false,
    );
  });

  it('验证码必须是 6 位数字', () => {
    for (const code of ['12345', '1234567', 'abcdef', '12 345']) {
      expect(registerSchema.safeParse({ ...validRegister, code }).success).toBe(false);
    }
  });

  it('昵称可选且去除首尾空格', () => {
    const withoutName = registerSchema.parse(validRegister);
    expect(withoutName.displayName).toBeUndefined();

    const withName = registerSchema.parse({ ...validRegister, displayName: '  小满  ' });
    expect(withName.displayName).toBe('小满');
    expect(registerSchema.safeParse({ ...validRegister, displayName: '   ' }).success).toBe(false);
  });
});

describe('registerCodeSchema', () => {
  it('邮箱必填，账号可选', () => {
    expect(registerCodeSchema.safeParse({ email: 'a@b.com' }).success).toBe(true);
    expect(registerCodeSchema.safeParse({ email: 'a@b.com', username: 'abc' }).success).toBe(true);
    expect(registerCodeSchema.safeParse({}).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('identifier 可以是账号或邮箱，统一小写', () => {
    expect(loginSchema.parse({ identifier: ' XiaoMing ', password: 'x' }).identifier).toBe(
      'xiaoming',
    );
    expect(loginSchema.parse({ identifier: 'A@B.com', password: 'x' }).identifier).toBe('a@b.com');
  });

  it('兼容旧客户端的 email 字段', () => {
    expect(loginSchema.parse({ email: 'Old@Example.com', password: 'x' }).identifier).toBe(
      'old@example.com',
    );
  });

  it('identifier 至少 3 个字符、密码必填', () => {
    expect(loginSchema.safeParse({ identifier: 'ab', password: 'x' }).success).toBe(false);
    expect(loginSchema.safeParse({ identifier: 'abc', password: '' }).success).toBe(false);
    expect(loginSchema.safeParse({ password: 'x' }).success).toBe(false);
  });
});

describe('loginCodeSchema', () => {
  it('邮箱 + 6 位验证码', () => {
    expect(loginCodeSchema.safeParse({ email: 'a@b.com', code: '123456' }).success).toBe(true);
    expect(loginCodeSchema.safeParse({ email: 'a@b.com', code: '12345' }).success).toBe(false);
    expect(loginCodeSchema.safeParse({ email: 'bad', code: '123456' }).success).toBe(false);
  });
});

describe('changePasswordSchema', () => {
  it('校验新旧密码', () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'old-pass', newPassword: 'new-pass-123' })
        .success,
    ).toBe(true);
    expect(
      changePasswordSchema.safeParse({ currentPassword: '', newPassword: 'new-pass-123' }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'old-pass', newPassword: 'short' }).success,
    ).toBe(false);
  });
});
