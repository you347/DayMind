import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { DEFAULT_PASSWORD, loginViaUI, registerAccount, uniqueEmail } from './support/accounts';

interface ExportPayload {
  tasks?: unknown;
  account?: { email?: string };
}

test.describe('数据导出主链路', () => {
  test('设置页导出全部数据，下载文件包含 tasks 与 account.email', async ({ page, request }) => {
    const email = uniqueEmail('export');
    await registerAccount(request, { email, password: DEFAULT_PASSWORD });
    await loginViaUI(page, email, DEFAULT_PASSWORD);

    await page.getByRole('button', { name: '系统设置', exact: true }).click();

    const exportButton = page.getByRole('button', { name: '导出全部数据', exact: true });
    await expect(exportButton).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      exportButton.click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/^daymind-backup-\d{4}-\d{2}-\d{2}\.json$/);

    const filePath = await download.path();
    if (!filePath) throw new Error('导出文件没有落盘，无法校验内容');

    const payload = JSON.parse(await readFile(filePath, 'utf8')) as ExportPayload;

    expect(Array.isArray(payload.tasks)).toBe(true);
    expect(payload.account?.email).toBe(email);
  });
});
