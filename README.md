# DayMind · 温柔日程助手

DayMind 是一个本地优先（local-first）的个人日程与习惯助手。它通过对话理解你当天的状态与安排，生成可执行的任务计划，并提供任务管理、番茄专注、习惯打卡、提醒与数据洞察。所有业务数据默认保存在本机 SQLite 中，AI 能力通过 OpenAI 兼容接口接入（默认本地 Ollama，也可切换到云端服务）。

> 阶段规划、已完成范围与后续方向见 [docs/ROADMAP.md](docs/ROADMAP.md)。

## 项目定位

- **给谁用**：希望用自然语言安排一天、又不想被复杂项目管理工具打扰的个人用户。
- **解决什么**：把「今天要做什么」从聊天变成结构化任务，并持续记录完成情况、专注时长、心情与习惯。
- **不做什么**：不是多人协作或团队项目管理工具；当前版本没有账号体系，按单用户、单机部署设计。

## 功能概览

- **AI 对话规划**：在「今日计划」里描述安排或心情，AI 返回一段回复，并在需要时生成目标日期的任务计划；支持流式逐字输出、失败重试、重新生成当天计划。
- **任务管理**：新建、编辑、删除、勾选完成；支持日期、开始时间、优先级、预计时长、地点、时长描述、提醒时间和描述。
- **重复任务**：新建时可选择每天 / 工作日 / 每周，系统会展开为未来 30 天的独立任务条目，可逐天完成或删除。
- **子任务清单**：为任务添加检查项，任务卡片显示完成进度。
- **提醒**：任务到点后弹出应用内提示，可播放提示音、发系统通知，并支持「5 分钟后」稍后提醒。
- **番茄专注**：从任务详情启动 25 分钟专注，结束后落库真实专注记录。
- **习惯打卡**：创建习惯、选择图标与配色、查看近 14 天打卡格与连续天数。
- **日历视图**：按月浏览任务，点击任务直接进入编辑。
- **数据洞察**：任务完成率、已完成任务预计时长、真实专注时长、连续完成天数、当前能量环与近 7 天能量趋势。
- **晚间复盘**：基于当天任务完成情况与专注记录，让 AI 生成一段不超过 160 字的复盘，不修改计划。
- **天气感知**：聊天页顶部显示今日天气（Open-Meteo 优先，失败自动回退 wttr.in，免 Key）；生成计划时把目标日期天气拼入系统提示，并在设置页配置城市。
- **系统设置**：昵称、AI 沟通语调、详细模式、桌面通知权限、提醒提示音、本机数据统计、全量数据导出、PWA 安装入口。
- **PWA**：生产构建下可安装到桌面 / 手机主屏幕；Service Worker 只缓存静态资源，页面与 API 始终走网络。
- **快捷键**：`N` 新建任务，`/` 跳到今日视图并聚焦聊天输入框。

## 技术栈

| 层次 | 选型 | 说明 |
| --- | --- | --- |
| 应用框架 | Next.js 16.2.4（App Router） | 页面与 Route Handlers 同仓；API 使用 Node.js runtime |
| UI | React 19.2.4 + Tailwind CSS 4 + tw-animate-css | 自定义玻璃拟态界面，无组件库 |
| 状态 | Zustand 5 | 单一 store，服务端快照为唯一数据源 |
| 校验 | Zod 4 | 请求体、AI 输出、任务/习惯字段统一校验 |
| 数据库 | SQLite + Prisma 6.19.3 | 默认 `prisma/dev.db`，单用户本地存储 |
| AI | OpenAI 兼容 Chat Completions | 默认 Ollama `qwen2.5:7b`，可切换云端 |
| 天气 | Open-Meteo + wttr.in（均免 Key） | 地理编码 + 日预报；主源失败自动切换备用源，全部失败时静默降级 |
| 图标 | lucide-react 1.8 | 任务与习惯图标按名称映射 |
| 测试 | Vitest 3.2.7 | 纯函数与 schema 单元测试 |
| 代码质量 | ESLint 9 + eslint-config-next、TypeScript 5 strict | `npm run lint`、`npm run build` |
| CI | GitHub Actions | 迁移、lint、测试、构建 |

## 目录结构

```text
daymind-agent/
├─ app/
│  ├─ api/                     # Route Handlers（chat、tasks、habits、focus、mood、weather、state 等）
│  ├─ components/
│  │  ├─ views/                # ChatView、CalendarView、InsightsView、HabitsView、SettingsView
│  │  ├─ FocusTimer.tsx        # 番茄钟浮层与专注落库
│  │  ├─ ReminderWatcher.tsx   # 任务提醒轮询、通知、提示音、稍后提醒
│  │  ├─ RightPanel.tsx        # 能量/情绪、今日进度、任务详情（≥1280px 显示）
│  │  ├─ ScheduleCard.tsx      # 任务卡片
│  │  ├─ Sidebar.tsx           # 桌面侧边导航
│  │  ├─ TaskEditor.tsx        # 新建/编辑任务弹窗（含重复规则、子任务）
│  │  ├─ WeatherCard.tsx       # 聊天页顶部天气卡片
│  │  └─ PWASetup.tsx          # 生产环境注册 Service Worker
│  ├─ store/useAppStore.ts     # 全局状态与乐观更新
│  ├─ layout.tsx               # 字体、metadata、manifest、PWA 注册
│  ├─ page.tsx                 # 主界面与快捷键
│  ├─ manifest.ts              # /manifest.webmanifest
│  ├─ types.ts                 # 前端领域类型
│  └─ globals.css              # Tailwind 与全局样式
├─ lib/
│  ├─ api.ts                   # 前端 API 客户端（含 SSE 流式解析）
│  ├─ schemas.ts               # Zod schema
│  ├─ db.ts                    # Prisma 单例与 include 常量
│  ├─ server-state.ts          # 首次快照与示例数据播种
│  ├─ mappers.ts               # Prisma 模型 → 前端类型
│  ├─ env.ts                   # AI 环境变量校验与 URL 归一化
│  ├─ http.ts                  # 统一响应 envelope、请求体限制、结构化日志
│  ├─ repeat.ts                # 重复规则展开与日期偏移
│  ├─ date.ts                  # 本地时区日期工具
│  ├─ replyStream.ts           # 从流式 JSON 中增量提取 reply
│  ├─ weather.ts               # 多源天气读取（Open-Meteo → wttr.in）、缓存与提示词格式化
│  ├─ chime.ts                 # Web Audio 合成提醒音
│  └─ *.test.ts                # Vitest 单元测试
├─ prisma/
│  ├─ schema.prisma            # 8 个模型
│  ├─ migrations/              # 6 个迁移
│  └─ dev.db                   # 本地 SQLite（不提交）
├─ public/
│  ├─ icon-512.png             # PWA 图标
│  └─ sw.js                    # 静态资源缓存 Service Worker
├─ .github/workflows/ci.yml    # CI
├─ next.config.ts              # experimental.workerThreads
├─ eslint.config.mjs
├─ postcss.config.mjs
├─ tsconfig.json
└─ package.json
```

## 本地开发与启动

### 前置要求

- Node.js 20+（CI 使用 Node 20）
- npm 10+
- 可选的本地模型服务：Ollama（默认配置），或任意 OpenAI 兼容云端服务

### 1. 安装依赖

```bash
cd daymind-agent
npm install
```

`postinstall` 会自动执行 `prisma generate`。

### 2. 配置环境变量

项目区分两类环境变量：

- `DATABASE_URL` 由 Prisma CLI 读取，放在项目根目录的 `.env`。
- `AI_*` 由 Next.js 运行时读取，放在 `.env.local`（Next.js 同时会读取 `.env`）。

```dotenv
# .env —— Prisma 读取
DATABASE_URL="file:./dev.db"
```

```dotenv
# .env.local —— Next.js 运行时读取
# 本地 Ollama（默认，无需 Key）
AI_API_URL=http://127.0.0.1:11434/v1/chat/completions
AI_API_KEY=
AI_MODEL=qwen2.5:7b

# 云端 OpenAI 兼容服务示例
# AI_API_URL=https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions
# AI_API_KEY=sk-your-key-here
# AI_MODEL=qwen-plus
```

> 仓库内存在 `.env.example`，但当前 `.gitignore` 的 `.env*` 规则会把它一起忽略，克隆后不一定存在；按上面的模板手写即可。

### 3. 初始化数据库

```bash
npx prisma migrate deploy   # 应用已有迁移（推荐首次启动）
# 或开发时创建新迁移：
npm run db:migrate
```

数据库默认位于 `prisma/dev.db`。首次访问 `GET /api/state` 会自动写入 3 条示例任务；首次访问 `GET /api/habits` 会自动写入 3 个示例习惯。

### 4. 启动开发服务器

```bash
npm run dev
```

打开 <http://localhost:3000>。

默认使用本地 Ollama 时，先确保模型服务可用：

```bash
ollama serve
ollama pull qwen2.5:7b
```

### 本机开发限制（重要）

当前开发机的安全策略会拦截 dev server fork 子进程，因此：

- `next.config.ts` 设置了 `experimental.workerThreads = true`，让静态路径/页面数据 worker 走 worker_threads，绕开 spawn。
- `npm run dev` 固定使用 `next dev --webpack`。Turbopack 的 pooled process 在本机会报 `os error 5`；webpack 模式的动态路由 worker 若走 fork 会报 `EPERM 500`，`workerThreads` 用来解决后者。
- `npm run dev:turbo` 仅作为对照保留，在本机可能无法启动。
- `npm run dev:clean` 会先删除 `.next` 再用 webpack 模式启动，适合缓存异常时使用。
- 生产 `npm run build` / `npm run start` 不受该限制影响。

## 环境变量

| 变量 | 是否必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `AI_API_URL` | 是 | 无 | OpenAI 兼容 Chat Completions 地址。可只填服务根地址或 `/v1`，`lib/env.ts` 会补全 `/chat/completions` |
| `AI_API_KEY` | 本地可空 | 空字符串 | 本地 Ollama 不校验；非本地地址未配置 Key 时校验失败 |
| `AI_MODEL` | 否 | `qwen2.5:7b` | 模型名，原样传给上游 |
| `DATABASE_URL` | 是 | `file:./dev.db` | Prisma 数据源；相对路径以 `prisma/` 目录为基准 |
| `WEATHER_CITY` | 否 | `北京` | 天气默认城市；设置页填写城市后优先使用用户配置 |

校验行为：

- 环境变量在**首次 AI 请求**时通过 `lib/env.ts` 懒加载校验，而不是进程启动时；校验失败返回 `500 SERVER_MISCONFIGURED`，日志中带具体字段原因。
- 本地模型上游超时为 120 秒，云端为 30 秒；前端聊天请求超时为 130 秒。
- 上游不支持 `response_format: json_object` 时（HTTP 400 且报错提到该字段），会去掉该参数重试一次。

## 数据库与 Prisma 迁移

当前数据模型（`prisma/schema.prisma`）：

| 模型 | 用途 |
| --- | --- |
| `Task` | 任务主表，含日期、时间、优先级、预计时长、提醒、来源、重复规则 |
| `Subtask` | 任务子项，随任务级联删除 |
| `Habit` | 习惯定义（名称、图标、颜色） |
| `HabitCheck` | 每日打卡记录，`habitId + date` 唯一 |
| `ChatMessage` | 对话历史，`role` 为 `user` / `ai` |
| `Preference` | 单例偏好（昵称、语调、详细模式、能量、心情、提示音、天气城市） |
| `FocusSession` | 番茄专注记录（完成或中途停止都记录） |
| `MoodLog` | 每次 AI 产出 meta 时追加的心情/能量历史 |

迁移目录：

```text
prisma/migrations/
├─ 20261024035200_init
├─ 20261024140809_add_focus_sessions
├─ 20261024142731_add_mood_logs
├─ 20261024144326_add_habits_and_subtasks
├─ 20261116183000_add_repeat_rule_and_reminder_sound
└─ 20261116190000_add_preference_city
```

常用命令：

```bash
npm run db:migrate    # prisma migrate dev，创建并应用迁移
npm run db:studio     # Prisma Studio 查看/编辑数据
npx prisma migrate deploy   # 仅应用已有迁移（CI/生产）
npx prisma generate         # 重新生成 Client（npm install 后自动执行）
```

切换到 PostgreSQL 时，需要同时修改 `schema.prisma` 的 `provider` 与 `DATABASE_URL`，并为新数据库重新生成迁移；SQLite 的既有迁移 SQL 不能直接复用。

## 测试与构建

```bash
npm run lint     # ESLint
npm test         # Vitest，当前 6 个文件 / 42 个用例
npm run build    # 生产构建
npm run start    # 启动生产服务
```

单元测试覆盖：

- `lib/schemas.test.ts`：AI 输出与任务创建/更新 schema 的兼容性（含 PATCH 不覆盖默认值的回归断言）
- `lib/repeat.test.ts`：重复规则展开、提醒时间偏移、日期差
- `lib/date.test.ts`：本地日期键与最近日期序列
- `lib/env.test.ts`：环境变量校验与 URL 归一化
- `lib/replyStream.test.ts`：流式 JSON 中 `reply` 字段的增量提取
- `lib/weather.test.ts`：天气代码映射、城市解析、缓存、超时与失败降级、提示词格式化

CI（`.github/workflows/ci.yml`）在 push 到 `main` 和 PR 时执行：

```text
npm ci → npx prisma migrate deploy → npm run lint → npm test → npm run build
```

CI 使用占位的 AI 环境变量，不会真正调用模型服务。

## API 概览

除数据导出外，接口统一返回：

```json
{ "ok": true, "data": {} }
```

或：

```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "可读错误" } }
```

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查：数据库、AI 配置、模型名、延迟 |
| `GET` | `/api/state` | 加载任务、对话历史（最多 100 条，按创建时间正序）、偏好、能量、心情 |
| `POST` | `/api/chat` | AI 对话；`mode` 为 `plan` / `review`，`stream: true` 时返回 SSE（`delta` / `final` / `error`） |
| `GET` / `POST` | `/api/tasks` | 任务列表 / 新建任务（重复规则会展开为多条，返回数组） |
| `PATCH` / `DELETE` | `/api/tasks/[id]` | 更新 / 删除任务 |
| `POST` | `/api/tasks/[id]/subtasks` | 新增子任务，返回完整任务 |
| `PATCH` / `DELETE` | `/api/subtasks/[id]` | 更新 / 删除子任务，返回完整父任务 |
| `GET` / `POST` | `/api/habits` | 习惯列表（含最近 90 天打卡）/ 新建习惯 |
| `PATCH` / `DELETE` | `/api/habits/[id]` | 更新 / 删除习惯 |
| `POST` | `/api/habits/[id]/toggle` | 切换某天打卡 |
| `POST` / `GET` | `/api/focus` | 写入专注记录 / 读取最近 N 天记录（`?days=`，1–365） |
| `GET` | `/api/mood` | 最近 N 天心情/能量历史（`?days=`，1–90） |
| `GET` | `/api/weather` | 今日/明日天气；`?city=` 优先，否则读偏好城市；不可用时返回 `available: false` |
| `PATCH` | `/api/preferences` | 更新偏好、能量、心情 |
| `GET` | `/api/export` | 全量 JSON 备份下载（不走统一 envelope） |

`/api/chat` 的保护措施：

- 按 IP 限流：每分钟 20 次（进程内 Map，单实例有效）
- 请求体上限 32 KB
- 上游超时：本地 120 秒 / 云端 30 秒
- 仅在上游尚未输出任何增量时重试，最多 2 次
- AI 输出必须是 JSON，服务端用 Zod 校验；解析或校验失败时**不会清空已有任务**，只返回兜底文案并允许前端重试

## 架构要点

- **服务端是唯一数据源**：Zustand 不再 `persist` 到 localStorage，启动时通过 `GET /api/state` 拉取快照；任务的增删改走 REST，先乐观更新，失败回滚。
- **AI 计划替换语义**：生成某天计划时，只删除该天 `repeatRule = 'none'` 的任务；重复任务的单次条目会保留，避免重新规划把重复任务清空。
- **流式回复**：前端从 SSE 的 `delta` 快照中增量提取 `reply` 字段逐字上屏；完整 JSON 到齐后由服务端校验、落库并下发 `final`。
- **本地时间**：任务日期一律使用本地 `YYYY-MM-DD` 字符串，避免 `toISOString()` 造成跨时区偏移；提醒时间使用本地 `YYYY-MM-DDTHH:mm`。
- **天气是可降级增强**：天气读取失败时返回 `available: false`，前端隐藏卡片、AI 提示词省略天气段，不阻断规划；成功结果缓存 10 分钟，失败结果缓存 1 分钟。
- **日志**：主要接口输出单行 JSON 日志（`ts`、`scope`、`level`、`event` 及上下文字段），便于检索。

## 已知限制

- **单用户、无鉴权**：接口没有登录与权限校验，不要直接暴露到公网。
- **限流为单进程内存实现**：多实例部署需要替换为共享存储（如 Redis）。
- **AI 依赖外部服务**：本地 7B 模型推理较慢，偶尔会返回空回复或不合规 JSON；空回复会兜底为固定文案，不合规 JSON 不会改动任务。
- **环境变量懒校验**：首次调用 AI 接口时才校验，服务启动阶段不会提前失败。
- **天气依赖外网**：优先请求 Open-Meteo（单次超时 4 秒），预报域名不可达时自动回退 wttr.in；全部失败只隐藏天气，不影响计划生成。
- **重复任务按 30 天展开**：不是循环规则 + 例外模型；编辑单条只影响当天，暂不支持整组编辑。
- **提醒依赖页面打开**：`ReminderWatcher` 每 30 秒轮询一次，只补发到期 5 分钟内的提醒；没有后台推送，页面关闭后不会提醒。
- **PWA 安装入口只在生产环境出现**：开发环境不注册 Service Worker，`beforeinstallprompt` 不会触发；Service Worker 只缓存 `/_next/static` 与图标，不支持离线读写数据。
- **只有导出，没有导入**：`/api/export` 可下载 JSON 备份，尚未提供恢复入口。
- **日历仅月视图**：界面上的「周」切换目前只是展示，不改变视图。
- **仓库提交历史很短**：`git log` 只有脚手架与早期 API 接入两个提交，P2 之后的大部分实现仍以工作区文件为准；文档内容以代码、迁移和配置为依据。

## 相关文档

- [阶段规划与后续方向](docs/ROADMAP.md)
