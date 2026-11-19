# ADR-0001：复用 eIsland 架构指南的落地范围

- **状态**：Accepted
- **日期**：2026-11-17
- **决策者**：Architect（A1）
- **相关**：[多智能体复用落地编排](./MULTI_AGENT_REUSE_PLAN.md)、[接口与协作契约](./CONTRACTS.md)

## 背景

`eIsland` 的架构复用指南（1257 行、13 个设计模式）针对 Electron 三进程桌面应用。DayMind 是 Next.js 16 App Router 的 Web 应用，业务形态（单页应用 + Route Handlers + SQLite）与桌面挂件差异很大，**只能按模式迁移，不能按形态照搬**。

截至本 ADR，DayMind 已落地：

- **P1 组合根 + 依赖注入**：`lib/auth/index.ts` 是唯一装配 `createAuthService({ prisma, hash, verify, issueSession })` 的地方；
- **P10 一文件一职责**：`lib/auth/`、`lib/mail/` 已按域拆分；
- **P13 安全边界（部分）**：CSP、scrypt、HMAC 验证码、Origin/`Sec-Fetch-Site` 守卫、限流、`no-store`；
- **P11 流式 LLM**：SSE + `AbortSignal` + JSON 文本协议（与指南结论一致，但属既有实现）。

## 决策

本轮只做**对 Web 形态成立、且当前代码确有痛点**的 6 项：

| 编号 | 决策 | 对应指南 | 痛点证据 |
| --- | --- | --- | --- |
| D1 | Store 拆分为 7 个 slice，对外 API 不变 | P5 | `useAppStore.ts` 351 行、约 30 个 action |
| D2 | 4 个非首屏视图改为 `next/dynamic` | P6 | `AppShell.tsx` 静态 import 5 个视图 |
| D3 | 建立错误码注册表，路由不再手写字符串 | P2（Web 变体） | 45+ 个错误码散落在 24 个路由 |
| D4 | 请求级 requestId + 结构化日志 | 12.1 #10 / P13 补充 | 日志无关联 ID，排障靠时间猜 |
| D5 | 组件测试 + Playwright E2E | 第 9 章 | 只有 node 环境单测，UI 交互零覆盖 |
| D6 | 体积预算 + 错误码契约检查进 CI | 12.1 #10 | CI 只有 lint/typecheck/test/build |

### 明确不采用

| 模式 | 理由 |
| --- | --- |
| P4 UI 状态机 ↔ 窗口几何 | Web 无窗口几何；用 CSS 响应式已解决 |
| P7 广播式跨窗口同步 | 单窗口应用；Zustand 单 store 已是唯一真相 |
| P8 Worker 隔离 | 当前无阻塞主线程的长任务；AI 流式已在服务端 |
| P9 原生三通道 / P12 本地 HTTP 回调 | 无原生能力与外部 CLI 联动需求 |
| P2 的 IPC 通道命名 | 无 IPC；只迁移「一域一文件 + 注册表」思想 |
| i18n（第 9 章配套） | 产品只面向中文用户，新增依赖的维护成本高于收益 |
| ReAct 工具循环（P11 扩展） | 属产品功能，不是架构复用；当前单轮 JSON 计划够用 |

## 后果

**正面**

- 新增路由必须引用 `ERROR_CODES`，错误语义不再靠字符串约定；
- 首屏不再为 4 个未打开视图付下载/解析成本；
- 修改某个 action 只需打开对应 slice（目标 ≤120 行/文件）；
- CI 能在「体积膨胀」和「未注册错误码」进入主干前拦住；
- 登录、任务编辑、提醒去重、导出有自动化回归。

**负面 / 代价**

- Store 拆分带来一次性的 import/类型调整，需要全量回归；
- 组件测试与 E2E 增加 CI 时长（组件测试目标 < 30s，E2E 独立 job）；
- `next/dynamic` 会让首次切页出现骨架屏（用固定高度避免布局跳动）。

## 约束

1. 不改 API 路径、成功响应结构、HTTP 状态语义；
2. 不改 `useAppStore` 对外 action/selector 名；
3. 不新增数据库迁移；
4. 新依赖只由 QA（A4）落盘到 `package.json`；
5. 每张任务卡独立可回滚，不要求整轮回退。

## 回滚

| 决策 | 回滚方式 |
| --- | --- |
| D1 | 还原 `app/store/**` 到单文件版本（其余模块不受影响） |
| D2 | 把 `dynamic(...)` 改回静态 import，保留 `ViewSkeleton` |
| D3 | 保留 `AppError` 与 `toErrorResponse`，路由回退为直接 `fail(...)` |
| D4 | 删除 `lib/observability.ts` 调用点，日志退回 `logApi` |
| D5 | 移除 `__tests__/`、`e2e/` 与对应 scripts |
| D6 | 从 CI 移除两个 check 步骤 |
