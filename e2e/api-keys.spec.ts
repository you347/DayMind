import { expect, request as playwrightRequest, test } from '@playwright/test';
import {
  DEFAULT_PASSWORD,
  loginViaUI,
  registerAccount,
  uniqueEmail,
  uniqueUsername,
} from './support/accounts';

test.describe('智能体接入 Key', () => {
  test('创建 Key 只显示一次明文，Bearer 可调接口，吊销后立即失效', async ({ page, request }) => {
    const email = uniqueEmail('keys');
    await registerAccount(request, {
      email,
      username: uniqueUsername('keys'),
      password: DEFAULT_PASSWORD,
    });
    await loginViaUI(page, email, DEFAULT_PASSWORD);

    // 独立 API 上下文：不共享浏览器 cookie，确保只靠 Bearer 认证
    const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:3210';
    const api = await playwrightRequest.newContext({ baseURL });

    try {
      await page.getByRole('button', { name: '系统设置' }).click();
      await page.getByLabel('API Key 名称').fill('e2e agent');
      await page.getByRole('button', { name: '创建 Key' }).click();

      // 明文只在创建后展示一次
      const tokenPanel = page.getByRole('alert').filter({ hasText: '只显示这一次' });
      await expect(tokenPanel).toBeVisible();
      const token = (await tokenPanel.locator('code').innerText()).trim();
      expect(token.startsWith('dmak_')).toBe(true);

      // 用该 Key 调用需要登录的接口（/api/state 走 requireUser）
      const state = await api.get('/api/state', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(state.status()).toBe(200);

      // 吊销后同一把 Key 立即 401
      page.on('dialog', (dialog) => void dialog.accept());
      await page.getByRole('button', { name: '吊销 e2e agent' }).click();
      await expect(page.getByText('已吊销')).toBeVisible();

      const revoked = await api.get('/api/state', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(revoked.status()).toBe(401);
    } finally {
      await api.dispose();
    }
  });
});
