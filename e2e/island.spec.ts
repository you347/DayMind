import { expect, request as playwrightRequest, test } from '@playwright/test';
import {
  DEFAULT_PASSWORD,
  loginViaUI,
  registerAccount,
  uniqueEmail,
  uniqueUsername,
} from './support/accounts';

test.describe('灵动岛', () => {
  test('展开 → 面板 → Esc 逐级收起，且不阻塞头部按钮', async ({ page, request }) => {
    const email = uniqueEmail('island');
    await registerAccount(request, {
      email,
      username: uniqueUsername('island'),
      password: DEFAULT_PASSWORD,
    });
    await loginViaUI(page, email, DEFAULT_PASSWORD);

    const island = page.getByTestId('dynamic-island');
    await expect(island).toBeVisible();
    // idle 态是 260×42 的胶囊
    const idleBox = await island.boundingBox();
    expect(Math.round(idleBox?.width ?? 0)).toBe(260);
    expect(Math.round(idleBox?.height ?? 0)).toBe(42);

    // 点击展开到 860×150
    await island.click();
    await expect(page.getByTestId('island-more')).toBeVisible();
    await expect
      .poll(async () => Math.round((await island.boundingBox())?.width ?? 0))
      .toBe(860);

    // 更多 → 面板 860×400
    await page.getByTestId('island-more').click();
    await expect(page.getByText('今日任务')).toBeVisible();
    await expect
      .poll(async () => Math.round((await island.boundingBox())?.height ?? 0))
      .toBe(400);

    // 面板是主动点开的：鼠标移到岛外不应自动收起（输入任务时不会闪回）
    await page.mouse.move(1180, 680);
    await page.waitForTimeout(600);
    await expect(page.getByText('今日任务')).toBeVisible();
    await expect
      .poll(async () => Math.round((await island.boundingBox())?.height ?? 0))
      .toBe(400);

    // 点击外部才收起；再次点击岛直接回到面板（记住上次层级）
    await page.mouse.click(1180, 680);
    await expect(page.getByText('今日任务')).toHaveCount(0);
    await island.click();
    await expect(page.getByText('今日任务')).toBeVisible();

    // 面板是主动点开的：鼠标移到岛外不应自动收起（输入任务时不会闪回）
    await page.mouse.move(1180, 680);
    await page.waitForTimeout(600);
    await expect(page.getByText('今日任务')).toBeVisible();
    await expect
      .poll(async () => Math.round((await island.boundingBox())?.height ?? 0))
      .toBe(400);

    // 点击外部才收起；再次点击岛直接回到面板（记住上次层级）
    await page.mouse.click(1180, 680);
    await expect(page.getByText('今日任务')).toHaveCount(0);
    await island.click();
    await expect(page.getByText('今日任务')).toBeVisible();

    // Esc 逐级回退：面板 → 展开 → hover → idle
    await page.keyboard.press('Escape');
    await expect(page.getByText('今日任务')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect
      .poll(async () => Math.round((await island.boundingBox())?.width ?? 0))
      .toBe(260);

    // 岛悬浮时头部「新建任务」仍可点击（证明没有吃掉整屏事件）
    await page.getByRole('button', { name: '新建任务' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('Bearer Key 创建通知后灵动岛展示并可标记已读', async ({ page, request }) => {
    const email = uniqueEmail('island-notification');
    await registerAccount(request, {
      email,
      username: uniqueUsername('island-notification'),
      password: DEFAULT_PASSWORD,
    });
    await loginViaUI(page, email, DEFAULT_PASSWORD);

    await page.getByRole('button', { name: '系统设置' }).click();
    await page.getByLabel('API Key 名称').fill('e2e notification');
    await page.getByRole('button', { name: '创建 Key' }).click();
    const tokenPanel = page.getByRole('alert').filter({ hasText: '只显示这一次' });
    await expect(tokenPanel).toBeVisible();
    const token = (await tokenPanel.locator('code').innerText()).trim();
    expect(token.startsWith('dmak_')).toBe(true);

    const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:3210';
    const api = await playwrightRequest.newContext({ baseURL });
    try {
      const created = await api.post('/api/notifications', {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          title: '任务回顾：E2E 验证',
          body: '先复核关键结论，再决定是否进入下一步。',
          level: 'info',
          dedupeKey: `e2e-${Date.now()}`,
        },
      });
      expect(created.status()).toBe(200);
      const createdBody = await created.json();
      expect(createdBody.ok).toBe(true);
      expect(createdBody.data.title).toBe('任务回顾：E2E 验证');

      await page.reload();
      const island = page.getByTestId('dynamic-island');
      await expect(island).toContainText('任务回顾：E2E 验证');
      await island.click();
      await expect(page.getByText('先复核关键结论，再决定是否进入下一步。')).toBeVisible();
      await page.getByRole('button', { name: '知道了' }).click();
      await expect(page.getByText('先复核关键结论，再决定是否进入下一步。')).toHaveCount(0);

      const state = await api.get('/api/state', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(state.status()).toBe(200);
      const stateBody = await state.json();
      expect(stateBody.data.notifications).toEqual([]);
    } finally {
      await api.dispose();
    }
  });
});
