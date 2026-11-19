import { expect, test } from '@playwright/test';
import {
  DEFAULT_PASSWORD,
  loginViaUI,
  registerAccount,
  registerViaUI,
  uniqueEmail,
  uniqueUsername,
} from './support/accounts';
import { waitForVerificationCode } from './support/inbox';

test.describe('认证主链路', () => {
  test('未登录访问首页跳到登录页，四字段注册后进入今日计划', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('tab', { name: '登录', exact: true })).toBeVisible();

    const email = uniqueEmail('register');
    const username = uniqueUsername('register');
    await registerViaUI(page, { email, username, password: DEFAULT_PASSWORD });

    await expect(page.getByRole('button', { name: '今日计划', exact: true })).toBeVisible();
    // 今日视图（对话 + 任务列表）已经渲染，而不是停在骨架屏
    await expect(page.getByRole('log', { name: '与 DayMind 的对话' })).toBeVisible();
  });

  test('密码错误时停留在登录页并提示统一文案', async ({ page, request }) => {
    const email = uniqueEmail('badlogin');
    await registerAccount(request, { email, password: DEFAULT_PASSWORD });

    await page.goto('/login');
    await page.getByLabel('账号或邮箱', { exact: true }).fill(email);
    await page.getByLabel('密码', { exact: true }).fill('WrongPassword!987');
    await page.getByRole('button', { name: '登录', exact: true }).click();

    // 页面上还有 Next 的路由播报器（role=alert），按文案过滤出表单错误
    await expect(
      page.getByRole('alert').filter({ hasText: '账号或密码不正确' }),
    ).toHaveText('账号或密码不正确');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('账号 + 密码登录成功', async ({ page, request }) => {
    const email = uniqueEmail('login');
    const account = await registerAccount(request, { email, password: DEFAULT_PASSWORD });

    await loginViaUI(page, account.username, DEFAULT_PASSWORD);

    await expect(page.getByRole('button', { name: '今日计划', exact: true })).toBeVisible();
  });

  test('邮箱 + 密码也能登录（identifier 兼容邮箱）', async ({ page, request }) => {
    const email = uniqueEmail('loginmail');
    await registerAccount(request, { email, password: DEFAULT_PASSWORD });

    await loginViaUI(page, email, DEFAULT_PASSWORD);

    await expect(page.getByRole('button', { name: '今日计划', exact: true })).toBeVisible();
  });

  test('邮箱验证码登录：发码 → 收码 → 进首页', async ({ page, request }) => {
    const email = uniqueEmail('codelogin');
    await registerAccount(request, { email, password: DEFAULT_PASSWORD });

    await page.goto('/login');
    await page.getByRole('button', { name: '邮箱验证码', exact: true }).click();
    await page.getByLabel('邮箱', { exact: true }).fill(email);
    await page.getByRole('button', { name: '发送验证码', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('登录验证码已发送');

    const code = await waitForVerificationCode(email);
    expect(code).toMatch(/^\d{6}$/);

    await page.getByLabel('邮箱验证码', { exact: true }).fill(code);
    await page.getByRole('button', { name: '验证码登录', exact: true }).click();

    await expect(page).toHaveURL(/127\.0\.0\.1:3210\/$/);
    await expect(page.getByRole('button', { name: '今日计划', exact: true })).toBeVisible();
  });
});
