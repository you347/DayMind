#!/usr/bin/env node
/**
 * 错误码契约门：所有路由/服务里用到的错误码必须登记在 lib/errors.ts 的 ERROR_CODES。
 *
 * 检查两类写法：
 *   fail(400, 'CODE', ...)
 *   new AppError('CODE', ...)
 *
 * 用法：node scripts/check-error-codes.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const REGISTRY = join(ROOT, 'lib', 'errors.ts');
const SCAN_DIRS = [join(ROOT, 'app', 'api'), join(ROOT, 'lib')];

function readRegistry() {
  const source = readFileSync(REGISTRY, 'utf8');
  const start = source.indexOf('ERROR_CODES');
  if (start === -1) throw new Error('lib/errors.ts 中找不到 ERROR_CODES');

  const body = source.slice(start);
  const codes = new Set();
  for (const match of body.matchAll(/^\s{2}([A-Z][A-Z0-9_]*):\s*\{/gm)) {
    codes.add(match[1]);
  }
  return codes;
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, out);
    else if (full.endsWith('.ts') || full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const registry = readRegistry();
if (registry.size === 0) {
  console.error('[errors] ERROR_CODES 解析为空，请检查 lib/errors.ts 结构');
  process.exit(2);
}

const files = SCAN_DIRS.flatMap((dir) => (statSync(dir).isDirectory() ? walk(dir) : [dir]));
const used = new Map(); // code -> [file]

for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const patterns = [/fail\(\s*\d{3}\s*,\s*'([A-Z][A-Z0-9_]*)'/g, /new AppError\(\s*'([A-Z][A-Z0-9_]*)'/g];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const code = match[1];
      if (!used.has(code)) used.set(code, []);
      used.get(code).push(file.replace(`${ROOT}\\`, '').replace(`${ROOT}/`, ''));
    }
  }
}

const unknown = [...used.keys()].filter((code) => !registry.has(code)).sort();
const unused = [...registry].filter((code) => !used.has(code)).sort();

console.log(`[errors] 注册 ${registry.size} 个，引用 ${used.size} 个`);

if (unused.length > 0) {
  console.log(`[errors] 未直接引用（可能是动态映射，允许）：${unused.join(', ')}`);
}

if (unknown.length > 0) {
  console.error('[errors] 未注册的错误码：');
  for (const code of unknown) {
    console.error(`  - ${code}  (${used.get(code).join(', ')})`);
  }
  process.exit(1);
}

console.log('[errors] OK');
