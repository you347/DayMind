import { expect, test } from '@playwright/test';
import { request as playwrightRequest } from '@playwright/test';
import {
  DEFAULT_PASSWORD,
  loginViaUI,
  registerAccount,
  uniqueEmail,
  uniqueUsername,
} from './support/accounts';

/** 本地时区的 YYYY-MM-DD（offsetDays 为负表示过去） */
function localDateKey(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

test.describe('全局搜索', () => {
  test('搜索接口按关键词返回任务与日记，命令面板可搜索并跳转到那一天的日记', async ({
    page,
    request,
  }) => {
    const email = uniqueEmail('search');
    await registerAccount(request, {
      email,
      username: uniqueUsername('search'),
      password: DEFAULT_PASSWORD,
    });
    await loginViaUI(page, email, DEFAULT_PASSWORD);

    // 每个用例一个独占的关键词，避免被同一测试库里其它账号以外的数据干扰判断
    const marker = `搜索验证${Date.now()}`;
    const journalDate = localDateKey(-3);
    // 正文要足够长：片段只截取命中位置前后各 28 个字，正文太短时片段就等于全文
    const journalContent = `清晨整理了收件箱，核对了本周的预算表格，又把桌面上散落的便签归档。上午完成了${marker}的第一部分，下午继续推进剩余内容。傍晚散步时顺路去了超市，买齐了接下来两天要用的蔬菜和水果，回来看了三十页书。`;

    const createdTask = await request.post('/api/tasks', {
      data: {
        title: `${marker}任务`,
        date: localDateKey(1),
        time: '10:00',
        desc: '',
        priority: 'medium',
      },
    });
    expect(createdTask.status()).toBe(200);
    const savedJournal = await request.put('/api/journal', {
      data: { date: journalDate, content: journalContent },
    });
    expect(savedJournal.status()).toBe(200);

    // 接口：同一个关键词同时命中任务与日记；日记只返回命中片段，不返回全文
    const response = await request.get(`/api/search?q=${encodeURIComponent(marker)}`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.data.tasks.map((task: { title: string }) => task.title)).toEqual([`${marker}任务`]);
    expect(body.data.habits).toEqual([]);
    expect(body.data.goals).toEqual([]);
    expect(body.data.journal).toHaveLength(1);
    expect(body.data.journal[0].date).toBe(journalDate);
    const snippet: string = body.data.journal[0].snippet;
    expect(snippet).toContain(marker);
    expect(snippet.length).toBeLessThan(journalContent.length);
    // 离命中位置很远的内容不会出现在片段里
    expect(snippet).not.toContain('三十页书');

    // 接口：空白、超长关键词一律拒绝；关键词里的通配符不会被当作匹配所有内容
    expect((await request.get('/api/search?q=%20%20%20')).status()).toBe(400);
    expect((await request.get(`/api/search?q=${'a'.repeat(51)}`)).status()).toBe(400);
    const wildcard = await request.get('/api/search?q=%25%25%25');
    expect(wildcard.status()).toBe(400);

    // 接口：未登录不能搜索
    const anonymous = await playwrightRequest.newContext({
      baseURL: test.info().project.use.baseURL,
    });
    try {
      const denied = await anonymous.get(`/api/search?q=${encodeURIComponent(marker)}`);
      expect(denied.status()).toBe(401);
    } finally {
      await anonymous.dispose();
    }

    // 面板：Ctrl+K 打开，输入关键词后列出任务与日记两类结果
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: '命令面板' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('搜索任务或命令').fill(marker);
    await expect(dialog.getByText(`${marker}任务`, { exact: true })).toBeVisible();
    const journalItem = dialog.getByText(journalDate, { exact: true });
    await expect(journalItem).toBeVisible();

    // 选择日记结果：面板关闭，切到日记视图并直接打开那一天
    await journalItem.click();
    await expect(dialog).toBeHidden();
    const [, month, day] = journalDate.split('-').map(Number);
    await expect(page.getByText(`${month}月${day}日`, { exact: true })).toBeVisible();
    await expect(page.locator('textarea')).toHaveValue(journalContent);

    // 日记视图已经打开时，再次通过面板跳到另一天也能切换
    const otherDate = localDateKey(-5);
    const otherContent = `另一天的日记也提到了${marker}。`;
    expect(
      (await request.put('/api/journal', { data: { date: otherDate, content: otherContent } })).status(),
    ).toBe(200);

    await page.keyboard.press('Control+k');
    await dialog.getByLabel('搜索任务或命令').fill(marker);
    await dialog.getByText(otherDate, { exact: true }).click();
    await expect(dialog).toBeHidden();
    const [, otherMonth, otherDay] = otherDate.split('-').map(Number);
    await expect(page.getByText(`${otherMonth}月${otherDay}日`, { exact: true })).toBeVisible();
    await expect(page.locator('textarea')).toHaveValue(otherContent);
  });
});
