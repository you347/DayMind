#!/usr/bin/env node
/**
 * E2E 数据库准备：删掉 prisma/e2e.db（含 journal/wal）后执行 migrate deploy。
 *
 * 为什么放在 webServer 命令里而不是 globalSetup：
 * Playwright 会先启动 webServer（并等待 /api/health 就绪）再执行 globalSetup，
 * 而 /api/health 本身要查数据库；如果在 globalSetup 里删库，
 * 既会与运行中的 SQLite 连接冲突，健康检查也永远等不到。
 * 因此删库 + 迁移作为启动服务的前置步骤，globalSetup 只做健康校验。
 *
 * 用法（由 playwright.config.ts 的 webServer.command 调用）：
 *   DATABASE_URL=file:./e2e.db node e2e/prepare-db.mjs
 */
import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const DB_FILES = [
  'prisma/e2e.db',
  'prisma/e2e.db-journal',
  'prisma/e2e.db-wal',
  'prisma/e2e.db-shm',
];

for (const file of DB_FILES) {
  const absolute = resolve(process.cwd(), file);
  if (existsSync(absolute)) rmSync(absolute, { force: true });
}

const databaseUrl = process.env.DATABASE_URL ?? 'file:./e2e.db';
console.log(`[e2e] 重建测试库并迁移：${databaseUrl}`);

execSync('npx prisma migrate deploy', {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: databaseUrl },
});
