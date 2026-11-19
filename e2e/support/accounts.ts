import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { waitForVerificationCode } from './inbox';

export const DEFAULT_PASSWORD = 'E2ePass!2345';

let emailSeq = 0;
let usernameSeq = 0;
let ipSeq = 0;

/** 每个用例独立邮箱，避免数据互相影响 */
export function uniqueEmail(tag: string): string {
  emailSeq += 1;
  return `e2e+${tag}-${Date.now()}-${emailSeq}@example.com`;
}

/** 每个用例独立账号名：只允许 3–20 位字母/数字/下划线/短横线 */
export function uniqueUsername(tag: string): string {
  usernameSeq += 1;
  const prefix = (tag.replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'e2e').toLowerCase();
  const suffix = `${Date.now().toString(36)}${usernameSeq}`;
  return `${prefix}_${suffix}`.slice(0, 20);
}

/**
 * 注册限流按 IP 计（5 个/小时）。用例都跑在 127.0.0.1 上，
 * 这里给每个账号不同的 x-forwarded-for，模拟多个客户端，
 * 避免用例数量一多就被限流挡住（产品逻辑本身不改）。
 */
export function nextClientIp(): string {
  ipSeq += 1;
  const second = 10 + (ipSeq % 200);
  const third = Math.floor(ipSeq / 200) + 1;
  return `10.${second}.${third}.${(ipSeq % 250) + 1}`;
}

interface RegisterOptions {
  email: string;
  password: string;
  username?: string;
  displayName?: string;
}

export interface TestAccount {
  username: string;
  email: string;
}

/**
 * 通过真实接口建号：
 * 1. 请求注册验证码（顺带校验账号/邮箱是否被占用）
 * 2. 从本地 SMTP sink 的收件日志里取出 6 位码
 * 3. 带验证码完成注册，拿到会话 cookie
 */
export async function registerAccount(
  request: APIRequestContext,
  { email, password, username, displayName }: RegisterOptions,
): Promise<TestAccount> {
  const accountName = username ?? uniqueUsername('e2e');
  const clientIp = nextClientIp();

  const codeResponse = await request.post('/api/auth/register/code', {
    data: { email, username: accountName },
    headers: { 'x-forwarded-for': clientIp },
  });
  if (!codeResponse.ok()) {
    throw new Error(
      `发送注册验证码到 ${email} 失败：${codeResponse.status()} ${await codeResponse.text()}`,
    );
  }

  const code = await waitForVerificationCode(email);

  const response = await request.post('/api/auth/register', {
    data: { username: accountName, email, password, code, displayName },
    headers: { 'x-forwarded-for': clientIp },
  });
  if (!response.ok()) {
    throw new Error(`注册 ${email} 失败：${response.status()} ${await response.text()}`);
  }

  return { username: accountName, email };
}

/** 用 UI 登录（identifier 可以是账号或邮箱）并确认落到首页 */
export async function loginViaUI(
  page: Page,
  identifier: string,
  password: string,
): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('账号或邮箱', { exact: true }).fill(identifier);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:3210\/$/);
}

/** 用 UI 走完整注册流程（含从收件箱取验证码） */
export async function registerViaUI(
  page: Page,
  { email, username, password }: { email: string; username: string; password: string },
): Promise<void> {
  await page.goto('/login');
  await page.getByRole('tab', { name: '注册', exact: true }).click();
  await page.getByLabel('账号', { exact: true }).fill(username);
  await page.getByLabel('邮箱', { exact: true }).fill(email);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '发送验证码', exact: true }).click();

  const code = await waitForVerificationCode(email);
  await page.getByLabel('邮箱验证码', { exact: true }).fill(code);
  await page.getByRole('button', { name: '创建账号', exact: true }).click();

  await expect(page).toHaveURL(/127\.0\.0\.1:3210\/$/);
}
