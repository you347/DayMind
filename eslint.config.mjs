import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Playwright 产物（HTML 报告里是打包后的 JS，会刷出上千条无意义告警）
    "playwright-report/**",
    "test-results/**",
    // 桌面壳是独立 Electron 子工程（CommonJS + 自己的依赖），不按 Next 规则检查
    "desktop/**",
  ]),
]);

export default eslintConfig;
