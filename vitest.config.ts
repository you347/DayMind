import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

// resolve 是构建选项，写在顶层：别名与 tsconfig.json 的 paths 保持一致（`@/*` 指向项目根目录，
// app/api 下的路由通过它引用 lib）。
// test 是测试选项：
// - setupFiles 补齐 jsdom 缺少的方法；
// - exclude 在默认排除项之外再排除 .zwork/：那是工具的工作目录，
//   里面可能出现带 .test 后缀的临时文件，不是项目的测试；
// 其余沿用 vitest 默认值（node 环境，按文件注释切换 jsdom）。
export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'],
    exclude: [...configDefaults.exclude, '.zwork/**'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
});
