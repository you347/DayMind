import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { DEFAULT_PASSWORD, loginViaUI, registerAccount, uniqueEmail } from './support/accounts';

/**
 * 首屏脚本体积门（C7 的补充口径）。
 *
 * `check:bundle` 统计的是 `.next/static` 下**全部** JS——代码分割会让总量上涨，
 * 所以它只能当“总量兜底”，不代表用户真正下载了多少。
 * 这里用真实浏览器拿到该路由首屏实际请求的脚本清单，再按 URL 取回内容、
 * 统一用 gzip 归一化后求和——与 bundle 门同一口径，可以互相比较。
 *
 * 为什么不用 PerformanceResourceTiming / request.sizes()：
 * Chromium 对部分资源返回 0 或 -1（缓存命中、连接复用），会让总量凭空少一大截。
 *
 * baseline 存在 bundle-budget.json 的 firstLoad 字段，单位 KB。
 */
interface Budget {
  firstLoad?: { login?: number; home?: number };
}

const TOLERANCE = 0.1;
const budget: Budget = JSON.parse(
  readFileSync(resolve(process.cwd(), 'bundle-budget.json'), 'utf8'),
);

/** 当前文档已经请求过的脚本 URL（同一 URL 只算一次） */
async function loadedScriptUrls(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(
      new Set(
        performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((name) => name.endsWith('.js')),
      ),
    ),
  );
}

async function scriptWeight(
  page: Page,
  request: APIRequestContext,
): Promise<{ count: number; kb: number; urls: string[] }> {
  const urls = await loadedScriptUrls(page);
  let bytes = 0;

  for (const url of urls) {
    const response = await request.get(url);
    if (!response.ok()) {
      throw new Error(`取脚本失败：${url} → ${response.status()}`);
    }
    bytes += gzipSync(await response.body()).length;
  }

  return { count: urls.length, kb: Math.round((bytes / 1024) * 10) / 10, urls };
}

function expectWithinBudget(label: string, actual: number, baseline: number | undefined): void {
  if (baseline === undefined) {
    throw new Error(
      `bundle-budget.json 缺少 firstLoad.${label}，请先运行一次 npm run e2e 读取实测值（当前实测 ${actual} KB）`,
    );
  }
  const limit = Math.round(baseline * (1 + TOLERANCE) * 10) / 10;
  console.log(`[perf] ${label}: ${actual} KB / baseline ${baseline} KB / 上限 ${limit} KB`);
  expect(actual, `${label} 首屏脚本 ${actual} KB 超出上限 ${limit} KB`).toBeLessThanOrEqual(limit);
}

test.describe('首屏脚本体积', () => {
  test('登录页首屏脚本在预算内', async ({ page, request }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    const { count, kb } = await scriptWeight(page, request);
    expect(count, '登录页应当加载脚本').toBeGreaterThan(0);
    expectWithinBudget('login', kb, budget.firstLoad?.login);
  });

  test('首页首屏脚本在预算内，且设置视图按需加载', async ({ page, request }) => {
    const email = uniqueEmail('perf');
    await registerAccount(request, { email, password: DEFAULT_PASSWORD });

    await loginViaUI(page, email, DEFAULT_PASSWORD);
    await expect(page.getByText('今日计划').first()).toBeVisible();
    await page.waitForLoadState('networkidle');

    const home = await scriptWeight(page, request);
    expect(home.count, '首页应当加载脚本').toBeGreaterThan(0);
    expectWithinBudget('home', home.kb, budget.firstLoad?.home);

    // 懒加载验证：首屏没有设置视图分块，点击后才追加请求。
    // 生产构建是哈希文件名，不能靠文件名猜组件，只能比较脚本数量。
    await page.locator('aside').getByRole('button', { name: '系统设置' }).click();
    await expect(page.getByRole('heading', { name: '系统设置' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    const after = await loadedScriptUrls(page);
    expect(after.length, '打开设置视图应触发至少一个懒加载分块').toBeGreaterThan(home.count);
  });
});
