# DayMind · 温柔日程助手

DayMind 是一个本地优先（local-first）的个人日程与习惯助手。它通过对话理解你当天的状态与安排，生成可执行的任务计划，并提供任务管理、番茄专注、习惯打卡、提醒与数据洞察。业务数据保存在 PostgreSQL 中（本地用 Docker Compose 启动），限流计数使用 Redis（可回退进程内），AI 能力通过 OpenAI 兼容接口接入（默认本地 Ollama / llama.cpp，也可切换到云端服务）。

> 阶段规划、已完成范围与后续方向见 [docs/ROADMAP.md](docs/ROADMAP.md)。

## 项目定位

- **给谁用**：希望用自然语言安排一天、又不想被复杂项目管理工具打扰的个人用户。
- **解决什么**：把「今天要做什么」从聊天变成结构化任务，并持续记录完成情况、专注时长、心情与习惯。
- **不做什么**：不是多人协作或团队项目管理工具；不做组织/权限/共享，只支持同一实例上的多个独立个人账号。

## 在 Verbot Harness 中的位置

DayMind 除了独立运行，也作为 Verbot Harness 的**日程与习惯能力提供方**接入：

- **业务接口**：设置页「智能体接入」创建 `dmak_` API Key 后，外部脚本或 Agent 可用 `Authorization: Bearer` 调用全部业务接口。
- **MCP 工具**：`mcp/` 提供 14 个 stdio MCP 工具，供 Claude / ChatGPT / Cursor 直连；Verbot 统一调度其中 **7 个日程/习惯工具**（日程查询、创建、调整、删除，创建习惯、习惯打卡、待提醒日程）。
- **联动闭环**：Verbot 将 Kwey 知识检索、任务执行结果与 DayMind 日程落地串联；Agent 计划先出 diff、人工确认后写入，日程自愈与能量感知排序仍由 DayMind 自身规则兜底。

## 功能概览

- **账号与登录**：注册需要 **账号 + 密码 + 邮箱 + 邮箱验证码** 四项；登录支持 **账号/邮箱 + 密码**，也支持 **邮箱验证码登录**（免密码）。账号名 3–20 位字母/数字/下划线/短横线，统一小写存储；会话在 HttpOnly cookie 中，数据按 `userId` 隔离。从旧版本升级时，第一个注册的账号会自动接管原来的任务、习惯与对话。
- **邮箱验证与找回密码**：通过 QQ 邮箱 SMTP 发送 6 位验证码；验证后邮箱可用于「忘记密码」重置，重置成功会让所有设备下线。验证码只存 HMAC 摘要，10 分钟有效、最多尝试 5 次，发送按账号与 IP 限流。
- **AI 对话规划**：在「今日计划」里描述安排或心情，AI 返回一段回复，并在需要时生成目标日期的任务计划；支持流式逐字输出、失败重试、重新生成当天计划。客户端会上报本地时间，模型不会把今天的任务排到已经过去的时间（越界的条目会被剔除并在回复里说明）。
- **AI 操作与删除撤销**：模型可以完成、改期、删除任务，打卡习惯、创建重复任务或调整偏好。删除会先写入 10 分钟有效的撤销快照，聊天界面出现「撤销」按钮，点击即可连同子任务一起恢复。
- **任务管理**：新建、编辑、删除、勾选完成；支持日期、开始时间、优先级、预计时长、地点、时长描述、提醒时间和描述。
- **重复任务**：新建时可选择每天 / 工作日 / 每周，系统会展开为未来 30 天的独立任务条目，可逐天完成或删除。
- **子任务清单**：为任务添加检查项，任务卡片显示完成进度。
- **提醒**：任务到点后弹出应用内提示，可播放提示音、发系统通知，并支持「5 分钟后」稍后提醒。
- **番茄专注**：从任务详情启动 25 分钟专注，结束后落库真实专注记录。
- **习惯打卡**：创建习惯、选择图标与配色、查看近 14 天打卡格与连续天数；顶部汇总今日打卡数、近 14 天完成率与最长连续天数，当天习惯全部完成后有庆祝动效。
- **桌面灵动岛**：`desktop/` 是 Electron 悬浮窗壳，透明置顶、默认点击穿透，浮在所有应用之上；`npm run desktop` 启动，托盘可退出。详见 `desktop/README.md`。
- **灵动岛**：由上述悬浮窗加载（调试时也可在浏览器打开 `/island`），外观向 iPhone 的灵动岛看齐：纯黑壳体、固定圆角、弹簧形变，时钟与天气常驻顶栏，颜色只留给正在进行的事项。收起时显示时间、此刻的事项（下一项任务与倒计时、到点提醒、专注剩余时间、未读提醒）与当前天气；悬停显示日期、出行建议与今日进度；点击展开后可直接完成下一项任务或开始 25 分钟专注，右侧列出之后的任务与习惯打卡；再点「更多」进入三栏面板：今日任务勾选与快速添加、习惯打卡与专注时长、带秒的时钟、实况天气（体感、湿度、风速、出行建议）与明日预告，通知列表也在面板内打开。支持拖动并记忆位置（桌面悬浮窗里窗口不会被拖出屏幕）、锁定不收起、`Esc` 逐级回退、点击外部收起；跨过零点自动切到新的一天。详见 `docs/DYNAMIC_ISLAND.md`。
- **日历视图**：月视图按天展示任务，保留冲突标记、溢出展开与点击编辑；周视图以 7 天时间轴展示任务块，支持上一周 / 下一周 / 今天导航，未完成任务可拖到其它日期或时间段改期，请求失败自动回滚并提示。
- **数据洞察**：任务完成率、已完成任务预计时长、真实专注时长、连续完成天数、当前能量环与近 7 天能量趋势，以及最近 12 周专注热力图、近 28 天按小时专注分布与各习惯近 30 天完成率；另以环形图展示任务去向（已完成 / 逾期未完成 / 待办）。
- **晚间复盘**：基于当天任务完成情况与专注记录，让 AI 生成一段不超过 160 字的复盘，不修改计划。
- **天气感知**：聊天页顶部与灵动岛显示天气，除当日预报外还有当前气温、体感温度、湿度与风速（Open-Meteo 优先，失败自动回退 wttr.in，免 Key）；两处共用同一份缓存，10 分钟内不重复请求。生成计划时把目标日期天气拼入系统提示，并在设置页配置城市。
- **系统设置**：昵称、AI 沟通语调、详细模式、桌面通知权限、提醒提示音、本机数据统计、主题切换（跟随系统 / 晨光 / 深夜）、备份导入导出、登录设备与最近登录事件、AI 模型配置、智能体接入（API Key 创建与吊销）、PWA 安装入口。
- **智能体接入**：在设置页创建 `dmak_` API Key 后，外部脚本或另一个 agent 可用 `Authorization: Bearer` 调用全部业务接口，详见 [docs/AGENT_API.md](docs/AGENT_API.md)。
- **PWA**：生产构建下可安装到桌面 / 手机主屏幕；Service Worker 只缓存静态资源，页面与 API 始终走网络。
- **快捷键**：`N` 新建任务，`/` 跳到今日视图并聚焦聊天输入框，`Ctrl/Cmd+K` 打开全局命令面板。

### V3 新增

- **云端模型配置**：设置页可保存最多 5 套 OpenAI 兼容服务（本地 llama.cpp / Ollama / DeepSeek / 通义 / OpenAI），支持测试连接、设为默认、按次切换；Key 用 AES-256-GCM 加密存储且永不回显，未配置 `SECRETS_KEY` 时拒绝保存而不是降级明文。环境变量模型始终作为兜底，不配 Provider 也能用。
- **日程自愈**：一键重排只移动弹性任务（`fixed=false`），课程与会议原地不动；装不下的任务自动顺延到次日，并在结果里给出人话原因。同日时间重叠可检测并在日历里标红（图标 + 文字，不只靠颜色）。
- **执行前确认**：AI 产出计划或操作指令时先列出「将新增 / 修改 / 删除 / 打卡」的 diff，确认后才落库，预览 10 分钟过期；可在设置里关闭，走原来的直接执行。
- **能量感知排程**：重排会按当天 MoodLog 的能量优先、其次偏好里的能量值，低能量时把 1 小时以上的重任务后移并说明理由。
- **生活层**：每日日记（一天一条、可反复编辑，会进入晚间复盘上下文）、目标 / 项目（任务可归属，洞察按目标聚合，删目标不删任务）、三套场景模板（考试周 / 健身入门 / 实习作息）。
- **平台入口**：MCP server（14 个工具，Claude / ChatGPT / Cursor 可直连）、ICS 导入导出（与系统日历互通，不做 OAuth）、分享即捕获（一个免登录链接，手机打开输入一句话就存成任务）。

### Aurora 新增

- **晨光 / 深夜双主题**：`app/globals.css` 定义 `--app-bg`、`--app-glow-*`、`--surface`、`--line`、`--ink-*`、`--accent` 等语义 token，`.dark` 同时覆盖 Tailwind 内建 `--color-white` / `--color-slate-*`，既有 `bg-white`、`text-slate-*` 工具类无需逐组件重写即可适配深色；`ThemeProvider` 支持「跟随系统 / 晨光 / 深夜」三态，localStorage 持久化并在系统配色变化时实时跟随，`layout.tsx` 内联首屏脚本避免闪烁，localStorage 不可用时回退「跟随系统」。
- **全局搜索与命令面板**：`Ctrl+K` / `Cmd+K` 打开。输入关键词后（停顿 200 毫秒再请求）在任务、习惯、日记与目标里搜索，按类别分组展示；选中日记结果会直接打开那一天的日记，选中任务会打开它的编辑器。不输入关键词时列出操作与跳转：新建任务、开始或停止 25 分钟专注、发起今日复盘，以及跳转今日 / 日历 / 习惯 / 洞察 / 日记 / 设置六个视图。`↑` / `↓` 选择、`Enter` 执行、`Esc` 或点击面板外关闭。
- **备份导入恢复**：`GET /api/export` 升级为 `version: 2`，新增目标与日记；设置页可选择备份文件并以「合并」或「覆盖」模式恢复。合并按业务去重键跳过已存在数据，覆盖需二次确认并在单个事务内替换、失败整体回滚；导入结果展示各表导入与跳过数量，非法格式或超过 10 MB 直接拒绝且不写入。
- **登录设备与安全事件**：设置页展示当前账号的登录设备（User-Agent、创建时间、最后活跃时间、是否当前设备）与最近 10 条密码/验证码登录事件（时间、邮箱、IP、结果、失败原因）；可撤销其它设备会话，当前设备需使用「退出登录」，撤销后该令牌立即失效。登录事件写入失败只记日志，不影响登录流程。
- **通知中心**：灵动岛新增带未读角标的铃铛入口，面板展示最近 30 条通知、区分已读/未读、支持单条已读与全部已读，无通知时显示空状态。
- **每日仪式卡**：05:00–11:59 展示「晨间规划」，18:00–04:59 展示「晚间复盘」，显示今日任务完成进度，并复用现有 AI 对话链路一键生成今日计划或发起复盘。
- **快照窗口化**：`GET /api/state` 默认只返回最近 180 天至未来 60 天的任务与全部未完成任务，并携带 `taskWindow`；`?window=all` 保留全量兼容入口。

## 技术栈

| 层次 | 选型 | 说明 |
| --- | --- | --- |
| 应用框架 | Next.js 16.2.4（App Router） | 页面与 Route Handlers 同仓；API 使用 Node.js runtime |
| UI | React 19.2.4 + Tailwind CSS 4 + tw-animate-css + beUI 组件（motion） | 玻璃拟态界面；beUI 组件以源码形式按需引入（`scripts/add-beui.mjs`），不依赖运行时组件库。灵动岛、习惯打卡、数据洞察与系统设置用到了翻牌数字、勾选框、环形图、迷你趋势图、开关与滑杆 |
| 状态 | Zustand 5 | 单一 store，服务端快照为唯一数据源 |
| 校验 | Zod 4 | 请求体、AI 输出、任务/习惯字段、账号凭据统一校验 |
| 认证 | Node `crypto`（scrypt）+ 数据库会话 | 无第三方认证依赖；HttpOnly cookie，库里只存令牌摘要 |
| 邮件 | nodemailer 7 + SMTP（QQ 邮箱） | 邮箱验证与找回密码；发送失败统一降级为 503，不影响主流程 |
| 数据库 | PostgreSQL 16 + Prisma 6.19.3 | 本地 `docker compose` 启动，多账号共用、按 `userId` 隔离 |
| 限流 | Redis 7（ioredis）+ 进程内回退 | 固定窗口计数共享存储，多实例生效；未配置或故障时回退进程内 Map |
| 后台提醒 | web-push 3 + Service Worker Push + Electron 通知队列 | 服务端 20s 调度任务到点与分段追提醒；浏览器走 Web Push，桌面壳走 `DesktopNotification` 队列由主进程弹原生通知 |
| AI | OpenAI 兼容 Chat Completions | 默认本机 llama.cpp（`127.0.0.1:8080`），可切 Ollama 或云端 |
| 天气 | Open-Meteo + wttr.in（均免 Key） | 地理编码 + 日预报；主源失败自动切换备用源，全部失败时静默降级 |
| 图标 | lucide-react 1.8 | 任务与习惯图标按名称映射 |
| 测试 | Vitest 3.2.7 + Testing Library + Playwright 1.65 | 单元 / 组件（jsdom）+ E2E（Windows 用本机 Edge，CI 用 chromium，`PW_CHANNEL` 可覆盖） |
| 代码质量 | ESLint 9 + eslint-config-next、TypeScript 5 strict | `npm run lint`、`npm run typecheck`、`npm run build` |
| CI | GitHub Actions | 迁移、lint、typecheck、错误码契约、测试、构建、体积预算 |

## 目录结构

```text
daymind-agent/
├─ app/
│  ├─ api/                     # Route Handlers（auth、chat、tasks、habits、focus、mood、weather、state 等）
│  ├─ components/
│  │  ├─ views/                # ChatView、CalendarView、InsightsView、HabitsView、JournalView、SettingsView
│  │  ├─ AppShell.tsx          # 登录后的主界面与快捷键
│  │  ├─ AccountSection.tsx    # 设置页账号区：邮箱、改密码、退出登录
│  │  ├─ BackupSection.tsx     # 设置页备份：导出、文件导入（合并/覆盖）
│  │  ├─ SessionSection.tsx    # 设置页登录设备与最近登录事件
│  │  ├─ CommandPalette.tsx    # Ctrl/Cmd+K 全局命令面板
│  │  ├─ DailyRitualCard.tsx   # 今日页晨间规划 / 晚间复盘入口
│  │  ├─ NotificationCenter.tsx # 灵动岛通知中心面板
│  │  ├─ ThemeProvider.tsx     # 主题三态 Provider 与 useTheme
│  │  ├─ ThemeSwitcher.tsx     # 设置页主题切换
│  │  ├─ FocusTimer.tsx        # 番茄钟浮层与专注落库
│  │  ├─ ReminderWatcher.tsx   # 任务提醒轮询、通知、提示音、稍后提醒
│  │  ├─ RightPanel.tsx        # 能量/情绪、今日进度、任务详情（≥1280px 显示）
│  │  ├─ ScheduleCard.tsx      # 任务卡片
│  │  ├─ Sidebar.tsx           # 桌面侧边导航
│  │  ├─ TaskEditor.tsx        # 新建/编辑任务弹窗（含重复规则、子任务）
│  │  ├─ WeatherCard.tsx       # 聊天页顶部天气卡片
│  │  └─ PWASetup.tsx          # 生产环境注册 Service Worker
│  ├─ login/                   # 登录/注册页（服务端判会话 + 客户端表单）
│  ├─ store/                   # Zustand：useAppStore 组合 + slices/*（ui/auth/task/chat/preference/focus/editor/notification）
│  ├─ layout.tsx               # 字体、metadata、manifest、主题防闪烁脚本、PWA 注册
│  ├─ page.tsx                 # 服务端会话校验，未登录跳 /login
│  ├─ error.tsx                # 路由级错误边界
│  ├─ manifest.ts              # /manifest.webmanifest
│  ├─ types.ts                 # 前端领域类型（含快照 taskWindow）
│  └─ globals.css              # Tailwind、语义 token 与深色主题覆盖
├─ lib/
│  ├─ api.ts                   # 前端 API 客户端（含 SSE 流式解析、备份/会话/通知函数）
│  ├─ theme.ts                 # 主题模式解析、读写与 DOM 应用
│  ├─ backup.ts                # 备份 v2 构建、schema 校验与 merge/replace 导入
│  ├─ insights.ts              # 专注热力图、按小时分布与习惯完成率纯函数
│  ├─ security-events.ts       # 登录事件记录（永不抛错）
│  ├─ auth/                    # 账号模块：组合根 + 依赖注入
│  │  ├─ index.ts              # 对外入口（authService、requireUser、cookie 助手）
│  │  ├─ service.ts            # 注册/登录/登出/改密、旧数据接管
│  │  ├─ session.ts            # 会话令牌、cookie、当前用户
│  │  ├─ password.ts           # scrypt 哈希与校验
│  │  ├─ credentials.ts        # 账号相关 Zod schema
│  │  ├─ codes.ts              # 邮箱验证码生成与 HMAC 校验
│  │  ├─ rate-limit.ts         # 登录/注册/改密/发信限流
│  │  ├─ guard.ts              # requireUser 路由守卫
│  │  └─ errors.ts             # AuthError
│  ├─ schemas.ts               # Zod schema
│  ├─ db.ts                    # Prisma 单例与 include 常量
│  ├─ server-state.ts          # 首次快照与示例数据播种（按用户）
│  ├─ seed.ts                  # 一次性播种标记（AppMeta）
│  ├─ mappers.ts               # Prisma 模型 → 前端类型
│  ├─ env.ts                   # AI 环境变量校验与 URL 归一化
│  ├─ http.ts                  # 统一响应 envelope、请求体限制、写请求守卫、结构化日志
│  ├─ errors.ts                # 错误码注册表（59 个）与 toErrorResponse
│  ├─ observability.ts         # 请求级 requestId、耗时与脱敏日志
│  ├─ rate-limit.ts            # 进程内固定窗口限流（chat / export 共用）
│  ├─ repeat.ts                # 重复规则展开与日期偏移
│  ├─ date.ts                  # 本地时区日期与时间工具
│  ├─ chat/                    # AI 聊天核心逻辑（routes 只做编排）
│  │  ├─ context.ts            # 近三天任务/习惯上下文注入与短 ID 映射
│  │  ├─ ops.ts                # ops 白名单执行与偏好指令兜底
│  │  ├─ plan.ts               # 计划替换落库（保留重复任务）
│  │  └─ weekly.ts             # 近 7 天周洞察统计
│  ├─ replyStream.ts           # 从流式 JSON 中增量提取 reply
│  ├─ weather.ts               # 多源天气读取（Open-Meteo → wttr.in）、缓存与提示词格式化
│  ├─ mail/                    # 邮件：SMTP 配置、nodemailer 发送、验证码模板
│  ├─ chime.ts                 # Web Audio 合成提醒音
│  └─ *.test.ts                # Vitest 单元测试
├─ prisma/
│  ├─ schema.prisma            # 19 个模型
│  ├─ migrations/              # 18 个迁移
│  └─ dev.db                   # 本地 SQLite（不提交）
├─ public/
│  ├─ icon-512.png             # PWA 图标
│  └─ sw.js                    # 静态资源缓存 Service Worker
├─ .github/workflows/ci.yml    # CI
├─ scripts/                    # check-error-codes.mjs / check-bundle-budget.mjs
├─ e2e/                        # Playwright 主链路 + 首屏体积门（独立 e2e.db + 本地 SMTP sink）
├─ playwright.config.ts
├─ instrumentation.ts          # 启动期 AI 配置校验与日志
├─ next.config.ts              # 安全响应头、experimental.workerThreads
├─ eslint.config.mjs
├─ postcss.config.mjs
├─ tsconfig.json
└─ package.json
```

## 本地开发与启动

### 前置要求

- Node.js 20+（CI 使用 Node 20）
- npm 10+
- 可选的本地模型服务：llama.cpp（默认配置，`llama-server`），或 Ollama / 任意 OpenAI 兼容云端服务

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

```bash
docker compose up -d   # 启动本地 PostgreSQL 16 与 Redis 7（端口 5432 / 6379；5432 被占用时设 POSTGRES_PORT=5433）
```

```dotenv
# .env —— Prisma 读取
DATABASE_URL="postgresql://daymind:daymind@127.0.0.1:5432/daymind?schema=public"
REDIS_URL="redis://127.0.0.1:6379/0"
```

```dotenv
# .env.local —— Next.js 运行时读取
# 本机 llama.cpp（默认）
AI_API_URL=http://127.0.0.1:8080/v1
AI_API_KEY=
AI_MODEL=daymind

# 换成 Ollama 时
# AI_API_URL=http://127.0.0.1:11434/v1/chat/completions
# AI_MODEL=qwen2.5:7b

# 云端 OpenAI 兼容服务示例
# AI_API_URL=https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions
# AI_API_KEY=sk-your-key-here
# AI_MODEL=qwen-plus
```

> 仓库内提供 `.env.example`（`.gitignore` 已放行），复制为 `.env.local` 后按需修改即可。

### 3. 初始化数据库

```bash
npx prisma migrate deploy   # 应用已有迁移（推荐首次启动）
# 或开发时创建新迁移：
npm run db:migrate
```

本地开发库默认是 `docker-compose.yml` 中的 `daymind` 数据库（账号/密码 `daymind`，端口 `5432`，数据落在命名卷 `daymind_pgdata`）。**每个新账号**首次访问 `GET /api/state` 会自动写入 3 条示例任务，首次访问 `GET /api/habits` 会自动写入 3 个示例习惯（用 `AppMeta` 标记，删光后不会重新塞回来）。

### 4. 启动开发服务器

```bash
npm run dev
```

打开 <http://localhost:3000>。未登录会跳到 `/login`，首次使用点「注册」创建账号即可；升级前就在使用的数据会被第一个注册的账号接管。

默认使用本机 llama.cpp 时，先确保模型服务可用：

```bash
# -c 必须 ≥ 8192：system prompt + 对话记忆约 3k tokens，默认 2048/4096 会被截断，
#   模型会「忘记」ops 规则，表现得很像权限不足
# --jinja 让 response_format=json_object 生效；旧版不认该参数时服务端会自动降级重试
llama-server -m /path/to/model.gguf -c 8192 --jinja -a daymind --port 8080
```

若用 Ollama：

```bash
ollama serve
ollama pull qwen2.5:7b
```

> llama.cpp / Ollama 跑在局域网另一台机器上时，`AI_API_URL` 直接填内网 IP
> （`http://192.168.x.x:8080/v1`）。`lib/env.ts` 把 RFC1918 私有网段视为本地：
> 不强制要求 `AI_API_KEY`，并同样使用放宽后的 120s 超时。

### 本机开发限制（重要）

当前开发机的安全策略会拦截 dev server fork 子进程，因此：

- `next.config.ts` 设置了 `experimental.workerThreads = true`，让静态路径/页面数据 worker 走 worker_threads，绕开 spawn。
- `npm run dev` 固定使用 `next dev --webpack`。Turbopack 的 pooled process 在本机会报 `os error 5`；webpack 模式的动态路由 worker 若走 fork 会报 `EPERM 500`，`workerThreads` 用来解决后者。
- `npm run dev:turbo` 仅作为对照保留，在本机可能无法启动。
- `npm run dev:clean` 会先删除 `.next` 再用 webpack 模式启动，适合缓存异常时使用。
- 生产 `npm run build` / `npm run start` 不受该限制影响。

### 用 127.0.0.1 打开时按钮点不动？

Next 16 默认只允许 dev server 自身 origin 访问 `/_next/*` 开发资源。若用 `http://127.0.0.1:3000` 打开页面（而 dev server 认为自己跑在 `localhost`），HMR 与部分 dev 资源会被判为跨源并返回 403，页面能显示但**客户端不会 hydrate**，表现就是「点注册、点登录方式都没反应」。

`next.config.ts` 已经放行：

```ts
allowedDevOrigins: ['localhost', '127.0.0.1'],
```

如果新增了局域网调试用的域名/IP，记得一并加进去并重启 dev server。用 `npm run build` + `npm run start` 时不存在这个问题。

## 环境变量

| 变量 | 是否必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `AI_API_URL` | 是 | 无 | OpenAI 兼容 Chat Completions 地址。可只填服务根地址或 `/v1`，`lib/env.ts` 会补全 `/chat/completions` |
| `AI_API_KEY` | 本地/局域网可空 | 空字符串 | llama.cpp / Ollama 不校验；公网地址未配置 Key 时校验失败 |
| `AI_MODEL` | 否 | `qwen2.5-7b` | 模型名，原样传给上游；llama.cpp 填 `llama-server -a` 起的别名 |
| `DATABASE_URL` | 是 | `postgresql://daymind:daymind@127.0.0.1:5432/daymind?schema=public` | PostgreSQL 连接串（`docker-compose.yml` 默认值） |
| `REDIS_URL` | 否 | 空（回退进程内限流） | Redis 连接串，如 `redis://127.0.0.1:6379/0`；配置后各接口限流计数共享，多实例生效；连接失败自动回退进程内限流并告警 |
| `VAPID_PUBLIC_KEY` | 后台推送必填 | 空 | Web Push 公钥（base64url）；与私钥任一为空时 Web Push 不启用，桌面队列仍可用 |
| `VAPID_PRIVATE_KEY` | 后台推送必填 | 空 | Web Push 私钥，属于敏感配置，不要提交到仓库 |
| `VAPID_SUBJECT` | 否 | `mailto:admin@daymind.local` | VAPID 联系人标识（mailto: 或 https URL） |
| `WEATHER_CITY` | 否 | `北京` | 天气默认城市；设置页填写城市后优先使用用户配置 |
| `SMTP_HOST` | 否 | `smtp.qq.com` | SMTP 服务器；QQ 邮箱用默认值即可 |
| `SMTP_PORT` | 否 | `465` | 465 = 直接 TLS，587 = STARTTLS |
| `SMTP_SECURE` | 否 | 端口为 465 时 true | 是否直接使用 TLS |
| `SMTP_USER` | 邮件功能必填 | 无 | 完整发件邮箱地址，例如 `your-account@qq.com` |
| `SMTP_PASS` | 邮件功能必填 | 无 | 邮箱**授权码**，不是登录密码 |
| `SMTP_FROM` | 否 | 同 `SMTP_USER` | 发件人展示名，QQ 邮箱要求发件地址与账号一致 |
| `AUTH_SECRET` | 否 | 进程内随机 | 验证码 HMAC 密钥；固定后重启不会让未使用的验证码失效 |
| `SECRETS_KEY` | 用云端模型时必填 | 无 | 32 字节 base64，用于加密设置页保存的云端模型 Key。不配置时环境变量模型照常可用，但保存云端 Key 会返回 `SECRETS_KEY_MISSING` |

校验行为：

- 环境变量在**首次 AI 请求**时通过 `lib/env.ts` 懒加载校验，而不是进程启动时；校验失败返回 `500 SERVER_MISCONFIGURED`，日志中带具体字段原因。
- 本地模型上游超时为 120 秒，云端为 30 秒；前端聊天请求超时为 130 秒。
- 上游不支持 `response_format: json_object` 时（HTTP 400 且报错提到该字段），会去掉该参数重试一次。
- `SMTP_USER` / `SMTP_PASS` 任一为空即视为「邮件未配置」：验证与找回接口返回 `503 MAIL_NOT_CONFIGURED`，注册与登录不受影响。
- `AUTH_SECRET` 留空时每个进程随机生成，重启会让 10 分钟内未使用的验证码失效；生产环境建议固定。
- `SECRETS_KEY` 只用于加密模型 Key（AES-256-GCM + HKDF），**换掉它会让已保存的云端 Key 无法解密**，需要在设置页重填一次。生成：`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`。

### 邮件配置（QQ 邮箱）

1. 登录 QQ 邮箱 → 设置 → 账号 → 开启「POP3/SMTP 服务」，按提示生成 **授权码**（16 位，不是登录密码）；
2. 在 `.env.local` 中填写：

```dotenv
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-account@qq.com
SMTP_PASS=<16 位授权码>
SMTP_FROM=DayMind <your-account@qq.com>
AUTH_SECRET=<node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))">
```

3. 重启服务，`GET /api/health` 的 `mailConfigured` 为 `true` 即生效；
4. 登录后在「设置 → 账号 → 验证邮箱」发一封测试信，或直接用登录页的「忘记密码」走一遍。

> QQ 邮箱要求 `SMTP_FROM` 里的发件地址与 `SMTP_USER` 一致；授权码泄露后请立刻在 QQ 邮箱后台重置。

## 数据库与 Prisma 迁移

当前数据模型（`prisma/schema.prisma`）：

| 模型 | 用途 |
| --- | --- |
| `User` | 账号：`username`（唯一、小写，用于登录）、邮箱（唯一、小写）、scrypt 密码哈希、昵称、`emailVerified` |
| `Session` | 会话：只存令牌 SHA-256 摘要、过期时间、最后活跃时间（`lastSeenAt`）、UA |
| `ApiKey` | 外部智能体凭证：`dmak_` 令牌的 SHA-256 摘要、展示前缀、最近使用与吊销时间 |
| `TaskDeletion` | AI 删除撤销快照：任务 JSON 快照 + 10 分钟过期时间 |
| `Task` | 任务主表，含所属用户、日期、时间、优先级、预计时长、提醒、来源、重复规则 |
| `TaskDeletion` | AI 删除任务的 10 分钟撤销快照（任务 + 子任务 JSON），恢复后删除 |
| `Subtask` | 任务子项，随任务级联删除 |
| `Habit` | 习惯定义（名称、图标、颜色），按用户归属 |
| `HabitCheck` | 每日打卡记录，`habitId + date` 唯一 |
| `ChatMessage` | 对话历史，`role` 为 `user` / `ai`，按用户归属 |
| `Preference` | 用户偏好（昵称、语调、详细模式、能量、心情、提示音、天气城市），`userId` 为主键 |
| `FocusSession` | 番茄专注记录（完成或中途停止都记录），按用户归属 |
| `MoodLog` | 每次 AI 产出 meta 时追加的心情/能量历史，按用户归属 |
| `EmailToken` | 邮箱验证码：`purpose` 为 `register` / `login` / `verify` / `reset`，只存 HMAC 摘要、有效期与尝试次数 |
| `LoginEvent` | 登录事件：邮箱、成功与否、失败原因、IP、UA 与时间；append-only，用于设置页安全事件列表 |
| `AppMeta` | 应用级键值标记，目前用于「示例数据只播种一次」 |

除 `User` / `Session` / `AppMeta` 外，所有业务表都带 `userId` 外键（`onDelete: Cascade`），接口层再按当前会话过滤一次，双重保证不会读到别人的数据。

迁移目录：

```text
prisma/migrations/
├─ 20261024035200_init
├─ 20261024140809_add_focus_sessions
├─ 20261024142731_add_mood_logs
├─ 20261024144326_add_habits_and_subtasks
├─ 20261116183000_add_repeat_rule_and_reminder_sound
├─ 20261116190000_add_preference_city
├─ 20261117181000_add_app_meta
├─ 20261117193000_add_auth                     # User / Session + 各表加 userId，旧数据归 legacy-owner
├─ 20261117201000_preference_user_id_pk        # 偏好表改用 userId 做主键
├─ 20261117204000_add_email_verification       # User.emailVerified + EmailToken
├─ 20261117223000_add_username                 # User.username（登录账号，唯一）
├─ 20261119140336_add_api_keys                 # ApiKey（外部智能体 Bearer 凭证）
├─ 20261125140714_add_api_key_scope            # ApiKey.scope（read / write / admin）
├─ 20261125224000_add_v3_provider_journal_goal # AiProvider / JournalEntry / Goal
├─ 20261127210000_add_notifications            # Notification（灵动岛）
├─ 20261129130444_add_task_deletion            # TaskDeletion（AI 删除撤销快照）
├─ 20261202120000_add_session_management       # Session.lastSeenAt + LoginEvent
└─ 20261202150000_add_preference_location      # Preference.city（天气定位）
```

> 升级说明：`add_auth` 会把升级前的所有数据挂到一个不可登录的 `legacy-owner` 账号；**第一个注册的账号会在注册事务里整体接管**这些数据（含语调、城市、能量等偏好），随后删除占位账号。想保留旧数据，请在升级后立刻注册；如果想重新开始，可以注册第二个账号。

常用命令：

```bash
npm run db:migrate    # prisma migrate dev，创建并应用迁移
npm run db:studio     # Prisma Studio 查看/编辑数据
npx prisma migrate deploy   # 仅应用已有迁移（CI/生产）
npx prisma generate         # 重新生成 Client（npm install 后自动执行）
```

当前 schema 与迁移已面向 PostgreSQL：旧的 SQLite 迁移已合并为一份 Postgres 基线迁移 `20261215202500_init`（含 V3、通知中心、会话管理与本次推送提醒表），之后的新迁移用 `npm run db:migrate` 生成。

## 测试与构建

```bash
npm run lint          # ESLint
npm run typecheck     # tsc --noEmit
npm run check:errors  # 错误码契约：路由只允许引用 lib/errors.ts 的注册表
npm test              # Vitest，30 个文件 / 284 个用例（单元 + jsdom 组件测试）
npm run build         # 生产构建
npm run check:bundle  # 静态 JS 体积预算（baseline: bundle-budget.json）
npm run e2e           # Playwright，12 条用例（10 条主链路 + 2 条首屏体积；默认用本机 Edge）
npm run start         # 启动生产服务（默认监听所有网卡）
npm run start:local   # 只监听 127.0.0.1，推荐
```

单元测试覆盖：

- `lib/schemas.test.ts`：AI 输出与任务创建/更新 schema 的兼容性，日期/时间边界（2026-02-31、25:00），模型时间与提醒时间的归一化（含 PATCH 不覆盖默认值的回归断言）
- `lib/chat/context.test.ts`：上下文日期窗口、短 ID 分配、日期分组标题与习惯打卡状态
- `lib/chat/ops.test.ts`：7 类 ops 的成功/失败分支、`userId` 归属校验、偏好指令兜底
- `lib/chat/plan.test.ts`：计划替换只清理普通任务、可选字段映射与事务写入
- `lib/chat/weekly.test.ts`：近 7 天统计锚点、四维汇总与空态文案
- `lib/chat/undo.test.ts`：快照恢复（任务 + 子任务）、过期清理、缺失统计与重复恢复
- `lib/repeat.test.ts`：重复规则展开、提醒时间偏移、日期差
- `lib/date.test.ts`：本地日期键、时刻键与最近日期序列
- `lib/env.test.ts`：环境变量校验与 URL 归一化
- `lib/replyStream.test.ts`：流式 JSON 中 `reply` 字段的增量提取
- `lib/chunkReminders.test.ts`：分段追提醒的到点判定与去重
- `lib/http.test.ts`：写请求来源守卫、请求体大小限制与 JSON 解析
- `lib/rate-limit.test.ts`：固定窗口限流、窗口重置与内存上限
- `lib/weather.test.ts`：天气代码映射、城市解析、缓存、超时与失败降级、提示词格式化
- `lib/auth/password.test.ts`：scrypt 哈希格式、正误密码、随机盐、篡改哈希与参数上限
- `lib/auth/credentials.test.ts`：邮箱归一化、密码长度策略、昵称与改密 schema
- `lib/auth/session.test.ts`：会话令牌随机性、只存摘要、30 天过期
- `lib/auth/codes.test.ts`：验证码生成、HMAC 摘要与用途隔离
- `lib/mail/config.test.ts`：SMTP 默认值、必填项与端口回落
- `lib/mail/templates.test.ts`：验证/重置邮件内容与昵称转义
- `app/components/__tests__/islandUtils.test.ts`：灵动岛四态尺寸（含与 `desktop/main.js` 尺寸表的一致性）、此刻事项的优先顺序、时钟格式化与整分定时、拖拽夹取、`Esc` 回退与到点判定
- `app/components/__tests__/DynamicIsland.test.tsx`：通知、未登录恢复、时钟与天气、面板内容；桌面壳下的悬停唤醒（转发来的「离开」事件不打断唤醒、鼠标快速掠过不唤醒、光标未离开不收起）与拖动（只上报一次按住点、位移不足算点击、失去指针捕获时结束拖动）
- `desktop/island-geometry.test.js`：灵动岛窗口的边缘夹取与「光标是否在岛上」的判断
- `app/components/__tests__/TaskEditor.test.tsx`：空标题拦截、新建/编辑、子任务增删勾选、未保存修改的关闭确认
- `app/components/__tests__/CommandPalette.test.tsx`：操作与跳转列表、搜索防抖与过期响应丢弃、失败提示、日记与任务结果的处理、键盘导航、专注操作
- `app/store/__tests__/weatherSlice.test.ts`：天气缓存有效期、并发请求合并与失败退避
- `lib/search.test.ts`：关键词规整（去掉 LIKE 通配符）与命中片段生成
- `lib/focusTarget.test.ts`：没有选中任务时挑选最适合专注的任务
- `app/components/__tests__/AuthForm.test.tsx`：登录、注册长度校验、忘记密码三步
- `app/components/__tests__/AccountSection.test.tsx`：未验证/已验证状态、发码与确认
- `app/components/__tests__/ReminderWatcher.test.tsx`：到期提醒、localStorage 去重、已完成不提醒
- `app/components/__tests__/AuthForm.test.tsx` 内的 a11y 用例：tab/panel 关联、方向键切换、`aria-describedby` 指向出错字段
- `e2e/auth|tasks|password-reset|export|api-keys|island|search.spec.ts`：注册进首页、新建→完成→刷新、登录失败、忘记密码、导出、API Key 全链路、灵动岛展开与收起、搜索接口与命令面板跳转日记（独立 e2e.db + 本地 SMTP sink）
- `e2e/performance.spec.ts`：登录页与首页首屏脚本体积（baseline 见 `bundle-budget.json` 的 `firstLoad`），并断言设置视图确实是按需加载

CI（`.github/workflows/ci.yml`）在 push 到 `main` 和 PR 时执行：

```text
ci  job：npm ci → npx prisma migrate deploy → npm run lint → npm run typecheck → npm run check:errors → npm test → npm run build → npm run check:bundle
e2e job：npm ci → npx prisma generate → npx playwright install --with-deps chromium → npm run e2e（PW_CHANNEL=chromium）
```

CI 使用占位的 AI 环境变量，不会真正调用模型服务。`e2e` job 在 `ci` 之后运行：安装 Playwright 自带 chromium 并设 `PW_CHANNEL=chromium`，失败时上传 `playwright-report`。

## API 概览

除数据导出外，接口统一返回：

```json
{ "ok": true, "data": {} }
```

或：

```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "可读错误" } }
```

所有 API 响应都带 `Cache-Control: no-store`，避免浏览器缓存到过期的本地数据。

**除 `/api/health` 与 `/api/auth/*` 外，所有接口都要求登录**；未登录返回 `401 UNAUTHORIZED`，前端会自动跳转 `/login`。外部脚本也可以改用 `Authorization: Bearer dmak_...` 调用同一套接口。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/auth/register/code` | 注册第一步：`{ email, username? }`，给未注册邮箱发验证码（顺带校验账号/邮箱是否被占用） |
| `POST` | `/api/auth/register` | 注册第二步：`{ username, email, password, code }`，成功后直接写入会话 cookie |
| `POST` | `/api/auth/login` | 密码登录：`{ identifier, password }`，`identifier` 可为账号或邮箱（也兼容旧字段 `email`） |
| `POST` | `/api/auth/login/code/send` | 验证码登录第一步：`{ email }`，邮箱未注册会明确提示 |
| `POST` | `/api/auth/login/code` | 验证码登录第二步：`{ email, code }`，验证码一次性 |
| `POST` | `/api/auth/logout` | 退出登录：删除当前会话并清 cookie |
| `GET` | `/api/auth/me` | 当前登录用户（`id` / `email` / `displayName`） |
| `POST` | `/api/auth/password` | 改密码：`{ currentPassword, newPassword }`，保留当前会话、踢掉其它设备 |
| `POST` | `/api/auth/verify/send` | 给当前账号发送邮箱验证码（需登录，每账号 3 封 / 10 分钟） |
| `POST` | `/api/auth/verify/confirm` | 提交 6 位验证码，`{ code }`，成功后 `emailVerified = true` |
| `POST` | `/api/auth/password/forgot` | 请求重置验证码 `{ email }`；无论邮箱是否存在都返回成功 |
| `POST` | `/api/auth/password/reset` | 用验证码重置 `{ email, code, newPassword }`，成功后该账号所有会话失效 |
| `GET` | `/api/health` | 健康检查：数据库、AI 配置、模型名、延迟（唯一免登录的业务接口） |
| `GET` | `/api/state` | 加载当前账号快照：任务默认取最近 180 天至未来 60 天并包含全部未完成任务，携带 `taskWindow`；`?window=all` 返回全量任务。对话最多 100 条（按创建时间正序） |
| `POST` | `/api/chat` | AI 对话；`mode` 为 `plan` / `review`，`stream: true` 时返回 SSE（`delta` / `final` / `error`） |
| `GET` / `POST` | `/api/tasks` | 任务列表 / 新建任务（重复规则会展开为多条，返回数组） |
| `PATCH` / `DELETE` | `/api/tasks/[id]` | 更新 / 删除任务（别人的任务返回 404） |
| `POST` | `/api/tasks/restore` | 撤销 AI 删除：按聊天返回的 token 在 10 分钟内恢复任务与子任务 |
| `POST` | `/api/tasks/[id]/subtasks` | 新增子任务，返回完整任务 |
| `PATCH` / `DELETE` | `/api/subtasks/[id]` | 更新 / 删除子任务，返回完整父任务 |
| `GET` / `POST` | `/api/habits` | 习惯列表（含最近 90 天打卡）/ 新建习惯 |
| `PATCH` / `DELETE` | `/api/habits/[id]` | 更新 / 删除习惯 |
| `POST` | `/api/habits/[id]/toggle` | 切换某天打卡 |
| `POST` / `GET` | `/api/focus` | 写入专注记录 / 读取最近 N 天记录（`?days=`，1–365） |
| `GET` | `/api/mood` | 最近 N 天心情/能量历史（`?days=`，1–90） |
| `GET` | `/api/weather` | 今日/明日天气；`?city=` 优先，否则读偏好城市；不可用时返回 `available: false` |
| `PATCH` | `/api/preferences` | 更新偏好、能量、心情（昵称同步写回 `User.displayName`） |
| `GET` / `POST` | `/api/keys` | 列出 / 创建外部智能体 API Key（明文只返回一次，只回显前缀） |
| `DELETE` | `/api/keys/[id]` | 吊销 API Key（软删除，立即失效） |
| `GET` | `/api/export` | 当前账号的全量 JSON 备份下载（`version: 2`，含目标与日记；不走统一 envelope） |

V3 新增接口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` / `POST` | `/api/ai/providers` | 模型配置列表 / 新增（每账号最多 5 个） |
| `PATCH` / `DELETE` | `/api/ai/providers/[id]` | 修改 / 删除；`apiKey: ''` 表示清除已存 Key |
| `POST` | `/api/ai/providers/[id]/test` | 测试连接，上游 10 秒超时，返回延迟与真实模型名 |
| `POST` | `/api/tasks/reschedule` | 断点重排：只移动 `fixed=false` 的未完成任务，装不下的顺延到次日 |
| `GET` | `/api/tasks/conflicts` | 同日时间重叠检测（`?date=`） |
| `POST` | `/api/tasks/restore` | 用 `deletedTasks[].token` 撤销 AI 删除（10 分钟窗口） |
| `POST` | `/api/chat` | 加 `confirm: 'always'` 时只返回 `pending` 与 `previewId`，不落库；再带 `previewId` 调一次才执行 |
| `GET` / `PUT` | `/api/journal` | 日记读取（`?date=`）/ 按日期 upsert |
| `GET` / `POST` | `/api/goals` | 目标列表（含任务计数）/ 新建 |
| `PATCH` / `DELETE` | `/api/goals/[id]` | 修改 / 删除（任务自动脱钩，不级联删除） |
| `GET` / `POST` | `/api/inbox/token` | 获取 / 重置分享捕获令牌 |
| `POST` | `/api/inbox/[token]` | 免登录捕获一条任务，按 IP 30 次/分钟 |
| `POST` | `/api/templates/apply` | 应用场景模板，按「日期 + 标题」去重 |
| `GET` | `/api/calendar/export` | 导出 `.ics`（最多 2000 条） |
| `POST` | `/api/calendar/import` | 导入 `.ics`，返回 `imported` / `skipped` |

Aurora 新增接口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/import` | 导入备份：`{ backup, mode: 'merge' \| 'replace', confirmReplace? }`；10 MB 上限，覆盖模式必须二次确认，单事务写入，返回各表 `imported` / `skipped` |
| `GET` | `/api/auth/sessions` | 当前账号登录设备（最多 20 条，含当前设备标记）与最近 10 条登录事件 |
| `DELETE` | `/api/auth/sessions/[id]` | 撤销指定设备会话；撤销当前设备返回 `400 SESSION_CURRENT_CANNOT_REVOKE` |
| `GET` | `/api/notifications` | 最近 30 条通知（含已读状态） |
| `PATCH` | `/api/notifications` | 全部标记已读：`{ readAll: true }` |
| `PATCH` | `/api/notifications/[id]` | 单条标记已读 |

### MCP（Claude / ChatGPT 直连）

`mcp/` 是一个独立的 stdio MCP server，通过 HTTP 调上面这些接口，不参与 Next 构建：

```bash
# 依赖单独安装（根目录的 npm install 不会装 mcp/）
cd mcp && npm install && cd ..
npm run test:mcp   # 离线校验 14 个工具是否注册完整
npm run mcp        # 前台启动，供 Claude Desktop / Cursor 连接
```

Claude Desktop 配置示例：

```json
{
  "mcpServers": {
    "daymind": {
      "command": "node",
      "args": ["C:/Users/Lenovo/Desktop/DayMind/mcp/server.mjs"],
      "env": {
        "DAYMIND_BASE_URL": "http://127.0.0.1:3000",
        "DAYMIND_API_KEY": "dmak_xxx"
      }
    }
  }
}
```

Key 在设置页「智能体接入」创建，建议用 `write` scope；`read` scope 调写工具会返回明确的权限错误。工具清单与降级行为见 `mcp/README.md`。

账号接口的保护措施：

- 登录按 **IP（20 次 / 5 分钟）** 与 **邮箱（10 次 / 5 分钟）** 双重限流，登录成功解封该邮箱
- 注册按 IP 限制（5 次 / 小时），改密码按用户限制（5 次 / 5 分钟）
- 邮箱不存在时也会跑一次同开销的哈希校验，避免用响应时间探测账号是否存在
- 密码用 Node 内置 scrypt（N=16384, r=8, p=1）加随机盐；数据库里没有明文，也没有可逆加密
- API Key 只存 SHA-256 摘要、创建时明文仅返回一次、吊销立即生效，每个账号最多 5 把活跃 Key

`/api/chat` 的保护措施：

- 按 用户 + IP 限流：每分钟 20 次（进程内 Map，单实例有效）
- 请求体上限 32 KB
- 上游超时：本地 120 秒 / 云端 30 秒
- 仅在上游尚未输出任何增量时重试，最多 2 次
- AI 输出必须是 JSON，服务端用 Zod 校验；解析或校验失败时**不会清空已有任务**，只返回兜底文案并允许前端重试

## 架构要点

- **主题是语义 token 而非组件库**：Tailwind 4 CSS-first 定义 `--app-bg` / `--surface` / `--ink-*` / `--accent` 等变量，深色模式只在 `.dark` 作用域重定义 token 与 Tailwind 内建色板，因此既有工具类与业务组件不需要逐个改样式；具体色值与 `--app-glow-*` 光斑由 `globals.css` 集中维护。
- **服务端是唯一数据源**：Zustand 不再 `persist` 到 localStorage，启动时通过 `GET /api/state` 拉取快照；任务的增删改走 REST，先乐观更新，失败回滚。快照默认只取任务窗口（今天 -180 天 ~ 今天 +60 天 + 全部未完成任务）以控制体积，`?window=all` 保留旧的全量行为。
- **AI 计划替换语义**：生成某天计划时，只删除该天 `source = 'ai'` 且 `repeatRule = 'none'` 的条目；用户手写的任务与重复任务一律保留，与手写任务同名的计划条目会跳过并在回复里说明。
- **流式回复**：前端从 SSE 的 `delta` 快照中增量提取 `reply` 字段逐字上屏；完整 JSON 到齐后由服务端校验、落库并下发 `final`。
- **本地时间**：任务日期一律使用本地 `YYYY-MM-DD` 字符串，避免 `toISOString()` 造成跨时区偏移；提醒时间使用本地 `YYYY-MM-DDTHH:mm`。
- **天气是可降级增强**：天气读取失败时返回 `available: false`，前端隐藏卡片、AI 提示词省略天气段，不阻断规划；成功结果缓存 10 分钟，失败结果缓存 1 分钟。
- **日志**：主要接口输出单行 JSON 日志（`ts`、`scope`、`level`、`event`、`requestId` 及上下文字段），便于按请求串联检索。
- **写请求有来源守卫**：所有 `POST` / `PATCH` / `DELETE` 先校验 `Sec-Fetch-Site` 与 `Origin`/`Host`，挡掉跨站提交和 DNS rebinding；`curl` 等不带这两个头的调用不受影响。
- **请求体流式限额**：`readJsonBody` 边读边计数，超过上限立即取消读取，不会先把整个 body 读进内存再判断。
- **示例数据只播种一次**：`AppMeta` 记录 `seed:tasks:<userId>` / `seed:habits:<userId>`，用户删光示例数据后重启不会再被塞回来。
- **账号与会话**：密码用 scrypt 加随机盐哈希；登录后签发 256 位随机令牌，cookie 为 `HttpOnly` + `SameSite=Lax`（HTTPS 下自动加 `Secure`），数据库只存令牌的 SHA-256 摘要。会话 30 天过期，剩余不足 20 天时滑动续期；`resolveSession` 在最后活跃超过 5 分钟时刷新 `lastSeenAt`（写入失败忽略）。设置页可查看并撤销其它设备，当前设备被拒绝撤销并提示使用「退出登录」。
- **登录事件不阻塞登录**：密码与验证码登录在成功或 `catch` 分支追加 `LoginEvent`（时间、邮箱、IP、结果、失败原因），写入失败只记结构化日志，不改变登录响应。
- **备份导入是单事务**：`merge` 按 `(date, time, title)`、习惯名、目标标题、日记日期等业务键去重；`replace` 在同一个 `prisma.$transaction` 内按 Task → Habit → FocusSession → MoodLog → ChatMessage → Goal → JournalEntry 顺序清空再插入，任何错误整体回滚，且不删除账号、会话、API Key、AI Provider、通知与偏好。
- **通知已读状态落库**：`GET /api/notifications` 返回最近 30 条并附带 `read`；`PATCH /api/notifications` 的 `readAll` 是幂等的 `updateMany`，重复执行返回 `updated = 0`。
- **数据隔离是双层的**：查询与更新都带 `userId`（`where: { id, userId }`），别人的资源命中 P2025 后统一返回 404，不泄露存在性；表上还有 `userId` 外键 + 级联删除兜底。
- **账号模块用组合根装配**：`lib/auth/index.ts` 是唯一组装 `createAuthService({ prisma, hash, verify, issueSession })` 的地方，路由只依赖这个入口，密码哈希与会话签发可以在测试里替换。
- **错误码单一出处**：`lib/errors.ts` 的 `ERROR_CODES` 登记 83 个码（HTTP 状态 + 中文文案），`fail()` 的类型只接受注册表里的键；`npm run check:errors` 在 CI 里兜底扫描裸字符串。
- **请求级可观测性**：`lib/observability.ts` 为每个请求生成 `requestId`（或沿用 `x-request-id`），`finish()` 输出 `route / status / durationMs`，并对 password、cookie、token、验证码等字段脱敏；响应头回写 `x-request-id`。
- **状态分片与按需加载**：`app/store/slices/` 按域拆 7 个 slice（`useAppStore.ts` 只剩 29 行组合），非首屏的四个视图用 `next/dynamic` 懒加载；`e2e/performance.spec.ts` 用真实浏览器测量首屏脚本并守住 `bundle-budget.json` 的 `firstLoad`（当前登录页 150.4 KB、首页 164.7 KB，gzip 口径）。
- **两道体积门分工**：`check:bundle` 管 `.next/static` 总量（防失控），`e2e` 里的首屏门管用户实际下载量（防退化）；代码分割会让总量上涨但首屏下降，两个指标不能互相替代。

## 安全与部署

账号体系是 PostgreSQL 上的「个人账号」，不是面向公网的多租户认证服务。上线前的建议：

1. **默认只监听回环地址**：`npm run start:local`（等价于 `next start -H 127.0.0.1`）。需要局域网访问时再显式绑定网卡。
2. **对外暴露时必须启用 HTTPS**：会话 cookie 会按请求协议自动加 `Secure`，反向代理要转发 `X-Forwarded-Proto`（以及 `Host` / `X-Forwarded-Host`，否则写请求的来源守卫会把请求判为跨站）。
3. **邮件依赖外部 SMTP**：验证与找回需要 `SMTP_USER` / `SMTP_PASS`；QQ 邮箱要在「设置 → 账户」开启 SMTP 服务并生成授权码（不是登录密码）。邮件发送失败只影响验证与找回，不影响登录与日程功能。
4. **没有双因素、没有异地登录告警**：账号只存在于本机；设置页提供登录设备列表、会话撤销与最近登录事件（时间 / 邮箱 / IP / 结果 / 失败原因），但不做二次验证与主动告警。对外开放前建议在前面再加一层反向代理鉴权（Nginx basic auth、Cloudflare Access、Tailscale 等）。
5. **验证码安全**：6 位数字、HMAC-SHA256 存储、10 分钟过期、最多 5 次尝试；发送按账号（3 封/10 分钟）与 IP（10 封/小时）限流，找回密码对不存在的邮箱静默返回成功，避免枚举账号。
6. **响应头**：`next.config.ts` 统一下发 CSP（`frame-ancestors 'none'`、`object-src 'none'`）、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`，生产环境额外下发 HSTS，并关闭 `X-Powered-By`。
7. **配置自检**：`instrumentation.ts` 在进程启动时校验 `AI_*` 与邮件配置，输出 `config_ok` / `config_error`，并带上 `mailConfigured`；`GET /api/health` 同步返回 `aiConfigured` / `mailConfigured`，便于探活。
8. **备份与恢复**：设置页可导出当前账号的 `version: 2` JSON 备份，也可导入恢复。合并模式按业务键去重、可重复执行；覆盖模式必须在界面二次确认并在单事务内整体替换，失败回滚；文件超过 10 MB 或结构非法时直接拒绝，不写入任何数据。

## 已知限制

- **可访问性只覆盖关键路径**：登录/注册的 tab 语义与方向键、表单错误的 `aria-describedby`、提醒浮层的 live region 与按钮命名都有测试守着；主题切换按钮带 `aria-pressed`，命令面板与通知中心支持键盘操作；其余界面未做完整审计（没跑 axe，也没有键盘全流程回归）。
- **深色对比度靠 token 约束**：深色模式通过语义 token 与 Tailwind 内建色板覆盖实现，视觉上保证主要文字可读，但尚未跑全站对比度审计（目标 WCAG AA）。
- **E2E 默认复用本机浏览器**：Windows 用 `channel: 'msedge'`（本机已装 Edge 即可），其它平台退回 `chromium`；可用 `PW_CHANNEL=chrome|msedge|chromium` 覆盖。CI 里装 chromium 后设 `PW_CHANNEL=chromium`。
- **限流依赖 Redis（带回退）**：配置 `REDIS_URL` 后登录 / 注册 / 改密 / 发信、`/api/chat`、`/api/export` 等计数存 Redis，多实例共享；未配置或 Redis 不可用时自动回退进程内 Map（30 秒冷却后重连），回退期间多实例保护变弱。
- **AI 依赖外部服务**：本地 7B 模型推理较慢，偶尔会返回空回复或不合规 JSON；空回复会兜底为固定文案，不合规 JSON 不会改动任务。
- **环境变量校验时机**：启动时会打日志、`/api/health` 会暴露状态，但为了不让本地单机应用起不来，配置错误**不会阻止进程启动**，真正的失败仍发生在首次对话。
- **天气依赖外网**：优先请求 Open-Meteo（单次超时 4 秒），预报域名不可达时自动回退 wttr.in；全部失败只隐藏天气，不影响计划生成。
- **重复任务按 30 天展开**：不是循环规则 + 例外模型；编辑单条只影响当天，暂不支持整组编辑。
- **后台提醒依赖服务端进程**：配置 `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` 且 DayMind 服务（Node 进程）持续运行后，服务端每 20 秒扫描任务到点提醒与分段追提醒；浏览器需支持 Push API 并授权通知（Chrome/Edge 桌面、安装为 PWA 的浏览器；iOS Safari 需添加到主屏幕），补发窗口为 15 分钟（分段节点 10 分钟），过期不轰炸。
- **Electron 桌面壳通知**：主进程每 10 秒轮询 `DesktopNotification` 队列并弹系统原生通知，主窗口关闭但壳在托盘运行时仍可提醒；完全退出桌面壳后不再提醒（未做开机自启/常驻服务）。
- **安装包与数据库（独立 SQLite 链路）**：主项目开发/部署使用 PostgreSQL，桌面安装包单独保留 SQLite 版本：`npm run dist:desktop` 会临时用 `prisma/sqlite/schema.prisma` + `prisma/sqlite/migrations` 生成 SQLite Prisma Client 与模板库，构建 standalone 并打包后自动恢复 PostgreSQL Client 与构建产物；`npm run prepare:desktop` 只准备载荷不调用 electron-builder。SQLite 迁移在远程历史上追加了推送订阅、分段投递与桌面通知队列表，旧安装包数据可平滑升级。
- **PWA 安装入口只在生产环境出现**：开发环境不注册 Service Worker，`beforeinstallprompt` 不会触发；Service Worker 只缓存 `/_next/static` 与图标，不支持离线读写数据。
- **任务快照仍是整包下发**：默认窗口为「今天 -180 天 ~ 今天 +60 天 + 全部未完成任务」，`?window=all` 可拉全量；窗口内仍是一次性返回，尚未做分页。
- **通知没有推送通道**：通知中心只展示库中最近 30 条并维护已读状态，新通知依赖页面打开与现有业务写入，没有 Web Push 或后台提醒。
- **旧数据只归第一个注册账号**：升级后如果要保留原数据，请第一时间注册；后续注册的账号从空白（含 3 条示例任务/习惯）开始。
- **提交历史**：仓库历史已整理（约 40 个提交），文档内容以当前代码、迁移和配置为准；若需追溯更早过程请看本地归档。

## 参考与复用

账号模块的工程结构参考了 `eIsland` 的架构剖析文档（`docs/ARCHITECTURE_AND_REUSE_GUIDE.md`），按 Web / Next.js 的形态做了取舍：

| eIsland 的做法 | 在本项目的落地 |
| --- | --- |
| 组合根集中装配（`src/main/index.ts` 是唯一知道所有模块的地方） | `lib/auth/index.ts` 是唯一装配 `createAuthService({ prisma, hash, verify, issueSession })` 的地方，路由只依赖这个入口 |
| 一域一文件、契约与实现同位 | `lib/auth/` 下按 `password` / `session` / `credentials` / `service` / `guard` / `rate-limit` / `errors` 拆分，测试与实现同名相邻 |
| 渲染层只经 preload 门面调用主进程 | 前端只经 `lib/api.ts` 调后端，账号相关请求也收敛在这里，页面不直接 `fetch` |
| 外部接口用 token + 时间戳/随机数防重放 | 本项目是浏览器同源 cookie 会话，等价措施是 `SameSite=Lax` + `guardWrite` 的 Origin/`Sec-Fetch-Site` 校验 + 登录/注册限流 |
| 主进程持有敏感能力，渲染层不碰文件系统 | 密码哈希、会话签发、`userId` 过滤全部只在服务端（`lib/auth`、Route Handlers）执行，客户端拿不到哈希与令牌原文 |

没有照搬的部分：IPC 三通道、窗口几何状态机、原生插件与 .NET Sidecar —— 这些属于 Electron 桌面端能力，Web 版没有对应物。

## 相关文档

- [阶段规划与后续方向](docs/ROADMAP.md)
- [多智能体复用落地编排](docs/MULTI_AGENT_REUSE_PLAN.md)：eIsland 架构指南的复用审计、9 张任务卡与协作提示词
- [智能体接入指南](docs/AGENT_API.md)：用 API Key 让外部 agent 系统调用 DayMind 全部接口
- [智能体能力升级规划](docs/AGENT_UPGRADE_PLAN.md)：上下文注入、ops 指令、周洞察与 Key 接入的任务卡编排
