#!/usr/bin/env node
/**
 * 体积预算门（总量口径）：统计 .next/static 下所有 JS 的 gzip 体积，
 * 与 bundle-budget.json 的 baseline 比较，超出容差则失败。
 *
 * 注意口径：代码分割会让「全部 chunk 之和」上涨，所以这个门只防总量失控，
 * 不代表用户首屏下载量。首屏脚本体积由 e2e/performance.spec.ts 用真实浏览器测量。
 *
 * 用法：
 *   node scripts/check-bundle-budget.mjs            # 校验
 *   node scripts/check-bundle-budget.mjs --update   # 写入新 baseline（保留 firstLoad 字段）
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = process.cwd();
const STATIC_DIR = join(ROOT, '.next', 'static');
const BUDGET_FILE = join(ROOT, 'bundle-budget.json');
const TOLERANCE = 0.1;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function measure() {
  if (!existsSync(STATIC_DIR)) {
    console.error('[bundle] 找不到 .next/static，请先运行 npm run build');
    process.exit(2);
  }
  const files = walk(STATIC_DIR);
  let raw = 0;
  let gzip = 0;
  for (const file of files) {
    const buffer = readFileSync(file);
    raw += buffer.length;
    gzip += gzipSync(buffer).length;
  }
  return { files: files.length, rawKB: +(raw / 1024).toFixed(1), gzipKB: +(gzip / 1024).toFixed(1) };
}

const current = measure();
const shouldUpdate = process.argv.includes('--update');

if (shouldUpdate) {
  // firstLoad 由 E2E 实测维护，--update 不能把它清掉
  const previous = existsSync(BUDGET_FILE)
    ? JSON.parse(readFileSync(BUDGET_FILE, 'utf8'))
    : {};
  writeFileSync(
    BUDGET_FILE,
    `${JSON.stringify({ ...previous, gzipKB: current.gzipKB, rawKB: current.rawKB, updatedAt: new Date().toISOString() }, null, 2)}\n`,
  );
  console.log(`[bundle] baseline 已更新：gzip ${current.gzipKB} KB / raw ${current.rawKB} KB`);
  process.exit(0);
}

if (!existsSync(BUDGET_FILE)) {
  console.error('[bundle] 缺少 bundle-budget.json，先运行 node scripts/check-bundle-budget.mjs --update');
  process.exit(2);
}

const baseline = JSON.parse(readFileSync(BUDGET_FILE, 'utf8'));
const limit = +(baseline.gzipKB * (1 + TOLERANCE)).toFixed(1);
const delta = +(current.gzipKB - baseline.gzipKB).toFixed(1);

console.log(
  `[bundle] 当前 gzip ${current.gzipKB} KB（${current.files} 文件） / baseline ${baseline.gzipKB} KB / 上限 ${limit} KB / 变化 ${delta >= 0 ? '+' : ''}${delta} KB`,
);

if (current.gzipKB > limit) {
  console.error(`[bundle] 超出预算 ${(current.gzipKB - limit).toFixed(1)} KB，请做代码分割或更新 baseline`);
  process.exit(1);
}

console.log('[bundle] OK');
