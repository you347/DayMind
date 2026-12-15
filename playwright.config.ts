import { defineConfig } from '@playwright/test';

const PORT = 3210;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * E2E 配置（C6）。
 *
 * - 默认复用本机已安装的浏览器，不下载 Playwright 自带二进制：
 *   Windows 用 Edge（`msedge`），其它平台退回 `chromium`；
 *   可用 `PW_CHANNEL=chrome|msedge|chromium` 覆盖（CI 里装 chromium 后设为 chromium）。
 * - 生产构建 + `next start` 跑在 3210，独立 PostgreSQL 测试库 daymind_e2e（不碰开发库）；
 * - fullyParallel=false / workers=1：所有用例共享一个 server 与一份数据库，
 *   用例之间靠“每个用例独立邮箱”隔离，而不是并行。
 */
const CHANNEL =
  process.env.PW_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium');

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],

  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',

  use: {
    baseURL: BASE_URL,
    channel: CHANNEL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },

  webServer: {
    // 先重置测试库并迁移，再启动生产服务；构建由 npm run e2e 前置完成
    command: 'node e2e/prepare-db.mjs && npx next start -H 127.0.0.1 -p 3210',
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: 'postgresql://daymind:daymind@127.0.0.1:5432/daymind_e2e?schema=public',
      // 使用 db 1，避免与本地开发（db 0）的限流计数互相干扰
      REDIS_URL: 'redis://127.0.0.1:6379/1',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '2525',
      SMTP_SECURE: 'false',
      SMTP_USER: 'e2e',
      SMTP_PASS: 'e2e',
      SMTP_FROM: 'DayMind <e2e@example.com>',
      AUTH_SECRET: 'e2e-secret',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
