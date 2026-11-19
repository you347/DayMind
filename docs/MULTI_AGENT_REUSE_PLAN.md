# DayMind × eIsland 复用落地：多智能体任务卡编排

> 依据：`eIsland-main/docs/ARCHITECTURE_AND_REUSE_GUIDE.md`（1257 行，13 个模式）
> 对象：`daymind-agent`（Next.js 16 App Router + Prisma/SQLite + Zustand + Vitest）
> 目标：把指南里**对 Web 项目真正成立**的部分落地，而不是照搬 Electron 形态。

---

## 0. 先回答：复用了没有

**结论：有复用，但只集中在账号模块。指南的 13 个设计模式 + 2 项工程实践里：完整采用 2 项、部分采用 4 项、未采用 4 项、不适用 5 项。**

| 指南模式 | DayMind 现状 | 结论 |
| --- | --- | --- |
| **P1 组合根 + 构造函数注入** | `lib/auth/index.ts` 唯一装配 `createAuthService({ prisma, hash, verify, issueSession })`；`lib/auth/service.ts` 只依赖接口 | ✅ 已采用 |
| **P3 门面 + 订阅取消** | `lib/api.ts` 是前端唯一出口；`ReminderWatcher` 手写 add/removeEventListener，有清理但无统一契约 | 🟡 部分 |
| **P5 Zustand Slice 组合** | `app/store/useAppStore.ts` 单文件 **351 行**、约 30 个 action | ❌ 未采用 |
| **P6 状态渲染 + 代码分割** | `AppShell.tsx` **静态 import** 5 个视图，无 `next/dynamic` / `React.lazy` | ❌ 未采用 |
| **P10 一文件一职责** | `lib/auth/`、`lib/mail/` 已按此拆分；`TaskEditor` 473 行、`CalendarView` 376 行 | 🟡 部分 |
| **P11 流式 LLM 编排** | `app/api/chat/route.ts` 已实现 SSE + `AbortSignal` + JSON 文本协议（与指南结论一致，但不是本次复用） | ✅ 已具备 |
| **P13 安全边界** | CSP / scrypt / HMAC 验证码 / Origin 守卫 / 限流 / `no-store` 已有；缺统一错误分类与请求级审计 | 🟡 部分 |
| **P2 注册器 + 命名规范** | 24 个 Route Handler，**28 个错误码**直接写在 `fail(400, 'XXX')` 里，无集中注册表 | ❌ 未采用（需 Web 变体） |
| **第 9 章 测试策略** | 15 个文件 / 102 个单测；**无组件测试、无 E2E**；devDeps 无 testing-library / playwright | 🟡 部分 |
| **12.1 #10 非测试质量门** | CI 只有 lint / typecheck / test / build，无体积预算、无契约校验 | ❌ 未采用 |
| P4 UI 状态机 ↔ 窗口几何 | Web 无窗口几何 | ⛔ 不适用 |
| P7 广播式跨窗口同步 | 单窗口；Zustand 单一 store 已满足 | ⛔ 不适用 |
| P8 Worker 隔离 | 无阻塞主线程的监听 | ⛔ 不适用 |
| P9 原生三通道 | 无 Native 能力 | ⛔ 不适用 |
| P12 本地 HTTP 回调 | 无外部 CLI 联动 | ⛔ 不适用 |

**判断**：真正值得补的是 **P5 / P6 / P2 变体 / 第 9 章 / 12.1 #10**，外加 P13 缺的「统一错误 + 请求级可观测性」。
IPC、窗口状态机、原生插件、i18n 属于 Electron 特有或当前无需求，明确不做。

---

## 1. 本轮目标与边界

### 目标（按 ROI 排序）

1. **P5 Store 分片**：把 351 行单文件拆成 slice，消灭「改一个 action 要看整个文件」。
2. **P6 代码分割**：首屏只加载「今日计划」，其余 4 个视图按需加载。
3. **P2 变体：错误契约**：28 个错误码收敛到一个注册表，路由只允许引用常量。
4. **P13 补强：可观测性**：请求 ID 串起一次请求的日志，健康检查带版本/运行时长。
5. **第 9 章：组件测试 + E2E**：覆盖登录、任务编辑、提醒去重、导出。
6. **12.1 #10：质量门**：体积预算 + 错误码契约检查进 CI。

### 非目标

- 不引入 i18n（当前只有中文，新增 `next-intl` 收益低于维护成本）。
- 不做 ReAct 工具循环（AI 单轮出计划已够用，属产品功能而非架构复用）。
- 不改数据库结构、不改 API 路径与响应 envelope、不改现有交互。
- 不为了「像 eIsland」而引入 IPC/窗口/原生抽象。

### 硬约束（所有任务卡共用）

- 每个波次结束必须 `npm run lint && npm run typecheck && npm test && npm run build` 全绿。
- **禁止改 API 响应结构**：仍是 `{ ok, data }` / `{ ok:false, error:{ code, message } }`。
- **禁止改对外 action/selector 名**：`useAppStore` 的使用方零改动。
- 新依赖只能由 QA（A4）在 `package.json` 中统一添加，其它 agent 不得改 `package.json`。
- 任何跨所有权文件改动，先在协作频道说明，由 Architect 裁决。

---

## 2. 角色与协作协议

| 代号 | 角色 | 所有权（可写文件） | 职责 |
| --- | --- | --- | --- |
| **A1** | Architect / Lead | `docs/**`、`README.md`、`AGENTS.md` | 契约冻结、任务分派、代码评审、合并、最终回归 |
| **A2** | Backend | `lib/errors.ts`、`lib/observability.ts`、`lib/http.ts`、`app/api/**`、`scripts/check-*.mjs` | 错误契约、可观测性、契约质量门 |
| **A3** | Frontend | `app/store/**`、`app/components/AppShell.tsx`、`app/components/views/**` | Store 分片、代码分割 |
| **A4** | QA | `vitest.config.ts`、`app/**/__tests__/**`、`e2e/**`、`playwright.config.ts`、`package.json`、`.github/workflows/ci.yml` | 组件测试、E2E、依赖/脚本/CI 落盘 |

### 协作规则

1. **契约先行**：C0 未完成前，任何 agent 不得动业务代码。
2. **一个文件只有一个 owner**：需要改别人的文件时，发消息说明改动点，由 owner 执行。
   `package.json` 与 `.github/workflows/ci.yml` 只由 A4 落盘：其它 agent 在回报里给出**精确 diff 片段**，不要直接改。
3. **任务卡即任务单**：每张卡在共享任务列表里建一条（C0…C8），开始置 `in_progress`，完成置 `completed`，阻塞时保留 `in_progress` 并说明原因。
4. **交接格式**（每个 agent 完成后回报）：
   ```
   卡片：C3
   改动：lib/errors.ts(新增), app/api/tasks/route.ts, ...
   验证：lint ✅ / typecheck ✅ / test 102→108 ✅ / build ✅
   风险：AuthError 仍保留兼容别名，下一轮可删
   下一步建议：C4 可直接复用 toErrorResponse 的 requestId 字段
   ```
5. **合并顺序**：A1 按 C0 → (C1,C3) → (C2,C4) → (C5) → (C6,C7) → C8 的顺序验收；同一波次内先验收「不改公共契约」的卡。
6. **冲突升级**：同一文件被两张卡同时需要时，A1 决定串行，不允许并行硬改。

---

## 3. 波次与依赖图

```text
Wave 0   A1 ── C0 契约冻结（docs/ADR-0001 + CONTRACTS）
                   │
Wave 1   ┌─────────┼──────────────────────────┐
         A2 ─ C3 错误契约 ─→ C4 可观测性      │
         A3 ─ C1 Store 分片 ─→ C2 代码分割    │
         A4 ─ C5 组件测试                      │
                   │                          │
Wave 2   ┌─────────┴──────────┐               │
         A2 ─ C7 质量门脚本    A4 ─ C6 E2E ───┘
         A3 ─ 支援 C6 选择器/骨架
                   │
Wave 3   A1 ─ C8 文档与验收汇总 → 全量回归
```

- **并行度**：Wave 1 同时 3 个 agent；Wave 2 同时 2 个。
- **关键路径**：C0 → C3 → C4 → C7 → C8。
- **C2 依赖 C1**：代码分割后 `AppShell` 仍在，但视图 props 来自 store，先稳定 store 再动外壳。
- **C6 依赖 C1/C2/C5**：E2E 要跑在稳定的选择器与测试基座上。

---

## 4. 任务卡总表

| 卡 | 标题 | Owner | 依赖 | 预估 | 验收关键词 |
| --- | --- | --- | --- | --- | --- |
| C0 | 契约冻结与复用基线 | A1 | — | S | ADR + 契约表 + 错误码清单 |
| C1 | Store 拆分为 slice | A3 | C0 | M | 单文件 ≤120 行，行为不变 |
| C2 | 视图代码分割 | A3 | C1 | S | 首屏 JS 下降，切页有骨架 |
| C3 | 统一错误契约 | A2 | C0 | M | 28 码收敛，路由只引用常量 |
| C4 | 请求级可观测性 | A2 | C3 | S | requestId 串联日志 |
| C5 | 组件测试基座 | A4 | C0 | M | ≥12 用例，无网络 |
| C6 | Playwright E2E | A4 | C2,C5 | M | 登录→任务→刷新→导出 |
| C7 | 质量门进 CI | A2 | C4,C5 | S | 体积/错误码门可失败 |
| C8 | 文档与验收汇总 | A1 | 全部 | S | 文档与代码一致 |

预估：S ≤ 0.5 天，M = 1 天（按单人串行估算，多智能体并行后实际更短）。

---

## 5. 任务卡详情与提示词

> 每张卡的提示词都是**自包含**的：agent 看不到本次对话，必须把背景、文件、约束、验收写全。
> 直接复制 ` ```text ` 代码块内容作为该 agent 的 prompt。

### C0 · 契约冻结与复用基线（A1，串行）

| 字段 | 内容 |
| --- | --- |
| 目标 | 把「要复用哪些模式、错误码长什么样、文件归谁」写成可评审的契约，避免并行改造互相踩 |
| 产出 | `docs/ADR-0001-eisland-reuse.md`、`docs/CONTRACTS.md` |
| 依赖 | 无 |
| 验收 | 文档包含：模式采用/不采用理由、错误码表（按域分组）、API envelope、slice 边界、文件所有权、质量门命令 |

```text
你是 DayMind 项目的 Architect。项目位于 C:\Users\86188\Desktop\DayMind\daymind-agent，
技术栈 Next.js 16 App Router + React 19 + Zustand 5 + Prisma 6/SQLite + Vitest 3。

背景：我们参考 eIsland 的架构复用指南（C:\Users\86188\Desktop\eIsland-main\eIsland-main\docs\ARCHITECTURE_AND_REUSE_GUIDE.md）
做了账号体系，但只落地了 P1（组合根+DI）、P10（一文件一职责）、P13（安全边界）的一部分。
本轮要补齐 P5（Store 分片）、P6（代码分割）、P2 的 Web 变体（错误契约）、第 9 章（组件/E2E 测试）、12.1 #10（质量门）。

你的任务：只写文档，不改业务代码。

1. 读指南第 4 章（P1/P3/P5/P6/P10/P13）、第 9 章、12.1、13 章，以及项目现有代码：
   - app/store/useAppStore.ts（351 行，约 30 个 action）
   - app/components/AppShell.tsx（静态 import 5 个视图）
   - app/api/**/route.ts（24 个文件，28 个错误码散落在 fail(400, 'XXX') 中）
2. 产出 docs/ADR-0001-eisland-reuse.md：
   - 决策表：模式 / 采用 / 不采用 / 理由 / 落地位置
   - 本轮范围与非目标（明确不做 i18n、ReAct、IPC、原生）
   - 风险与回滚方式
3. 产出 docs/CONTRACTS.md：
   - API envelope（保持 { ok, data } / { ok:false, error:{ code, message } }）
   - 错误码注册表：按 AUTH / TASK / HABIT / FOCUS / MOOD / WEATHER / EXPORT / SYSTEM 分组，
     列出当前 28 个码 + HTTP 状态 + 语义；命名规则 <DOMAIN>_<REASON>
   - Store slice 边界：ui / auth / tasks / chat / preferences / focus / editor，
     每个 slice 的 state 与 action 清单（action 名不得改变）
   - 文件所有权矩阵（Architect / Backend / Frontend / QA）
   - 质量门命令：lint、typecheck、test、build、bundle budget、error-code check
4. 自检：文档里的每条命令都能在项目根目录直接执行（不确定就先跑一遍）。

约束：不要修改任何 .ts/.tsx/.json 业务文件；不要新增依赖。
完成后回报：新增文件路径、关键决策 3 条、发现的与现状不符之处。
```

---

### C1 · Store 拆分为 slice（A3）

| 字段 | 内容 |
| --- | --- |
| 目标 | 351 行单文件拆成 7 个 slice，对外 API 完全不变 |
| 文件 | 新增 `app/store/slices/*.ts`、`app/store/types.ts`；改写 `app/store/useAppStore.ts` |
| 依赖 | C0 |
| 验收 | `useAppStore.ts` ≤120 行；所有 `useAppStore(...)` 调用点零改动；102 个测试全绿；`isTaskOnDate`、`GREETING` 仍从原路径导出 |

```text
你是 DayMind 的 Frontend 工程师。项目：C:\Users\86188\Desktop\DayMind\daymind-agent，
Next.js 16 + React 19 + Zustand 5 + TypeScript strict。

现状：app/store/useAppStore.ts 是 351 行单文件，包含约 30 个 action：
bootstrap / logout / toggleTask / addTask / updateTask / deleteTask / addSubtask /
toggleSubtask / deleteSubtask / updatePreferences / setEnergy / applyMeta / startFocus /
stopFocus / openTaskEditor / closeTaskEditor / applyPlan / addMessage / replaceLastMessage /
setSending / setAccount / selectTask / setActiveView 等。

任务：按 eIsland 的 P5「Zustand Slice 组合」拆分，行为与对外 API 完全不变。

要求：
1. 新建 app/store/types.ts，放共享类型（AppState 的组合类型、TaskEditorState 等）。
2. 新建 app/store/slices/ 下 7 个文件：
   - uiSlice.ts（activeView / selectedTaskId / sending / ready / loadError / setActiveView / selectTask / setSending）
   - authSlice.ts（account / bootstrap / logout / setAccount）
   - taskSlice.ts（tasks + 所有任务/子任务 action + applyPlan）
   - chatSlice.ts（chatHistory / addMessage / replaceLastMessage / GREETING）
   - preferenceSlice.ts（preferences / energy / mood / updatePreferences / setEnergy / applyMeta / queuePreferenceSync）
   - focusSlice.ts（focus / startFocus / stopFocus）
   - editorSlice.ts（editor / openTaskEditor / closeTaskEditor）
3. useAppStore.ts 只做组合：
   export const useAppStore = create<AppState>()((set, get, store) => ({
     ...createUiSlice(set, get, store),
     ...createAuthSlice(set, get, store),
     ...
   }));
   并继续导出 isTaskOnDate、GREETING（从 chatSlice re-export），保证现有 import 路径不变。
4. 每个 slice 用 StateCreator<AppState, [], [], XxxSlice> 类型，禁止 any。
5. 不改任何 action 名、参数、返回值；不改乐观更新与回滚逻辑；不改 queuePreferenceSync 的 400ms 防抖。

验收（必须自己跑）：
- npx tsc --noEmit
- npm run lint
- npm test（102 个用例全绿）
- npm run build
- grep 确认 app/ 下没有直接 import 旧的内部变量名

约束：只改 app/store/**；不要动 package.json、不要动组件、不要改 api 客户端。
完成后回报：文件清单、useAppStore.ts 行数、测试结果、任何无法保持原样的地方。
```

---

### C2 · 视图代码分割（A3）

| 字段 | 内容 |
| --- | --- |
| 目标 | 首屏只加载 ChatView；日历/洞察/习惯/设置按需加载 |
| 文件 | `app/components/AppShell.tsx`、新增 `app/components/ViewSkeleton.tsx` |
| 依赖 | C1 |
| 验收 | `next build` 首屏 JS 相比改造前下降；切页先显示骨架且无布局跳动；4 个视图仍可正常编辑/勾选 |

```text
你是 DayMind 的 Frontend 工程师。项目：C:\Users\86188\Desktop\DayMind\daymind-agent。

现状：app/components/AppShell.tsx 顶部静态 import 了 5 个视图：
CalendarView / ChatView / HabitsView / InsightsView / SettingsView，
即使用户只看「今日计划」，其余 4 个视图的代码也会进首屏 bundle。

任务：按 eIsland 的 P6「状态模式渲染 + 分级代码分割」做懒加载。

要求：
1. ChatView 保持静态导入（首屏必需）。
2. CalendarView / InsightsView / HabitsView / SettingsView 改用 next/dynamic：
   const CalendarView = dynamic(() => import('./views/CalendarView'), { ssr: false, loading: () => <ViewSkeleton /> });
   注意：AppShell 是 'use client'，可以使用 ssr:false。
3. 新增 app/components/ViewSkeleton.tsx：固定高度的骨架块（不能造成布局跳动），
   带 role="status" 和 aria-label="正在加载视图"。
4. 懒加载组件的容器高度与原来一致（flex-1 h-full min-h-0），避免切换时页面抖动。
5. 不改任何视图组件的 props、不改 store。

验收（必须自己跑）：
- npm run build：记录改造前后 Route / 首屏 first-load JS 数值（从 build 输出抄下来写进回报）
- npx tsc --noEmit、npm run lint、npm test
- 手动/脚本确认：切到日历、洞察、习惯、设置都能渲染，任务编辑弹窗仍可打开

约束：只改 AppShell.tsx 和新增 ViewSkeleton.tsx；不要动 views/**、store/**、package.json。
完成后回报：前后 bundle 对比、4 个视图的自测结果、是否出现闪烁。
```

---

### C3 · 统一错误契约（A2）

| 字段 | 内容 |
| --- | --- |
| 目标 | 28 个错误码收敛到 `ERROR_CODES`，路由不再手写字符串；错误到 HTTP 的映射只有一处 |
| 文件 | 新增 `lib/errors.ts`；改 `lib/http.ts`、`lib/auth/errors.ts`、`lib/mail/index.ts`、`app/api/**/route.ts` |
| 依赖 | C0 |
| 验收 | `ERROR_CODES` 覆盖现有 28 个码；响应结构不变；新增路由若引用未注册码，`npm test` 或脚本能发现 |

```text
你是 DayMind 的 Backend 工程师。项目：C:\Users\86188\Desktop\DayMind\daymind-agent，
Next.js 16 Route Handlers + Zod 4 + Prisma 6。

现状问题：24 个路由文件里散落 28 个错误码，例如
  fail(400, 'INVALID_TASK', ...) / fail(404, 'HABIT_NOT_FOUND', ...)
错误码没有唯一出处，新增路由容易拼错；AuthError / MailError 各自维护 status。

任务：按 eIsland 的 P2「注册器模式」做 Web 变体 —— 错误码注册表 + 统一转换器。

要求：
1. 新建 lib/errors.ts：
   - export const ERROR_CODES = { ... } as const，按域分组（AUTH/TASK/SUBTASK/HABIT/FOCUS/MOOD/WEATHER/EXPORT/SYSTEM），
     每个码映射 { status: number; message: string }，覆盖现有全部 28 个码（一个都不能少）。
   - export class AppError extends Error { code: keyof typeof ERROR_CODES; status; message; details? }
   - export function toErrorResponse(error: unknown, scope: string): NextResponse
     处理 AppError / ZodError / Prisma P2025（404）/ P2002（409）/ 未知（500），
     5xx 用 logApi 记录一次，响应仍是 { ok:false, error:{ code, message } }。
2. 让 AuthError、MailError 继承 AppError（或提供适配），保持现有抛错点不变。
3. 逐个迁移 app/api/**/route.ts：把 fail(400,'XXX',...) 换成抛 AppError 或 toErrorResponse；
   保留原有 HTTP 状态与 message 文案（可以先机械替换，再补语义）。
4. 前端 lib/api.ts 的 requestJson 增加 ApiError（带 code/status），保留现有 message 行为。

验收（必须自己跑）：
- 脚本对比：迁移前 28 个码在 ERROR_CODES 中全部存在（列出对照表）
- npm run lint / npx tsc --noEmit / npm test / npm run build
- 抽查 5 个接口的错误响应，结构与文案与改造前一致

约束：不改 API 路径、不改成功响应结构、不改数据库；package.json 不动。
完成后回报：错误码对照表、迁移文件数、5 个抽查结果、发现的重复码或语义冲突。
```

---

### C4 · 请求级可观测性（A2）

| 字段 | 内容 |
| --- | --- |
| 目标 | 一次请求的日志能用 requestId 串起来，包含 route、userId、status、duration |
| 文件 | 新增 `lib/observability.ts`；改 `lib/http.ts`、`app/api/chat/route.ts`、`app/api/tasks/route.ts`、`app/api/auth/login/route.ts`、`app/api/health/route.ts` |
| 依赖 | C3 |
| 验收 | 响应头有 `x-request-id`；一次请求至少 2 条日志共享该 ID；日志不含密码/授权码/令牌 |

```text
你是 DayMind 的 Backend 工程师。项目：C:\Users\86188\Desktop\DayMind\daymind-agent。

现状：lib/http.ts 的 logApi 只输出 ts/scope/level/event + 自定义字段；
chat 路由自己实现了一份 log；没有 requestId，无法把一次请求的多条日志关联起来。

任务：按 eIsland 的可观测性经验（12.1 #10、P13 配套），做轻量请求级日志。

要求：
1. 新建 lib/observability.ts：
   - createRequestLogger(scope: string, request: Request, extra?: { userId?: string })
     返回 { requestId, log(level, event, data?), finish(status, data?) }。
   - requestId 优先取请求头 x-request-id，否则 crypto.randomUUID()；
   - finish 输出 durationMs、status、route（new URL(request.url).pathname），并只输出一次；
   - 绝不记录 Authorization、Cookie、password、code、token 等字段（写一个 sanitize 白名单/黑名单）。
2. 在 lib/http.ts 增加 withRequestId(response, requestId)，统一写响应头 x-request-id。
3. 改造 4 个入口：chat（保留原有事件名）、tasks GET/POST、auth login、health；
   成功与失败都要 finish。
4. /api/health 增加 uptimeSec、version（从 package.json 读）、mailConfigured 已有则保留。

验收（必须自己跑）：
- npm run lint / npx tsc --noEmit / npm test / npm run build
- 起生产实例，curl 一次 /api/tasks，确认响应头 x-request-id 与两条日志的 requestId 一致
- grep 日志输出，确认没有泄露密码或 cookie

约束：不改业务逻辑、不改响应体；日志仍是单行 JSON。
完成后回报：示例日志两行、requestId 关联截图/文本、脱敏检查结果。
```

---

### C5 · 组件测试基座（A4）

| 字段 | 内容 |
| --- | --- |
| 目标 | 给关键交互补组件测试，不依赖真实网络与数据库 |
| 文件 | `package.json`（devDeps）、`app/components/__tests__/*.test.tsx` |
| 依赖 | C0 |
| 验收 | ≥12 个新用例；`npm test` 全绿；测试不发起真实 fetch |

```text
你是 DayMind 的 QA 工程师。项目：C:\Users\86188\Desktop\DayMind\daymind-agent，
Next.js 16 + React 19 + Vitest 3（当前只有 node 环境的纯函数测试，无组件测试）。

任务：搭组件测试基座，并覆盖 4 个高风险交互。

依赖（由你统一加，其它 agent 不改 package.json）：
- devDependencies: @testing-library/react、@testing-library/user-event、@testing-library/jest-dom、jsdom
- 在需要的测试文件顶部加 // @vitest-environment jsdom，不要改全局 vitest 配置（避免影响现有 node 测试）

覆盖范围（至少 12 个用例）：
1. app/components/__tests__/TaskEditor.test.tsx
   - 标题为空时保存给出错误、不调用 API
   - 预计时长/日期/时间正常提交，调用 updateTask 或 addTask
   - 子任务回车添加、点击勾选、删除
2. app/components/__tests__/AuthForm.test.tsx
   - 登录模式提交调用 loginAccount
   - 注册模式密码不足 8 位被拦截
   - 忘记密码：发送验证码→输入 6 位→提交调用 resetPassword
3. app/components/__tests__/AccountSection.test.tsx
   - 未验证时显示「验证邮箱」，发送验证码后出现输入框
   - 输入 6 位码确认后 setAccount 被调用
4. app/components/__tests__/ReminderWatcher.test.tsx
   - 同一任务同一 reminderAt 只提醒一次（localStorage 去重）
   - 超过 5 分钟窗口不补发

要求：
- 用 vi.mock('../../lib/api') 替换网络层；用 vi.useFakeTimers 控制轮询与时间。
- 每个测试清理 localStorage 与定时器；不依赖真实 Notification（用 stub）。
- 不修改被测组件的业务逻辑；如组件不可测（比如直接 window.location.assign），
  通过 mock 该 API 解决，不要为了测试改产品代码。

验收：npm test 全绿（原有 102 + 新增 ≥12）；npx tsc --noEmit；npm run lint。
完成后回报：新增用例清单、测试总数、遇到的可测性问题。
```

---

### C6 · Playwright E2E（A4）

| 字段 | 内容 |
| --- | --- |
| 目标 | 覆盖「注册 → 接管 → 新建任务 → 勾选 → 刷新 → 导出」与登录失败/找回密码 |
| 文件 | `package.json`、`playwright.config.ts`、`e2e/*.spec.ts`、`scripts/e2e-smtp-sink.mjs` |
| 依赖 | C2、C5 |
| 验收 | `npm run e2e` 本地绿；使用独立 `e2e.db`；失败时有截图/trace |

```text
你是 DayMind 的 QA 工程师。项目：C:\Users\86188\Desktop\DayMind\daymind-agent。

任务：加 Playwright E2E，覆盖账号与核心任务流。

基础设施：
1. devDependencies 加 @playwright/test；新增脚本 "e2e": "playwright test"。
2. playwright.config.ts：
   - webServer 用 `npm run start`（或 build+start），端口 3210，环境变量 DATABASE_URL=file:./e2e.db；
   - 启动前执行 prisma migrate deploy（可用 globalSetup）；
   - 失败保存 screenshot + trace。
3. 不要污染 prisma/dev.db：每次运行前删除 prisma/e2e.db 并重新迁移。

用例（至少 5 条）：
1. 未登录访问 / 自动跳 /login；注册新账号后进入首页，显示「今日计划」。
2. 新建任务（标题/时间）→ 列表出现 → 勾选完成 → reload 后仍是完成状态。
3. 登录失败（错误密码）显示「邮箱或密码不正确」，且不跳转。
4. 忘记密码：用本地 SMTP sink（scripts/e2e-smtp-sink.mjs，监听 2525，把邮件写入 .e2e-inbox.log）
   接收验证码 → 重置密码 → 新密码可登录、旧密码失败。
5. 导出：点击设置页「导出全部数据」，下载文件包含 tasks 与 account.email。

约束：
- 选择器优先用 role/label（现有组件已有 aria-label），不要用脆弱的 CSS 层级。
- 测试产生的文件（e2e.db、inbox 日志）加进 .gitignore。
- 不修改产品代码；若发现无法定位的元素，记录为「可访问性缺陷」，交给 A1 决定是否补 aria。

验收：npm run e2e 全绿；npx tsc --noEmit；npm run lint。
完成后回报：用例清单、运行耗时、发现的产品缺陷（不要自行修复）。
```

---

### C7 · 质量门进 CI（A2）

| 字段 | 内容 |
| --- | --- |
| 目标 | 体积预算与错误码契约成为 CI 硬门，防止退化 |
| 文件 | `scripts/check-bundle-budget.mjs`、`scripts/check-error-codes.mjs`、`bundle-budget.json`；`package.json` 与 CI 片段交给 A4 落盘 |
| 依赖 | C4、C5 |
| 验收 | 故意让体积超 10% / 写一个未注册错误码，CI 必须红 |

```text
你是 DayMind 的 Backend 工程师。项目：C:\Users\86188\Desktop\DayMind\daymind-agent。

任务：补两道「非测试」质量门（eIsland 12.1 #10）。

1. scripts/check-bundle-budget.mjs
   - 读取 .next/static/chunks/**/*.js，按 gzip 后大小汇总；
   - 与 bundle-budget.json 的 baseline 比较，超过 10% 退出码 1；
   - 支持 --update 写入新 baseline；
   - 输出人类可读的 before/after 表。
2. scripts/check-error-codes.mjs
   - 扫描 app/api/**/route.ts，提取 fail(<status>, '<CODE>' 与 new AppError('<CODE>'；
   - 校验每个 CODE 都在 lib/errors.ts 的 ERROR_CODES 中；
   - 输出未注册码清单，有则退出码 1。
3. 不要直接改 package.json 和 ci.yml；在回报里给出精确片段，由 QA（A4）落盘：
   package.json:
     "check:bundle": "node scripts/check-bundle-budget.mjs",
     "check:errors": "node scripts/check-error-codes.mjs"
   ci.yml（build 之后，顺序不能反）:
     - run: npm run check:errors
     - run: npm run check:bundle
4. 自己验证时直接跑 node scripts/check-bundle-budget.mjs 与 node scripts/check-error-codes.mjs。

验证（必须自己跑）：
- npm run build && node scripts/check-bundle-budget.mjs（应通过）
- 手动把 bundle-budget.json 的 baseline 改小 20%，确认脚本退出码 1，再改回。
- 在某路由临时写 fail(400,'NOT_REGISTERED','x')，确认 node scripts/check-error-codes.mjs 退出码 1，再撤销。

约束：不改业务代码；脚本只依赖 Node 内置模块（gzip 用 zlib）。
完成后回报：脚本输出样例、两次故意失败的退出码、CI 片段。
```

---

### C8 · 文档与验收汇总（A1，串行）

| 字段 | 内容 |
| --- | --- |
| 目标 | 让文档与代码一致，给出可复现的验收清单 |
| 文件 | `README.md`、`docs/ROADMAP.md`、`docs/ADR-0001-eisland-reuse.md` |
| 依赖 | C1–C7 |
| 验收 | 文档中的命令全部可执行；测试/构建数字与实际一致；无过时描述 |

```text
你是 DayMind 的 Architect。所有改造卡（C1–C7）已完成，需要收口。

任务：
1. 更新 README：
   - 目录结构补 app/store/slices、lib/errors.ts、lib/observability.ts、scripts/、e2e/
   - 「测试与构建」补 check:bundle / check:errors / e2e 命令与当前用例数
   - 「架构要点」补：错误码注册表、requestId 日志、按需加载视图
   - 删除与现状不符的描述（以代码与命令输出为准）
2. 更新 docs/ROADMAP.md：
   - 当前基线数字（模型/迁移/路由/测试文件与用例）与代码一致
   - 把 P5 的「可靠性、部署与体验增强」进度按实际完成项更新
3. 定稿 docs/ADR-0001-eisland-reuse.md：补「落地结果」一节，逐条标注 采用/未采用/原因。
4. 产出验收清单：在文档末尾列出 8 条命令与预期结果，逐条实际执行并记录输出摘要。

约束：只改文档；不改代码。任何与代码不符的地方以代码为准并在文档注明。
完成后回报：文档改动清单、8 条验收结果、仍存在的文档空白。
```

---

## 6. 合并与验收门

每个波次结束，A1 按以下顺序执行（全部通过才进入下一波）：

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run check:errors     # C3/C7 之后
npm run check:bundle     # C7 之后
npm run e2e              # C6 之后
```

**代码评审要点**

| 检查项 | 不通过的表现 |
| --- | --- |
| API 契约 | 响应多字段/少字段、错误码改名、HTTP 状态变化 |
| Store 契约 | action 改名、参数变化、乐观更新丢失回滚 |
| 依赖边界 | 视图直接 fetch、组件直接读 prisma、`@/` 与相对路径混用导致测试挂 |
| 日志脱敏 | 出现 password / code / token / authorization / cookie |
| 测试质量 | 只断言「不报错」、mock 掉了被测逻辑本身 |

---

## 7. 风险与回滚

| 风险 | 触发信号 | 处置 |
| --- | --- | --- |
| Store 拆分引入行为回归 | 102 个测试绿但手测勾选/回滚异常 | C1 单独回滚（store 目录整体还原），其余卡不受影响 |
| 代码分割导致切换闪烁 | 骨架高度与内容不一致 | 回退 C2 的 dynamic，保留 ViewSkeleton 供以后用 |
| 错误码迁移改变文案 | 前端提示与旧版不同 | 保留旧 message 文案；只改 code 来源，不改文案 |
| 组件测试拖慢 CI | `npm test` 时长翻倍 | 组件测试单独 scripts `test:ui`，CI 并行 job |
| E2E 不稳定 | 选择器超时 | 优先修 aria/role，不用 `waitForTimeout` 硬等 |
| 体积门误伤 | 正常迭代频繁红 | 允许 `--update` 提 baseline，但需在 PR 说明原因 |

**回滚粒度**：每张卡独立可回滚（文件所有权隔离），不要求整轮回退。

---

## 8. 启动清单（复制即用）

```text
1. 建共享任务：C0…C8 九条，写清 owner / 依赖 / 验收。
2. 启动 A1，执行 C0；C0 验收通过后再放行 Wave 1。
3. Wave 1 并行：
   - Agent(name="backend",  prompt=C3 → C4)
   - Agent(name="frontend", prompt=C1 → C2)
   - Agent(name="qa",       prompt=C5)
4. Wave 2：
   - Agent(name="qa",       prompt=C6, resume=qa)
   - Agent(name="backend",  prompt=C7, resume=backend)
5. Wave 3：Agent(name="architect", prompt=C8, resume=architect)
6. 每张卡完成即更新任务状态；跨文件需求走 SendMessage，不自行越界修改。
```

> 说明：本编排假设同一时间最多 4 个 agent 并行；若只能串行，按 C0 → C1 → C3 → C2 → C4 → C5 → C6 → C7 → C8 执行，关键路径不变。

---

## 9. 执行记录（2026-11-17）

4 个智能体按波次执行，C0–C8 全部完成。

| 卡 | 状态 | 实际结果 |
| --- | --- | --- |
| C0 | ✅ | 新增 `docs/ADR-0001-eisland-reuse.md`、`docs/CONTRACTS.md`；错误码注册表 46 个 |
| C1 | ✅ | 7 个 slice + `types.ts`；`useAppStore.ts` 351 → 29 行；102 个既有用例全绿 |
| C2 | ✅ | 4 个视图改 `next/dynamic` + `ViewSkeleton`；首屏 gzip 214.2 → 203.4 KB（-5.0%），脚本数 10 不变 |
| C3 | ✅ | `lib/errors.ts`（46 码）；24 个路由的 `fail()` 受 `ErrorCode` 类型约束，8 个路由显式迁移；`ApiError` 落到前端 |
| C4 | ✅ | `lib/observability.ts`；chat/tasks/login/health 四个入口接入；`x-request-id` 回写；Lead 修正了「错误码被当成验证码脱敏」的问题 |
| C5 | ✅ | 4 个组件测试文件 / 17 用例；总用例 102 → 119；未改产品代码 |
| C6 | ✅ | Playwright 6 条 E2E 全绿（`channel: chrome`，无需下载浏览器）；独立 `e2e.db` + 本地 SMTP sink |
| C7 | ✅ | `check:errors`、`check:bundle`；baseline 227.2 KB gzip；CI 增加两步 |
| C8 | ✅ | README / ROADMAP / 契约与执行记录对齐 |

### 验收命令与结果

```text
npm run lint          ✅ 0 error
npm run typecheck     ✅ 0 error
npm run check:errors  ✅ 46 注册 / 38 引用 / 0 未注册
npm test              ✅ 19 files / 123 passed
npm run build         ✅
npm run check:bundle  ✅ 227.2 KB / 上限 249.9 KB
npm run e2e           ✅ 8 passed（Edge）
```

### 遗留项处理结果（第二轮，2026-11-17 22:10）

| 原遗留 | 处理 |
| --- | --- |
| a11y：tab 缺 `aria-controls` / `role="tabpanel"` | 已补：tab 有 `id` + `aria-controls` + roving `tabindex`，面板有 `role="tabpanel"` + `aria-labelledby`（重置模式用 `aria-label`），并支持 ←/→ 切换 |
| a11y：表单错误未关联字段 | 已补：`FormError { message, field }`，出错字段带 `aria-invalid` + `aria-describedby="auth-error"` |
| a11y：提醒浮层语义弱 | 已改：容器 `role="group"`（含按钮不再整体作为 live region），文字部分 `role="status"` + `aria-atomic`；「5 分钟后」按钮补 `aria-label` 且包含可见文案 |
| a11y 回归 | 新增 4 条测试（AuthForm 3 + ReminderWatcher 1），`npm test` 119 → 123 |
| E2E 未进 CI | 已加 `e2e` job：`needs: ci`，装 chromium 后 `PW_CHANNEL=chromium npm run e2e`，失败上传报告 |
| 体积口径不清 | 拆成两道门：`check:bundle` 管总量；新增 `e2e/performance.spec.ts` 用真实浏览器测量首屏脚本（`bundle-budget.json` 的 `firstLoad`：login 150.4 / home 164.7 KB，±10%），并断言设置视图按需加载 |
| 浏览器不可下载 | 默认改为本机 Edge（`channel: 'msedge'`），`PW_CHANNEL` 可覆盖；CI 用 chromium |

### 经验

1. 契约先行确实减少了并行冲突：C1/C3 同时改不同域，零文件重叠。
2. 子代理对「脱敏字段」的理解会过度（把 `code` 全脱敏），Lead 必须在波次末尾做一次语义复核。
3. Playwright 在本机下载浏览器会被 SIGTERM；本机已有 Edge，`channel: 'msedge'` 直接可用（Chrome 亦可），这条应写进团队环境说明。
4. 体积指标一定要说清口径：`PerformanceResourceTiming.encodedBodySize` 与 `request.sizes()` 在缓存命中时会返回 0 / -1，最后改成“取资源 URL → 重新请求 → 统一 gzip”，结果才稳定可复现。
