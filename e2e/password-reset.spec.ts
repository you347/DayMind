import { expect, test } from '@playwright/test';
import { DEFAULT_PASSWORD, registerAccount, uniqueEmail } from './support/accounts';
import { waitForVerificationCode } from './support/inbox';

const NEW_PASSWORD = 'E2ePass!6789';

test.describe('忘记密码主链路', () => {
  test('收验证码 → 重置密码 → 新密码可登录、旧密码失效', async ({ page, request }) => {
    const email = uniqueEmail('reset');
    await registerAccount(request, { email, password: DEFAULT_PASSWORD });

    await page.goto('/login');
    await page.getByRole('button', { name: '忘记密码？', exact: true }).click();
    await expect(page.getByRole('heading', { name: '重置密码', exact: true })).toBeVisible();

    await page.getByLabel('邮箱', { exact: true }).fill(email);
    await page.getByRole('button', { name: '发送验证码', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('验证码会在几秒内送达');

    const code = await waitForVerificationCode(email);
    expect(code).toMatch(/^\d{6}$/);

    await page.getByLabel('邮箱验证码', { exact: true }).fill(code);
    await page.getByLabel('新密码', { exact: true }).fill(NEW_PASSWORD);
    await page.getByRole('button', { name: '重置密码', exact: true }).click();

    await expect(page.getByRole('status')).toContainText('密码已重置');

    // 旧密码失效（重置后回到登录态，需要重新填账号）
    await page.getByLabel('账号或邮箱', { exact: true }).fill(email);
    await page.getByLabel('密码', { exact: true }).fill(DEFAULT_PASSWORD);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: '账号或密码不正确' }),
    ).toHaveText('账号或密码不正确');
    await expect(page).toHaveURL(/\/login$/);

    // 新密码可用
    await page.getByLabel('密码', { exact: true }).fill(NEW_PASSWORD);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:3210\/$/);
  });
});
