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
    // MCP server 自带独立依赖目录，不能进根 ESLint 扫描
    "mcp/node_modules/**",
    // Playwright 产物（HTML 报告里是打包后的 JS，会刷出上千条无意义告警）
    "playwright-report/**",
    "test-results/**",
    // 桌面壳是独立 Electron 子工程（CommonJS + 自己的依赖），不按 Next 规则检查
    "desktop/**",
    // Android 工程的构建产物（Gradle 生成），不是手写代码
    "mobile/**/build/**",
  ]),

  // components/ 下是从 beUI 原样引入的组件源码（由 scripts/add-beui.mjs 维护），不修改其内部实现。
  // 上游的写法不满足本项目针对 React 编译器的两条规则，只对这一个目录关闭它们。
  {
    files: ["components/**"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/preserve-manual-memoization": "off",
    },
  },
]);

export default eslintConfig;
