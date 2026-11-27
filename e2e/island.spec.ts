import { expect, test } from '@playwright/test';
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
});
