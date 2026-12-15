#!/usr/bin/env node
/**
 * 桌面安装包专用构建流程（SQLite 版）。
 *
 * 主项目开发/部署使用 PostgreSQL（prisma/schema.prisma），但 Electron 安装包是自包含的：
 * 内嵌 Next 服务通过 SQLite 模板库在用户目录落数据。这里在打包期间临时切换：
 *   1. 用 prisma/sqlite/schema.prisma 生成 SQLite Prisma Client；
 *   2. next build 构建 standalone（内含 SQLite Client）；
 *   3. prepare-desktop.mjs 用 SQLite 迁移生成模板库并组装 build/desktop-payload；
 *   4. electron-builder 打安装包（--no-installer 时跳过，仅准备载荷）；
 *   5. 无论成功失败，恢复 PostgreSQL Client 并重新构建主项目产物。
 *
 * 用法：
 *   npm run prepare:desktop   # 只生成 SQLite 载荷 + 模板库，不调用 electron-builder
 *   npm run dist:desktop      # 完整打包 Windows 安装包
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SKIP_INSTALLER = process.argv.includes('--no-installer');

function run(command, env = {}) {
  execSync(command, {
    cwd: process.cwd(),
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...env },
  });
}

// desktop/node_modules 下可能残留指向仓库根目录的自身符号链接（桌面依赖安装时生成），
// Turbopack 扫描到这种自引用会报 infinite loop，打包前先清理掉
const selfLink = path.join(process.cwd(), 'desktop', 'node_modules', 'daymind-agent');
try {
  if (fs.lstatSync(selfLink).isSymbolicLink()) {
    fs.unlinkSync(selfLink);
    console.log('[package-desktop] 已清理 desktop/node_modules/daymind-agent 符号链接');
  }
} catch {
  // 不存在时忽略
}

let failed = false;
try {
  console.log('[package-desktop] 1/3 生成 SQLite Prisma Client');
  run('npx prisma generate --schema prisma/sqlite/schema.prisma');

  console.log('[package-desktop] 2/3 构建桌面版 standalone（SQLite 数据源）');
  run('npx next build', { DATABASE_URL: 'file:./dev.db' });

  console.log('[package-desktop] 3/3 生成 SQLite 模板库并组装载荷');
  run('node scripts/prepare-desktop.mjs', { DATABASE_URL: 'file:./dev.db' });

  if (!SKIP_INSTALLER) {
    console.log('[package-desktop] electron-builder 打包安装包');
    run('npm --prefix desktop run dist');
  } else {
    console.log('[package-desktop] 已跳过 electron-builder（--no-installer）');
  }
} catch (error) {
  failed = true;
  console.error('[package-desktop] 打包失败：', error instanceof Error ? error.message : error);
} finally {
  // 恢复主项目：PostgreSQL Client + 正常 production build，避免后续 start:local 用到 SQLite 产物
  try {
    run('npx prisma generate');
    run('npx next build');
    console.log('[package-desktop] 已恢复 PostgreSQL 构建产物');
  } catch (error) {
    console.error('[package-desktop] 恢复 PostgreSQL 构建产物失败，请手动执行 npm run build：',
      error instanceof Error ? error.message : error);
    failed = true;
  }
}

if (failed) process.exit(1);
