#!/usr/bin/env node
/**
 * 打包桌面安装包前的准备：
 * 1. 把 .next/static 与 public 并进 standalone 产物（Next 不会自动复制）；
 * 2. 用 SQLite 专用 schema（prisma/sqlite）生成已应用全部迁移的空数据库作为首次启动模板；
 *    主项目开发/部署仍使用 PostgreSQL（prisma/schema.prisma），本脚本只服务桌面安装包链路；
 * 3. 校验 Prisma 查询引擎确实被追踪进 standalone；
 * 4. 组装 build/desktop-payload：electron-builder 会过滤拷贝源根部的 node_modules，
 *    因此把服务放在子目录 app/ 下再整体作为 extraResources。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const standalone = path.join(root, '.next', 'standalone');
const buildDir = path.join(root, 'build');
const payloadDir = path.join(buildDir, 'desktop-payload');
const payloadApp = path.join(payloadDir, 'app');
const templateDb = path.join(buildDir, 'daymind-template.db');
const sqliteSchema = path.join(root, 'prisma', 'sqlite', 'schema.prisma');

function copyDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

if (!fs.existsSync(path.join(standalone, 'server.js'))) {
  console.error('[prepare] 缺少 .next/standalone，请先 npm run build');
  process.exit(1);
}

copyDir(path.join(root, '.next', 'static'), path.join(standalone, '.next', 'static'));
copyDir(path.join(root, 'public'), path.join(standalone, 'public'));
console.log('[prepare] 已复制 static 与 public 到 standalone');

fs.mkdirSync(buildDir, { recursive: true });
fs.rmSync(templateDb, { force: true });
execFileSync('npx', ['prisma', 'migrate', 'deploy', '--schema', sqliteSchema], {
  cwd: root,
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    DATABASE_URL: `file:${templateDb.replace(/\\/g, '/')}`,
  },
});
console.log(`[prepare] SQLite 模板库已生成：${templateDb}`);

const engineDir = path.join(standalone, 'node_modules', '.prisma', 'client');
const engines = fs.existsSync(engineDir)
  ? fs.readdirSync(engineDir).filter((name) => name.endsWith('.node'))
  : [];
if (engines.length === 0) {
  console.error('[prepare] standalone 中没有 Prisma 查询引擎，打包后数据库会不可用');
  process.exit(1);
}
console.log(`[prepare] Prisma 引擎：${engines.join(', ')}`);

fs.rmSync(payloadDir, { recursive: true, force: true });
copyDir(standalone, payloadApp);
// Next 会把构建机的 .env 一并复制进 standalone；安装包内环境由启动器注入，这里清掉避免串库
for (const name of fs.readdirSync(payloadApp)) {
  if (name === '.env' || name.startsWith('.env.')) {
    fs.rmSync(path.join(payloadApp, name), { force: true });
  }
}
fs.mkdirSync(path.join(payloadDir, 'template'), { recursive: true });
fs.copyFileSync(templateDb, path.join(payloadDir, 'template', 'daymind.db'));
console.log(`[prepare] 打包载荷已组装：${payloadDir}`);