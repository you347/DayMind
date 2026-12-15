#!/usr/bin/env node
/**
 * 按 beUI 注册表把组件源码拷进项目（源码拷贝模式，没有 beui 运行时包）。
 *
 * 用法：
 *   node scripts/add-beui.mjs --from <beUI 本地目录> <slug> [slug...]
 *   node scripts/add-beui.mjs --from <beUI 本地目录> slug-a slug-b --force   # 覆盖已有文件
 *
 * 规则（与 beUI 的 AGENTS.md 一致）：
 * 1. 以 registry.json 为准，只拷贝条目 files 里列出的文件，不自行推断还缺什么；
 * 2. `@components/...` → <项目根>/components/...，`@lib/...` → <项目根>/lib/...（`@` 即项目根）；
 * 3. 结尾列出条目声明、但 package.json 里还没有的 npm 依赖；
 * 4. 主题令牌不拷贝 theme.css：DayMind 的 Aurora 令牌与 beUI 的 --accent 等同名，
 *    直接引入会互相覆盖，已手工合并进 app/beui-theme.css。
 *
 * 已存在的文件默认跳过，避免静默覆盖本地改动；确认要回到上游版本时再加 --force。
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = process.cwd();

function parseArgs(argv) {
  const options = { from: null, force: false, slugs: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--from') {
      options.from = argv[index + 1];
      index += 1;
    } else if (arg === '--force') {
      options.force = true;
    } else {
      options.slugs.push(arg);
    }
  }
  return options;
}

function readJson(file, label) {
  if (!existsSync(file)) {
    console.error(`[beui] 找不到 ${label}：${file}`);
    process.exit(2);
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}

function main() {
  const { from, force, slugs } = parseArgs(process.argv.slice(2));
  if (!from || slugs.length === 0) {
    console.error('用法：node scripts/add-beui.mjs --from <beUI 本地目录> <slug> [slug...] [--force]');
    process.exit(2);
  }

  const registry = readJson(join(from, 'registry.json'), 'registry.json');
  const items = Array.isArray(registry) ? registry : registry.items ?? [];
  const sourceRoot = join(from, 'ui-components-main');
  const pkg = readJson(join(ROOT, 'package.json'), 'package.json');
  const installed = new Set(Object.keys(pkg.dependencies ?? {}));

  const missingDeps = new Map();
  const themeDeps = new Set();
  let copied = 0;
  let skipped = 0;

  for (const slug of slugs) {
    const entry = items.find((item) => item.name === slug);
    if (!entry) {
      console.error(`[beui] 注册表里没有 slug「${slug}」，请用 manifest.csv 里的名称`);
      process.exit(1);
    }

    console.log(`\n# ${slug}（${entry.type}）`);
    for (const file of entry.files ?? []) {
      const source = join(sourceRoot, file.path);
      if (!existsSync(source)) {
        console.error(`[beui] 源文件缺失：${file.path}`);
        process.exit(1);
      }
      // 注册表的 target 形如 `@components/motion/x.tsx`、`@lib/ease.ts`（`@` 即项目根）
      const target = file.target.replace(/^@/, '');
      if (existsSync(target) && !force) {
        skipped += 1;
        console.log(`  跳过（已存在）${target}`);
        continue;
      }
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, readFileSync(source));
      copied += 1;
      console.log(`  拷贝 ${target}`);
    }

    for (const dependency of entry.dependencies ?? []) {
      if (!installed.has(dependency)) {
        missingDeps.set(dependency, [...(missingDeps.get(dependency) ?? []), slug]);
      }
    }
    for (const dependency of entry.registryDependencies ?? []) {
      themeDeps.add(dependency);
    }
  }

  console.log(`\n[beui] 拷贝 ${copied} 个文件，跳过 ${skipped} 个`);
  if (themeDeps.size > 0) {
    console.log('[beui] 主题依赖已合并到 app/beui-theme.css，无需单独引入 theme.css');
  }
  if (missingDeps.size > 0) {
    console.warn('[beui] 以下 npm 依赖尚未安装：');
    for (const [dependency, usedBy] of missingDeps) {
      console.warn(`  - ${dependency}（${usedBy.join(', ')}）`);
    }
    process.exitCode = 1;
  }
}

main();
