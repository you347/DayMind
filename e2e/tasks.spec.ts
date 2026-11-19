import { expect, test } from '@playwright/test';
import { DEFAULT_PASSWORD, loginViaUI, registerAccount, uniqueEmail } from './support/accounts';

/** 本地时区的 YYYY-MM-DD，与页面 todayKey() 一致 */
function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

test.describe('任务主链路', () => {
  test('新建任务 → 列表出现 → 勾选完成 → 刷新后仍完成', async ({ page, request }) => {
    const email = uniqueEmail('task');
    await registerAccount(request, { email, password: DEFAULT_PASSWORD });
    await loginViaUI(page, email, DEFAULT_PASSWORD);

    const title = `E2E 任务 ${Date.now()}`;

    await page.getByRole('button', { name: '新建任务', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('任务名称', { exact: true }).fill(title);
    await dialog.getByLabel('日期', { exact: true }).fill(todayIso());
    await dialog.getByLabel('开始时间', { exact: true }).fill('08:15');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(title, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: `完成：${title}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `取消完成：${title}`, exact: true })).toBeVisible();

    // 刷新后仍保持完成态（服务端已落库）
    await page.reload();
    await expect(page.getByRole('button', { name: `取消完成：${title}`, exact: true })).toBeVisible();
  });
});
