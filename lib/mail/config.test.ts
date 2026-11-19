import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isMailConfigured, readMailConfig } from './config';

const KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'] as const;
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const key of KEYS) saved[key] = process.env[key];
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

function clear(): void {
  for (const key of KEYS) delete process.env[key];
}

describe('readMailConfig', () => {
  it('缺少账号或授权码时视为未配置', () => {
    clear();
    expect(readMailConfig()).toBeNull();

    process.env.SMTP_USER = 'a@qq.com';
    process.env.SMTP_PASS = '';
    expect(readMailConfig()).toBeNull();
  });

  it('QQ 邮箱默认走 465 + TLS，发件人回落为登录账号', () => {
    clear();
    process.env.SMTP_USER = 'a@qq.com';
    process.env.SMTP_PASS = 'code';

    expect(readMailConfig()).toMatchObject({
      host: 'smtp.qq.com',
      port: 465,
      secure: true,
      user: 'a@qq.com',
      from: 'a@qq.com',
    });
  });

  it('支持自定义 host/port 与非 TLS，并保留展示名', () => {
    clear();
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = '2525';
    process.env.SMTP_SECURE = 'false';
    process.env.SMTP_USER = 'sink';
    process.env.SMTP_PASS = 'sink';
    process.env.SMTP_FROM = 'DayMind <a@b.com>';

    expect(readMailConfig()).toMatchObject({
      host: '127.0.0.1',
      port: 2525,
      secure: false,
      from: 'DayMind <a@b.com>',
    });
    expect(isMailConfigured()).toBe(true);
  });

  it('端口非法时回落到默认值', () => {
    clear();
    process.env.SMTP_USER = 'a@qq.com';
    process.env.SMTP_PASS = 'code';
    process.env.SMTP_PORT = 'abc';
    expect(readMailConfig()?.port).toBe(465);
  });
});
