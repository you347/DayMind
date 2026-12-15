#!/usr/bin/env node
/**
 * E2E 数据库准备：重置 PostgreSQL 测试库（drop schema + 重新应用迁移）。
 *
 * 为什么放在 webServer 命令里而不是 globalSetup：
 * Playwright 会先启动 webServer（并等待 /api/health 就绪）再执行 globalSetup，
 * 而 /api/health 本身要查数据库；所以重置测试库作为启动服务的前置步骤，
 * globalSetup 只做健康校验。
 *
 * 安全限制：只允许操作库名包含 e2e 的数据库，避免误删开发库。
 *
 * 用法（由 playwright.config.ts 的 webServer.command 调用）：
 *   DATABASE_URL=postgresql://daymind:daymind@127.0.0.1:5432/daymind_e2e?schema=public \
 *     node e2e/prepare-db.mjs
 */
import { execSync } from 'node:child_process';

const DEFAULT_DATABASE_URL =
  'postgresql://daymind:daymind@127.0.0.1:5432/daymind_e2e?schema=public';
const databaseUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;

let databaseName;
try {
  databaseName = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ''));
} catch {
  console.error('[e2e] DATABASE_URL 不是合法的 Postgres 连接串');
  process.exit(1);
}

if (!/e2e/i.test(databaseName)) {
  console.error(`[e2e] 拒绝重置：目标库 "${databaseName}" 不含 e2e 标识，疑似开发/生产库`);
  process.exit(1);
}

const masked = databaseUrl.replace(/\/\/[^@]+@/, '//***@');
console.log(`[e2e] 重置测试库并应用迁移：${masked}`);

execSync('npx prisma migrate reset --force --skip-seed --skip-generate', {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: databaseUrl },
});
