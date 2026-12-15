import { expect, request as playwrightRequest, test } from '@playwright/test';
import {
  DEFAULT_PASSWORD,
  loginViaUI,
  registerAccount,
  uniqueEmail,
  uniqueUsername,
} from './support/accounts';

test.describe('灵动岛', () => {
  test('展开 → 面板 → Esc 逐级收起', async ({ page, request }) => {
    const email = uniqueEmail('island');
    await registerAccount(request, {
      email,
      username: uniqueUsername('island'),
      password: DEFAULT_PASSWORD,
    });
    await loginViaUI(page, email, DEFAULT_PASSWORD);
    // 岛只存在于桌面壳页面，应用内不再渲染
    await page.goto('/island');

    const island = page.getByTestId('dynamic-island');
    await expect(island).toBeVisible();
    const sizeOf = async () => {
      const box = await island.boundingBox();
      return `${Math.round(box?.width ?? 0)}x${Math.round(box?.height ?? 0)}`;
    };

    // idle 态是 420×48 的胶囊：左侧常驻时钟，中间是此刻的事项，右侧是天气。
    // 首次出现时会从一个 iPhone 胶囊的大小舒展开来，所以尺寸要等形变结束后再核对
    await expect.poll(sizeOf).toBe('420x48');
    // 待机态常驻时钟，任何时刻都应显示 HH:mm。
    // 数字翻动组件会为每个字符渲染占位与动效副本，只有 .sr-only 那一份是干净的文本
    const clock = page.getByTestId('island-clock');
    await expect(clock.locator('.sr-only')).toHaveText(/^\d{2}:\d{2}$/);
    await expect(clock).toBeVisible();

    // 悬停：多出日期、出行建议与今日进度；移开后回落为待机胶囊
    const idleBox = await island.boundingBox();
    await page.mouse.move((idleBox?.x ?? 0) + 210, (idleBox?.y ?? 0) + 20);
    await expect.poll(sizeOf).toBe('620x84');
    await page.mouse.move(1180, 680);
    await expect.poll(sizeOf).toBe('420x48');

    // 点击展开到 880×184：事项卡 + 接下来的任务
    await island.click();
    await expect(page.getByTestId('island-more')).toBeVisible();
    await expect.poll(sizeOf).toBe('880x184');

    // 更多 → 面板 940×440（三栏：任务 / 习惯与专注 / 时钟、天气与明日）
    await page.getByTestId('island-more').click();
    await expect(page.getByText('今日任务')).toBeVisible();
    await expect(page.getByText('明日')).toBeVisible();
    await expect
      .poll(async () => Math.round((await island.boundingBox())?.height ?? 0))
      .toBe(440);

    // 面板是主动点开的：鼠标移到岛外不应自动收起（输入任务时不会闪回）
    await page.mouse.move(1180, 680);
    await page.waitForTimeout(600);
    await expect(page.getByText('今日任务')).toBeVisible();
    await expect
      .poll(async () => Math.round((await island.boundingBox())?.height ?? 0))
      .toBe(440);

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
      .toBe(440);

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
    await expect.poll(sizeOf).toBe('420x48');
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

      await page.goto('/island');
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
