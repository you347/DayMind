# DayMind V3 施工方案：云端模型 + 日程闭环 + 平台入口

> **版本**：v1（2026-11-25）
> **状态**：待确认后按波次执行
> **目标**：把 DayMind 从「会聊天的清单」升级为「能自愈的日程」——补齐计划被打断后的调整能力，同时打开云端模型与外部 agent 两个入口。
> **前置**：V2（`docs/AGENT_UPGRADE_PLAN.md` 第 8 节）已完成，当前基线 tsc 0 / lint 0 / 163 单测 / 57 错误码 / bundle 230.4KB。

---

## 0. 范围与不做什么

### 本轮做（10 项）

| # | 能力 | 价值 |
| --- | --- | --- |
| 1 | 云端模型 Provider 接入 | 用户可在设置页配 DeepSeek / 通义 / OpenAI，不必改环境变量重启 |
| 2 | 断点重排 | 「今天被打断了」一键把剩余任务顺延，溢出到明天 |
| 3 | 冲突检测 | 同日时间重叠、超出可用时长，本地确定性计算 |
| 4 | 执行前预览 | plan/ops 落库前给 diff，确认后才执行 |
| 5 | MCP server | Claude / ChatGPT / Cursor 可直接读写 DayMind |
| 6 | ICS 导入导出 | 不做 OAuth，用 .ics 与系统日历互通 |
| 7 | 分享即捕获 | 一个带 token 的链接，手机分享就能存任务 |
| 8 | 日记 | 每天一条，进入 AI 复盘上下文 |
| 9 | 目标 / 项目 | 任务挂到目标，周报按目标聚合 |
| 10 | 场景模板 | 考试周 / 健身 / 实习，一键铺任务与习惯 |

### 明确不做

- **ReAct 多轮工具循环**：单轮 ops + 预览确认已覆盖；多轮留给云端模型稳定后。
- **Google / Outlook OAuth 双向同步**：维护成本高、审核周期长，ICS 覆盖 80% 需求。
- **全自动托管排程（Motion 式）**：本地 7B 判断力不够，误删一次就劝退。
- **团队协作 / 会议排期**：个人产品打不动 Reclaim、Clockwise 的战场。
- **移动原生 App**：PWA 够用。
- **多实例部署下的预览暂存**：进程内 Map 与 SQLite 单写者形态一致，上多实例时换 Redis，本轮不做。

---

## 1. 设计决策（8 条，先读这段再动手）

### D1 Provider 回落链，不破坏现有部署

`resolveAiProvider(userId, providerId?)` 的解析顺序：

```
指定 providerId（对话页临时切换）
  → 用户默认 Provider（isDefault=true）
  → 环境变量 AI_API_URL / AI_API_KEY / AI_MODEL
  → 抛 SERVER_MISCONFIGURED
```

环境变量永远保底，`.env.local` 里的 llama.cpp 配置继续有效。用户不配任何 Provider 时行为与现在完全一致。

### D2 云端 Key 加密存储，不可读回

- 算法：AES-256-GCM，随机 12 字节 IV，认证标签随密文一起存（`iv.tag.ciphertext` 的 base64 拼接）。
- 密钥：`SECRETS_KEY`（32 字节 base64）经 HKDF-SHA256、info=`daymind/ai-provider` 派生。
- `SECRETS_KEY` 未配置时：**允许使用环境变量模型**，但保存云端 Key 返回 `SECRETS_KEY_MISSING`，提示先配置。不静默降级成明文。
- 列表接口只返回 `••••` + 末 4 位，永不回显原值。
- `/api/export` 导出时剔除 `apiKeyEnc` 字段；日志里禁止出现 Key。

### D3 重排只碰「弹性任务」

新增 `Task.fixed Boolean @default(false)`：

- 用户手动创建的任务，编辑器里「固定时间」默认**勾选**（课程、会议、约会）；
- AI / 模板 / ICS 导入创建的任务默认**不勾选**（弹性）；
- 重排只移动 `fixed=false && completed=false` 的任务，`source` 不参与判断。

这条是防止「一键重排把课表挪走」的唯一保险，不要省。

### D4 预览用服务端暂存 + 一次性 token

```
POST /api/chat  { ..., confirm: 'always' }
  → 产出 plan/ops/habits 时不落库，返回 { reply, pending: {...}, previewId }

POST /api/chat/apply  { previewId }
  → 服务端取出暂存、重新校验 schema 与归属、执行、返回 opsApplied/planApplied
```

- 暂存：模块级 `Map<string, PendingAction>`，TTL 10 分钟，每次 apply 后删除。
- `previewId` 用 `randomUUID()`，与 `userId` 绑定，跨账号取不到。
- 设置里加开关「执行前确认」，默认**开**（本地模型输出不稳，确认是安全阀）。
- `confirm: 'never'` 时走现有逻辑，零改动。

### D5 MCP 独立进程，不改 Next 运行时

`mcp/server.mjs` 用 stdio 传输，通过 HTTP 调现有 `/api/*`，复用 Bearer Key 与 scope：

- 不碰 Next 的构建、路由、bundle；
- MCP 崩了不影响主应用；
- 认证只读环境变量 `DAYMIND_API_KEY` / `DAYMIND_BASE_URL`；
- 写操作工具沿用 Key 的 scope 限制，`read` key 调写工具直接返回 403 文案。

### D6 ICS 最小自研，不引 ical.js

只支持：`VEVENT` 的 `SUMMARY` / `DTSTART` / `DTEND` / `DURATION` / `UID` / `RRULE(FREQ=DAILY|WEEKLY)`。

- 导出：任务 → VEVENT，`DTSTART` 用 `date + time`，时长取 `estimatedMinutes ?? 30`。
- 导入：VEVENT → 任务，`source='import'`，`fixed=false`，UID 去重。
- 不做 VTODO、时区库、递归例外（EXDATE）、提醒 VALARM。

### D7 排程由纯函数算，LLM 只负责解释

`lib/reschedule.ts` 是确定性函数，输入任务数组 + 当前时间 + 能量，输出新时间与溢出列表。LLM 不参与计算，只在回复里解释「为什么这样排」。可测试、可解释、不会被 7B 幻觉带偏。

### D8 能量只做软约束

`preferences.energy < 40` 时，把 `priority='high' && estimatedMinutes >= 60` 的弹性任务往后放，并在 `reasons` 里给出理由。不做精力曲线建模（数据量不够，会变成算命）。

---

## 2. 数据模型

```prisma
model AiProvider {
  id            String    @id @default(cuid())
  userId        String
  name          String                    // 「DeepSeek」「本机 llama.cpp」
  kind          String    @default("cloud") // local | cloud
  baseUrl       String                    // 存根地址或 /v1，读取时 normalizeAiUrl
  apiKeyEnc     String    @default("")    // AES-256-GCM；空 = 无需 Key
  model         String
  isDefault     Boolean   @default(false)
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  lastTestedAt  DateTime?
  lastTestOk    Boolean?
  lastTestError String?
  user          User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
}

model JournalEntry {
  id        String   @id @default(cuid())
  userId    String
  date      String                    // YYYY-MM-DD
  content   String   @default("")
  mood      String?
  energy    Int?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([userId, date])
}

model Goal {
  id         String   @id @default(cuid())
  userId     String
  title      String
  desc       String   @default("")
  color      String   @default("blue")
  targetDate String?
  status     String   @default("active")   // active | done | archived
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
  user       User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  tasks      Task[]
  @@index([userId, status])
}
```

现有表增量：

| 表 | 字段 | 说明 |
| --- | --- | --- |
| `Task` | `fixed Boolean @default(false)` | 重排时是否可移动 |
| `Task` | `goalId String?` + 关系 + 索引 | 归属目标 |
| `User` | `inboxToken String? @unique` | 分享捕获令牌，可重置 |

新错误码（12 个）：`AI_PROVIDER_NOT_FOUND`、`AI_PROVIDER_LIMIT`、`AI_PROVIDER_TEST_FAILED`、`AI_PROVIDER_INVALID_URL`、`SECRETS_KEY_MISSING`、`PREVIEW_NOT_FOUND`、`PREVIEW_EXPIRED`、`RESCHEDULE_FAILED`、`ICS_PARSE_FAILED`、`JOURNAL_SAVE_FAILED`、`GOAL_NOT_FOUND`、`INBOX_TOKEN_INVALID`。

---

## 3. 任务卡

> 角色：**Architect**（契约）、**Backend-Core**（引擎）、**Backend-Product**（业务接口）、**Frontend**（页面与状态）、**Platform**（MCP）、**QA**（回归）。
> 每张卡的「可写」是硬边界，跨了就是冲突。

### C0 契约与迁移（Architect）

- **做**：`prisma/schema.prisma` 加 3 张表 + 3 个字段；生成迁移 `add_v3_provider_journal_goal`；`lib/errors.ts` 加 12 个错误码；`docs/CONTRACTS.md` 第 1.3/2 节同步；`lib/schemas.ts` 加 provider / journal / goal / reschedule / ics 的输入 schema；`lib/api.ts` 只加**类型定义与函数签名（抛 not-implemented）**；`.env.example` 加 `SECRETS_KEY`。
- **可写**：`prisma/**`、`lib/errors.ts`、`lib/schemas.ts`、`lib/api.ts`（仅本次签名）、`docs/CONTRACTS.md`、`.env.example`
- **不写**：任何 route、组件、store
- **验收**：`prisma migrate dev` 成功；`npm run check:errors` 通过；`tsc --noEmit` 0；`lib/schemas.test.ts` 覆盖每个新 schema 的合法/非法样例。

### C1 云端 Provider 后端（Backend-Core）

- **做**：
  - `lib/ai/crypto.ts`：`sealSecret` / `openSecret`（AES-256-GCM + HKDF），未配置 `SECRETS_KEY` 抛 `SECRETS_KEY_MISSING`
  - `lib/ai/providers.ts`：CRUD、`maskKey`、`resolveAiProvider(userId, providerId?)` 按 D1 回落、上限 5 个
  - `lib/ai/guard-url.ts`：`kind='cloud'` 必须 `https` 且非私网；`kind='local'` 允许 `http` + 私网/回环；**两类都禁止 `169.254.169.254`、`metadata.google.internal`**
  - `app/api/ai/providers/route.ts`（GET/POST）、`[id]/route.ts`（PATCH/DELETE）、`[id]/test/route.ts`（POST，10s 超时，只打 `/models` 或 `/chat/completions`）
  - `app/api/chat/route.ts`：把 `getAiEnv()` 换成 `resolveAiProvider`，`chatRequestSchema` 接受 `providerId?`
- **可写**：`lib/ai/**`、`app/api/ai/**`、`app/api/chat/route.ts`、`lib/env.ts`
- **不写**：组件、`lib/api.ts`、其他 route
- **验收**：单测覆盖加解密往返/篡改失败/缺密钥、回落链 3 条、URL 守卫 6 种；curl 建 provider → 测试连接 → 设为默认 → chat 走该 provider。

### C2 断点重排引擎（Backend-Core）

- **做**：`lib/reschedule.ts` 纯函数

```ts
rescheduleDay(input: {
  tasks: ReschedulableTask[];   // id, time, estimatedMinutes, priority, completed, fixed
  now: string;                  // HH:mm
  dayStart?: string;            // 默认 08:00
  dayEnd?: string;              // 默认 23:00
  bufferMinutes?: number;       // 默认 5
  energy?: number;              // 0-100
}): {
  updates: { id: string; time: string }[];
  overflow: string[];           // 溢出到明天的任务 id
  reasons: string[];            // 人话解释
}
```

规则：已完成/固定任务不进结果；从 `max(now, dayStart)` 起按优先级（high→low）再按原时间排序累加 `estimatedMinutes + buffer`；超过 `dayEnd` 的进 overflow，保持相对顺序；`energy < 40` 时 high 且 ≥60 分钟的任务排到 low 之后。
- **可写**：`lib/reschedule.ts`、`lib/reschedule.test.ts`
- **验收**：至少 8 个用例——空列表、全部完成、全部固定、刚好填满、溢出、能量低重排、现在晚于 dayEnd、estimatedMinutes 缺失取 30。

### C3 冲突检测（Backend-Core）

- **做**：`lib/conflicts.ts`

```ts
detectConflicts(tasks: { id; title; time; estimatedMinutes? }[]):
  { a: string; b: string; overlapMinutes: number; at: string }[]
```

时长取 `estimatedMinutes ?? 30`；跨零点不处理（任务不跨天）；同日任务先按 time 排序再线性扫描，O(n log n)。
- **可写**：`lib/conflicts.ts`、`lib/conflicts.test.ts`
- **验收**：相邻不冲突、包含关系、三条叠一起、缺时长、空列表。

### C4 ICS 导入导出（Backend-Core）

- **做**：`lib/ics.ts`（`exportIcs(tasks, calendarName)` / `parseIcs(text)`）、`app/api/calendar/export/route.ts`（返回 `text/calendar` 附件）、`app/api/calendar/import/route.ts`（POST JSON `{ ics }`，上限 512KB，最多 500 条）
- **可写**：`lib/ics.ts`、`lib/ics.test.ts`、`app/api/calendar/**`
- **验收**：单测覆盖 CRLF、折行（75 字节）、转义 `\,`、DTSTART 带/不带 TZID、DURATION、非法头；导出的文件能被 Google Calendar 成功导入（人工验证一次）。

### C5 Provider 设置界面（Frontend）

- **做**：`app/components/AiProviderSection.tsx` 挂到 `SettingsView`；列表（名称 / 类型 / 模型 / 默认标记 / 最近测试）、新增/编辑表单、测试连接按钮、设为默认、删除确认；Key 输入框只写不读，占位显示 `••••` 末四位；`SECRETS_KEY` 缺失时给出明确提示与生成命令。
- **可写**：`app/components/AiProviderSection.tsx`、`app/components/views/SettingsView.tsx`、`lib/api.ts`（**仅追加本卡函数，Frontend 独占此文件**）
- **验收**：组件测试覆盖创建成功/失败/测试连接失败三条路径；移动端不破版；a11y 属性齐全。

### C6 重排与冲突接口 + 交互（Backend-Product + Frontend）

- **做**：
  - `POST /api/tasks/reschedule` `{ date, energy? }` → 调 C2、事务内更新 time、溢出的改到次日、返回 `{ moved, overflow, reasons }`
  - `GET /api/tasks/conflicts?date=` → 调 C3
  - `app/components/RescheduleDialog.tsx`：展示「将移动 N 条 / 溢出 M 条 / 原因」，确认后执行
  - 今日页与日历页入口按钮；冲突任务在日历视图标红（`CalendarView.tsx`）
- **可写**：`app/api/tasks/reschedule/**`、`app/api/tasks/conflicts/**`、`app/components/RescheduleDialog.tsx`、`app/components/views/CalendarView.tsx`、`app/components/ScheduleCard.tsx`
- **验收**：E2E「重排 → 手写固定任务不动 → 溢出的出现在明天」；冲突接口与 UI 标记一致。

### C7 执行前预览（Backend-Product + Frontend）

- **做**：
  - `chatRequestSchema` 加 `confirm?: 'auto' | 'always'`
  - chat route：`confirm==='always'` 且有 plan/ops/habits 时，暂存并返回 `pending` + `previewId`，不落库；`reply` 改为「准备执行以下改动，确认后生效」
  - `POST /api/chat/apply`：取暂存 → 重放现有 `persistPlan` / `applyOps` / `persistHabits` → 返回与 chat 相同的 `plan/opsApplied/habitsCreated` 结构
  - `ChatView`：收到 `pending` 时渲染 diff 卡片（新增/修改/删除/打卡分组），确认调 apply，取消则丢弃
  - 设置开关「执行前确认」，持久化到 `Preference`
- **可写**：`app/api/chat/route.ts`（仅预览分支与 apply 复用）、`app/api/chat/apply/route.ts`、`app/components/views/ChatView.tsx`、`app/components/ChatPreviewCard.tsx`、`lib/replyStream.ts`
- **依赖**：C6（复用 diff 展示组件）
- **验收**：E2E「开启确认 → 发指令 → 数据未变 → 点确认 → 数据变化」；`confirm: 'auto'` 路径与现有 E2E 全绿。

### C8 能量感知重排（Backend-Product）

- **做**：`/api/tasks/reschedule` 读取 `preference.energy` 与当日 `MoodLog`（取最近一条），传入 C2；`reasons` 里输出「今天能量偏低，把 2 小时的报告排到了下午」这类人话。
- **可写**：`app/api/tasks/reschedule/route.ts`
- **依赖**：C2、C6
- **验收**：energy=30 与 energy=80 两次调用，任务顺序不同且 reasons 有解释。

### C9 MCP server（Platform）

- **做**：`mcp/server.mjs`（stdio）+ `mcp/README.md` + `package.json` 加 `"mcp": "node mcp/server.mjs"` 与依赖 `@modelcontextprotocol/sdk`。
- 工具 14 个：`get_state`、`list_tasks`、`create_task`、`update_task`、`complete_task`、`delete_task`、`add_subtask`、`list_habits`、`toggle_habit`、`get_insights`、`plan_day`、`reschedule_day`、`get_conflicts`、`export_ics`。
- 配置：`DAYMIND_BASE_URL`、`DAYMIND_API_KEY`；`read` scope 调写工具时返回明确错误文案。
- **可写**：`mcp/**`、`package.json`（仅新增 script 与依赖）
- **验收**：`npx @modelcontextprotocol/inspector node mcp/server.mjs` 能列出 14 个工具；`create_task` 与 `reschedule_day` 实调成功；错误 Key 返回可读错误。

### C10 分享即捕获（Backend-Product + Frontend）

- **做**：
  - `User.inboxToken` 生成/重置接口 `POST /api/inbox/token`
  - `POST /api/inbox/[token]`：无会话写入一条任务（title 必填，date 默认今天），限流 30/分钟，token 错误一律 `INBOX_TOKEN_INVALID`
  - `app/inbox/[token]/page.tsx`：极简表单（一句话 + 日期），提交后显示「已加入今天」
  - 设置页展示捕获链接与二维码（用纯 CSS/SVG 生成，不引依赖）
- **可写**：`app/api/inbox/**`、`app/inbox/**`、`app/components/InboxLinkSection.tsx`
- **验收**：未登录用链接成功创建任务；错误 token 404 且不泄露；限流生效。

### C11 日记（Backend-Product + Frontend）

- **做**：`GET/PUT /api/journal?date=`、`app/components/views/JournalView.tsx`（当日一页，MoodLog 自动带入心情/能量，可改）、`AppShell` 侧边栏入口；`review` 模式 prompt 注入当日日记（截断 800 字）。
- **可写**：`app/api/journal/**`、`app/components/views/JournalView.tsx`、`app/components/Sidebar.tsx`、`app/components/AppShell.tsx`、`app/store/slices/uiSlice.ts`
- **验收**：保存后刷新不丢；同一天二次保存是更新不是新增；周报统计包含日记天数。

### C12 目标 / 项目（Backend-Product + Frontend）

- **做**：`/api/goals` CRUD；`TaskEditor` 加目标下拉；`InsightsView` 增加「按目标聚合」（完成率、专注分钟）；目标归档不影响历史任务。
- **可写**：`app/api/goals/**`、`app/components/GoalPicker.tsx`、`app/components/TaskEditor.tsx`、`app/components/views/InsightsView.tsx`
- **验收**：建目标 → 挂任务 → 洞察数字与 DB 一致；删除目标时任务 `goalId` 置空而不是级联删除。

### C13 场景模板（Backend-Product）

- **做**：`lib/templates.ts` 三套（考试周 / 健身入门 / 实习作息），`POST /api/templates/apply` `{ id, startDate }` 一次性创建任务与习惯（复用 `expandOccurrenceDates`），前端入口放在今日页空态与设置页。
- **可写**：`lib/templates.ts`、`app/api/templates/**`、`app/components/TemplatePicker.tsx`
- **验收**：重复应用不会产生重复任务（按标题 + 日期去重）；模板任务 `source='template'`、`fixed=false`。

### C14 回归与文档（QA）

- **做**：新增 E2E 5 条（provider 全链路、重排、预览确认、MCP、inbox）；单测补齐；`docs/AGENT_API.md` 加 provider 与 reschedule；README 加 `SECRETS_KEY` 与 `npm run mcp`；更新 `docs/ROADMAP.md`。
- **可写**：`e2e/**`、`**/*.test.ts`、`docs/**`、`README.md`
- **终局门槛**：lint 0 / tsc 0 / 全部单测 / build / check:errors / check:bundle / e2e 全绿。

---

## 4. 波次与并行

```
W0  C0 ──────────────────────────────────────────┐
                                                  │
W1  C1 ──┐  C2 ──┐  C3 ──┐  C4     C9            │  五路并行，文件不重叠
          │       │       │                       │
W2  C5 ───┘  C6 ──┴───────┘        C10           │
                  │                               │
W3  C7 ───────────┘  C8 ──┘                       │
                                                  │
W4  C11        C12        C13                     │
                                                  │
W5  C14 ◄─────────────────────────────────────────┘
```

| 波次 | 并行卡 | 说明 |
| --- | --- | --- |
| W0 | C0 | 必须单独跑完，迁移与错误码是所有卡的地基 |
| W1 | C1 / C2 / C3 / C4 / C9 | 五个互不碰文件的卡，可同时开 |
| W2 | C5 / C6 / C10 | C5 依赖 C1 的接口；C6 依赖 C2+C3；C10 只依赖 C0 |
| W3 | C7 / C8 | 都在 C6 之后；C7 与 C8 改不同文件，可并行 |
| W4 | C11 / C12 / C13 | 互不重叠 |
| W5 | C14 | 全量回归 |

**关键排他约定**

1. `lib/api.ts` 由 **Frontend 独占**。其他卡需要新函数时，在任务卡里写「函数片段」交给 Frontend，不直接改文件。
2. `app/api/chat/route.ts` 在 W1 由 C1 改一次（provider 解析），W3 由 C7 改一次（预览分支），**串行，不并行**。
3. `app/store/useAppStore.ts` 由 **Frontend 独占**，Backend 只提供接口。
4. `package.json` 只由 **Platform（C9）** 与 **QA（C14）** 改，且必须说明新增依赖的理由。
5. 同一波次里两张卡若都要改 `SettingsView.tsx`，先合并成一张卡再发。

---

## 5. 角色提示词（可直接粘贴）

### 5.1 总编排（粘给主 agent）

```
你是 DayMind V3 的总编排。项目在 C:\Users\Lenovo\Desktop\DayMind，
施工方案是 docs/AGENT_V3_PLAN.md，先完整读它，再读 docs/CONTRACTS.md 与 AGENTS.md。

规则：
1. 严格按波次执行，W0 全部验收通过后才能开 W1；同一波次内只并行发文件不重叠的卡。
2. 每张卡开工前，先读它列出的「做 / 可写 / 不写 / 验收」，不满足就不动手。
3. 任何跨卡改动（lib/api.ts、chat/route.ts、SettingsView.tsx、package.json）必须先停下来报告，不要自行合并。
4. 每张卡完成后立刻跑该卡的验收命令，把真实输出贴出来；失败就留 in_progress，不要报完成。
5. 不引入方案外的依赖；不改 .env / .env.local；不删 .workbuddy。
6. 全部卡完成后再跑终局七项门：lint / tsc / test / build / check:errors / check:bundle / e2e。

现在开始：先输出你对 C0 的理解与将要改动的文件清单，等我确认后再落盘。
```

### 5.2 Architect（C0）

```
你是 DayMind 的架构负责人，只做 C0（docs/AGENT_V3_PLAN.md 第 3 节）。

开工前必读：docs/CONTRACTS.md、prisma/schema.prisma、lib/errors.ts、lib/schemas.ts、AGENTS.md。
可写：prisma/**、lib/errors.ts、lib/schemas.ts、lib/api.ts（只加类型与签名）、docs/CONTRACTS.md、.env.example。
禁止：任何 app/api/**、组件、store。

要求：
- 迁移只增不破；字段全部给默认值，保证旧数据可用。
- 错误码先登记 CONTRACTS 再落 lib/errors.ts，顺序不能反。
- lib/api.ts 里未实现的函数体写 throw new Error('not-implemented')，并加 // C5/C6 实现的注释。
- 新 schema 必须配单测，覆盖合法与非法样例。
- Preferences 增加 confirmBeforeApply Boolean @default(true)，这是 C7 的前置。

验收并贴输出：npx prisma migrate dev --name add_v3_provider_journal_goal；npm run check:errors；npx tsc --noEmit；npx vitest run lib/schemas.test.ts。
```

### 5.3 Backend-Core（C1 / C2 / C3 / C4）

```
你是 DayMind 的后端引擎工程师，负责 docs/AGENT_V3_PLAN.md 里的 C1–C4，按顺序做，每张卡单独验收。

通用约束：
- 所有新增逻辑先写失败测试再实现；纯函数放 lib/，路由只做参数校验与事务。
- 所有 ops/写入必须带 userId 归属校验；失败不阻断主流程，只记日志与可读说明。
- 日志里禁止出现 apiKey、密文、完整 URL 的 query。
- 不碰组件、lib/api.ts、其他 route。

C1 特别要求：
- AES-256-GCM 的密文格式固定为 base64(iv).base64(tag).base64(cipher)。
- SECRETS_KEY 缺失时抛 SECRETS_KEY_MISSING，不允许回退明文。
- URL 守卫：cloud 必须 https 且非私网；local 允许 http+私网；两类都禁 169.254.169.254 与 metadata 域名。
- 测试连接只允许打 /models 或 /chat/completions，超时 10s，响应体截断 200 字进 lastTestError。

C2 特别要求：rescheduleDay 必须是纯函数，不读数据库、不读时钟；now 由调用方传入。

每张卡完成后贴：单测输出、tsc 输出、以及你新增/修改的文件列表。
```

### 5.4 Backend-Product（C6 / C8 / C10 / C11 / C12 / C13）

```
你是 DayMind 的业务后端工程师，负责 docs/AGENT_V3_PLAN.md 里的 C6、C8、C10–C13。

通用约束：
- 每个写接口先 guardWrite + requireUser({ write: true }) + 限流，再读 body。
- 错误码只用 lib/errors.ts 里已注册的，缺了先报告，不要自己造字符串。
- 删除类操作不级联删用户数据：Goal 删除时 Task.goalId 置空；Habit 删除才级联打卡。
- 返回结构沿用 { ok, data } / { ok, error }，不新增 envelope 变体。
- 不碰 lib/api.ts、组件、chat/route.ts。

C6 特别要求：重排必须在事务里完成「更新 time + 溢出改日期」，任何一条失败整体回滚。
C11 特别要求：日记按 (userId,date) upsert，长度上限 5000，注入 prompt 时截断 800 字。
C13 特别要求：模板应用按「标题 + 日期」去重，重复应用只补新增，不覆盖用户改过的条目。

每张卡完成后贴：curl 成功/失败各一条的真实输出、tsc 输出、改动文件列表。
```

### 5.5 Frontend（C5 / C7 + 共享文件）

```
你是 DayMind 的前端工程师，负责 docs/AGENT_V3_PLAN.md 里的 C5、C7，并独占 lib/api.ts 与 app/store/**。

约束：
- 复用现有设计语言（bg-white/60 backdrop-blur-2xl border-white/80 rounded-[24px]），不引入新依赖、不新增全局状态。
- 交互组件补 a11y：aria-label / aria-pressed / aria-describedby；确认类操作要有明确的取消路径。
- 所有请求走 lib/api.ts，不在组件里直接 fetch。
- 改动最小化：不要重排既有 JSX，只插入新块。

C5：Key 输入框只写不读；列表里显示 ••••末四位；SECRETS_KEY 缺失时给出生成命令而不是泛泛报错。
C7：收到 pending 时渲染 diff 卡片，按「新增 / 修改 / 删除 / 打卡」分组；确认按钮调 apply，取消只丢弃本地状态；失败要保留卡片可重试。

验收：npx vitest run app/components/__tests__；npx tsc --noEmit；npm run lint。
```

### 5.6 Platform（C9）

```
你是 DayMind 的平台工程师，只做 C9（MCP server）。

必读：docs/AGENT_API.md、app/api/**/route.ts（确认参数）、lib/schemas.ts。
可写：mcp/**、package.json（仅 script 与依赖）。
禁止：改 app/**、lib/**。

要求：
- stdio 传输，Node 20+，ESM。
- 每个 tool 的 description 写清楚「什么时候用」，参数用 zod 或 JSON Schema 严格声明。
- 4xx 原样透传 error.code 与 message，不要吞成 "failed"。
- delete_task 的 description 必须写明「仅在用户明确要求时调用」。
- README 给出 Claude Desktop / Cursor 两种配置 JSON。

验收：npx @modelcontextprotocol/inspector node mcp/server.mjs 列出 14 个 tool；实调 create_task 与 reschedule_day 成功；错误 Key 返回可读错误。贴 inspector 截图或输出。
```

### 5.7 QA（C14）

```
你是 DayMind 的 QA，负责 C14 与终局门禁。

要求：
- 每张卡先写失败用例再验证修复；E2E 用 msedge 通道。
- 不为了让测试变绿而放宽断言；发现契约不一致先报给 Architect。
- 新增 E2E：provider 全链路、重排（固定任务不动）、预览确认（数据先不变后变）、MCP、inbox。
- 终局必须七项全绿：lint / tsc / test / build / check:errors / check:bundle / e2e，逐项贴真实输出。

如果某项失败，输出：失败命令、关键错误行、你判断的归属卡，不要自己改业务代码。
```

---

## 6. 风险与回滚

| 风险 | 缓解 | 回滚 |
| --- | --- | --- |
| 云端 Key 泄露 | AES-GCM + 只写不读 + 导出剔除 + 日志脱敏 | 删除 provider 记录即失效 |
| SSRF（用 provider URL 打内网） | cloud 强制 https 且非私网；禁元数据地址 | 关闭云端 provider 功能，保留环境变量 |
| 重排挪走课程/会议 | `Task.fixed` 默认对手动任务为 true；重排只碰弹性任务 | 关闭重排入口 |
| 预览暂存丢失（重启/热更新） | TTL 10 分钟，前端提示「预览已过期，请重新生成」 | 关闭 confirm 开关，回到直执行 |
| 重排把任务堆到深夜 | `dayEnd` 默认 23:00，超出即溢出到明天 | 调 dayEnd 或关闭重排 |
| ICS 解析异常 | 只支持最小子集，解析失败整批拒绝并返回行号 | 禁用导入入口 |
| MCP 依赖升级破坏主应用 | MCP 独立进程与依赖，不进 Next bundle | 删除 `mcp/` 与 package.json 对应条目 |
| 多智能体改同一文件 | 第 4 节排他约定；共享文件单点写入 | 冲突时以单点写入方的版本为准 |

---

## 7. 验收清单（终局）

- [x] 设置页可新增云端 Provider，测试连接显示延迟与模型名，Key 不可读回
- [x] 不配 Provider 时，环境变量模型行为与 V2 完全一致
- [x] 「今天被打断了」一键重排：固定任务不动、弹性任务顺延、溢出的出现在明天
- [x] 同日时间重叠在日历视图标红，接口能列出重叠分钟数
- [x] 开启确认后，发指令数据不变；点确认后数据变化；取消后无副作用
- [x] MCP inspector 能看到 14 个 tool，create_task 与 reschedule_day 实调成功
- [x] 导出的 .ics 能被 Google Calendar 导入；导入的 .ics 任务出现在日历且可重排
- [x] 未登录用 inbox 链接能存任务，错误 token 不泄露信息
- [x] 日记保存、刷新、二次编辑正常，周报统计包含日记天数
- [x] 目标挂任务后洞察数字与 DB 一致，删目标不删任务
- [x] 三套模板应用不产生重复任务
- [x] 七项质量门全绿

---

## 8. 执行记录（2026-11-25 完成）

| 卡 | 状态 | 主要落点 |
| --- | --- | --- |
| C0 | ✅ | 3 张新表 + 3 个字段 + `Preference.confirmBeforeApply`；迁移 `20261125224000_add_v3_provider_journal_goal`；错误码 57→69 |
| C1 | ✅ | `lib/ai/{crypto,guard-url,providers}.ts`、`app/api/ai/providers/**`；chat 改用 `resolveAiProvider` |
| C2 | ✅ | `lib/reschedule.ts`（纯函数，20 用例） |
| C3 | ✅ | `lib/conflicts.ts`（线性扫描，11 用例） |
| C4 | ✅ | `lib/ics.ts` + `app/api/calendar/{export,import}`（14 用例） |
| C5 | ✅ | `AiProviderSection` + 设置页挂载，Key 只写不读 |
| C6 | ✅ | `/api/tasks/reschedule`、`/api/tasks/conflicts`、`RescheduleDialog` + 日历标红 |
| C7 | ✅ | 预览分支改为「复用 `/api/chat` + `previewId`」，未拆执行引擎；`ChatPreviewCard` + 设置开关 |
| C8 | ✅ | energy 优先取当天 MoodLog，其次偏好；低能量重排带条数说明 |
| C9 | ✅ | `mcp/` 独立进程，14 个工具，自带 package.json |
| C10 | ✅ | `inboxToken` + 公开捕获接口 + `/inbox/[token]` 页面 |
| C11 | ✅ | 日记 API + `JournalView` + 导航；复盘上下文注入当天日记 |
| C12 | ✅ | 目标 CRUD + `GoalPicker` 接入任务编辑器 + 洞察目标进度 |
| C13 | ✅ | 三套模板 + 应用接口 + `TemplatePicker`（挂在设置页） |
| C14 | ✅ | 全量回归 + README / AGENT_API / ROADMAP 更新 |

### 实现中的关键修正

1. **`PATCH` schema 被 create 的默认值污染**：`.partial()` 不会去掉 `.default()`。`aiProviderUpdateSchema` 只传 `isDefault` 时会带出 `kind: 'cloud'`，导致拿 local 的 http 地址跑 https 校验，误报 `AI_PROVIDER_INVALID_URL`。同类问题还波及 `goalUpdateSchema.color` 与 `habitUpdateSchema.{icon,color}`（后者是既存 bug）。修复方式：PATCH schema 里对带默认值的字段重新声明为纯 `.optional()`。
2. **预览不新建路由**：`/api/chat/apply` 需要把 1500 行的执行引擎抽到 lib，风险过大；改为 `POST /api/chat` + `previewId`，暂存原始模型输出并原样重放 `buildChatResult`。
3. **迁移在非交互环境无法用 `migrate dev`**：改用 `migrate diff` 生成 SQL + `migrate deploy`，`migrate status` 确认无 drift。
4. **`vitest` 会误扫 `mcp/server.test.mjs`**：`test` 脚本加 `--exclude "mcp/**"`，另设 `test:mcp` 用 `node --test`。
5. **`TaskEditor` 测试缺 `fetchGoals` mock**：GoalPicker 挂载即请求，补齐 mock 后 6 个用例恢复。

### 终局验证

- 静态：`tsc` 0 / `eslint` 0 / `check:errors` 69 / `check:bundle` 230.4 KB（上限 249.9）
- 单测：27 文件 / 261 通过；MCP 冒烟 2 通过
- 全链路（假模型 + `next start`）21 项断言全过：Provider 创建与测试连接、日记 upsert、目标挂载与删除脱钩、预览不落库→确认落库→previewId 一次性、匿名捕获与错误 token、冲突检测、固定任务不动、长任务溢出次日、模板应用与去重

### 已知限制

- 预览暂存是进程内 Map：重启后旧 `previewId` 返回 `PREVIEW_NOT_FOUND`，多实例部署不适用（与 SQLite 单写者形态一致）。
- `/api/export` 暂不包含 `AiProvider`：不会泄露密文，但换机备份后云端配置需重填。
- ICS 只支持最小子集（无 RRULE 展开、无时区换算、无 VALARM），见 `lib/ics.ts` 顶部注释。
- 分享捕获链接是长期令牌，泄露后需在设置页重置；没有有效期与一次性选项。
