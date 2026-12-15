# DayMind · 温柔日程助手

DayMind 是一个本地优先（local-first）的个人日程与习惯助手。它通过对话理解你当天的状态与安排，生成可执行的任务计划，并提供任务管理、番茄专注、习惯打卡、提醒与数据洞察。业务数据保存在 PostgreSQL 中（本地用 Docker Compose 启动），AI 能力通过 OpenAI 兼容接口接入（默认本地 Ollama，也可切换到云端服务）。

> 阶段规划、已完成范围与后续方向见 [docs/ROADMAP.md](docs/ROADMAP.md)。

## 项目定位

- **给谁用**：希望用自然语言安排一天、又不想被复杂项目管理工具打扰的个人用户。
- **解决什么**：把「今天要做什么」从聊天变成结构化任务，并持续记录完成情况、专注时长、心情与习惯。
- **不做什么**：不是多人协作或团队项目管理工具；不做组织/权限/共享，只支持同一实例上的多个独立个人账号。

## 功能概览

- **账号与登录**：注册需要 **账号 + 密码 + 邮箱 + 邮箱验证码** 四项；登录支持 **账号/邮箱 + 密码**，也支持 **邮箱验证码登录**（免密码）。账号名 3–20 位字母/数字/下划线/短横线，统一小写存储；会话在 HttpOnly cookie 中，数据按 `userId` 隔离。从旧版本升级时，第一个注册的账号会自动接管原来的任务、习惯与对话。
- **邮箱验证与找回密码**：通过 QQ 邮箱 SMTP 发送 6 位验证码；验证后邮箱可用于「忘记密码」重置，重置成功会让所有设备下线。验证码只存 HMAC 摘要，10 分钟有效、最多尝试 5 次，发送按账号与 IP 限流。
- **AI 对话规划**：在「今日计划」里描述安排或心情，AI 返回一段回复，并在需要时生成目标日期的任务计划；支持流式逐字输出、失败重试、重新生成当天计划。客户端会上报本地时间，模型不会把今天的任务排到已经过去的时间（越界的条目会被剔除并在回复里说明）。
- **AI 操作与删除撤销**：模型可以完成、改期、删除任务，打卡习惯、创建重复任务或调整偏好。删除会先写入 10 分钟有效的撤销快照，聊天界面出现「撤销」按钮，点击即可连同子任务一起恢复。
- **任务管理**：新建、编辑、删除、勾选完成；支持日期、开始时间、优先级、预计时长、地点、时长描述、提醒时间和描述。
- **重复任务**：新建时可选择每天 / 工作日 / 每周，系统会展开为未来 30 天的独立任务条目，可逐天完成或删除。
- **子任务清单**：为任务添加检查项，任务卡片显示完成进度。
- **提醒**：任务到点后弹出应用内提示，可播放提示音、发系统通知，并支持「5 分钟后」稍后提醒；配置 VAPID 后由服务端调度器通过 **Web Push** 推送到已订阅设备，页面/浏览器关闭后仍能收到系统通知。
- **番茄专注**：从任务详情启动 25 分钟专注，结束后落库真实专注记录。
- **习惯打卡**：创建习惯、选择图标与配色、查看近 14 天打卡格与连续天数。
- **桌面灵动岛**：`desktop/` 是 Electron 悬浮窗壳，透明置顶、默认点击穿透，浮在所有应用之上；`npm run desktop` 启动，托盘可退出。详见 `desktop/README.md`。
- **页面内灵动岛**：屏幕顶部中央的悬浮胶囊（桌面端 ≥768px 显示）。收起时显示下一项任务与倒计时，悬停放大、点击展开今日待办、再点「更多」进入完整面板：任务勾选、习惯打卡、近 7 天完成度、25 分钟专注、快速添加任务、「问 AI」与打开今日计划。支持水平拖拽并记忆位置、锁定不收起、`Esc` 逐级回退、点击外部收起；任务到点或专注进行中会高亮提示。
- **日历视图**：按月浏览任务，点击任务直接进入编辑。
- **数据洞察**：任务完成率、已完成任务预计时长、真实专注时长、连续完成天数、当前能量环与近 7 天能量趋势。
- **晚间复盘**：基于当天任务完成情况与专注记录，让 AI 生成一段不超过 160 字的复盘，不修改计划。
- **天气感知**：聊天页顶部显示今日天气（Open-Meteo 优先，失败自动回退 wttr.in，免 Key）；生成计划时把目标日期天气拼入系统提示，并在设置页配置城市。
- **系统设置**：昵称、AI 沟通语调、详细模式、桌面通知权限、提醒提示音、本机数据统计、全量数据导出、PWA 安装入口、智能体接入（API Key 创建与吊销）。
- **智能体接入**：在设置页创建 `dmak_` API Key 后，外部脚本或另一个 agent 可用 `Authorization: Bearer` 调用全部业务接口，详见 [docs/AGENT_API.md](docs/AGENT_API.md)。
- **PWA**：生产构建下可安装到桌面 / 手机主屏幕；Service Worker 缓存静态资源并处理 Web Push 的 `push` / `notificationclick`，页面与 API 始终走网络。
- **快捷键**：`N` 新建任务，`/` 跳到今日视图并聚焦聊天输入框。

## 技术栈

| 层次 | 选型 | 说明 |
| --- | --- | --- |
| 应用框架 | Next.js 16.2.4（App Router） | 页面与 Route Handlers 同仓；API 使用 Node.js runtime |
| UI | React 19.2.4 + Tailwind CSS 4 + tw-animate-css | 自定义玻璃拟态界面，无组件库 |
| 状态 | Zustand 5 | 单一 store，服务端快照为唯一数据源 |
| 校验 | Zod 4 | 请求体、AI 输出、任务/习惯字段、账号凭据统一校验 |
| 认证 | Node `crypto`（scrypt）+ 数据库会话 | 无第三方认证依赖；HttpOnly cookie，库里只存令牌摘要 |
| 邮件 | nodemailer 7 + SMTP（QQ 邮箱） | 邮箱验证与找回密码；发送失败统一降级为 503，不影响主流程 |
| 数据库 | PostgreSQL 16 + Prisma 6.19.3 | 本地 `docker compose` 启动，多账号共用、按 `userId` 隔离 |
| 限流 | Redis 7（ioredis）+ 进程内回退 | 固定窗口计数共享存储，多实例生效；未配置或故障时回退进程内 Map |
| AI | OpenAI 兼容 Chat Completions | 默认 Ollama `qwen2.5:7b`，可切换云端 |
| 天气 | Open-Meteo + wttr.in（均免 Key） | 地理编码 + 日预报；主源失败自动切换备用源，全部失败时静默降级 |
| 图标 | lucide-react 1.8 | 任务与习惯图标按名称映射 |
| 后台提醒 | web-push 3 + Service Worker Push | 服务端进程内调度（20s 轮询、15 分钟补发窗口），`Task.reminderNotifiedFor` 原子认领 + `PushSubscription` 订阅表 |
| 测试 | Vitest 3.2.7 + Testing Library + Playwright 1.65 | 单元 / 组件（jsdom）+ E2E（Windows 用本机 Edge，CI 用 chromium，`PW_CHANNEL` 可覆盖） |
| 代码质量 | ESLint 9 + eslint-config-next、TypeScript 5 strict | `npm run lint`、`npm run typecheck`、`npm run build` |
| CI | GitHub Actions | 迁移、lint、typecheck、错误码契约、测试、构建、体积预算 |

## 目录结构

```text
daymind-agent/
├─ app/
│  ├─ api/                     # Route Handlers（auth、chat、tasks、habits、focus、mood、weather、state 等）
│  ├─ components/
│  │  ├─ views/                # ChatView、CalendarView、InsightsView、HabitsView、SettingsView
│  │  ├─ AppShell.tsx          # 登录后的主界面与快捷键
│  │  ├─ AccountSection.tsx    # 设置页账号区：邮箱、改密码、退出登录
│  │  ├─ FocusTimer.tsx        # 番茄钟浮层与专注落库
│  │  ├─ ReminderWatcher.tsx   # 任务提醒轮询、通知、提示音、稍后提醒
│  │  ├─ RightPanel.tsx        # 能量/情绪、今日进度、任务详情（≥1280px 显示）
│  │  ├─ ScheduleCard.tsx      # 任务卡片
│  │  ├─ Sidebar.tsx           # 桌面侧边导航
│  │  ├─ TaskEditor.tsx        # 新建/编辑任务弹窗（含重复规则、子任务）
│  │  ├─ WeatherCard.tsx       # 聊天页顶部天气卡片
│  │  ├─ PushSetup.tsx         # 已授权时订阅 Web Push 并登记到服务端
│  │  └─ PWASetup.tsx          # 生产环境注册 Service Worker
│  ├─ login/                   # 登录/注册页（服务端判会话 + 客户端表单）
│  ├─ store/                   # Zustand：useAppStore 组合 + slices/*（ui/auth/task/chat/preference/focus/editor）
│  ├─ layout.tsx               # 字体、metadata、manifest、PWA 注册
│  ├─ page.tsx                 # 服务端会话校验，未登录跳 /login
│  ├─ error.tsx                # 路由级错误边界
│  ├─ manifest.ts              # /manifest.webmanifest
│  ├─ types.ts                 # 前端领域类型
│  └─ globals.css              # Tailwind 与全局样式
├─ lib/
│  ├─ api.ts                   # 前端 API 客户端（含 SSE 流式解析）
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
│  ├─ rate-limit.ts            # 限流统一入口：Redis 固定窗口 + 进程内回退
│  ├─ redis.ts                 # Redis 共享连接（按 REDIS_URL 懒连接，失败冷却 30s）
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
│  ├─ schema.prisma            # 14 个模型
│  └─ migrations/              # Postgres 基线迁移（单份 init）
├─ public/
│  ├─ icon-512.png             # PWA 图标
│  └─ sw.js                    # 静态资源缓存 + Web Push 通知 Service Worker
├─ .github/workflows/ci.yml    # CI
├─ scripts/                    # check-error-codes.mjs / check-bundle-budget.mjs
├─ e2e/                        # Playwright 主链路 + 首屏体积门（独立 e2e.db + 本地 SMTP sink）
├─ docker-compose.yml          # 本地 PostgreSQL 16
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
- PostgreSQL 16 + Redis 7（推荐 `docker compose up -d` 一键启动）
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
# 本地 Ollama（默认，无需 Key）
AI_API_URL=http://127.0.0.1:11434/v1/chat/completions
AI_API_KEY=
AI_MODEL=qwen2.5:7b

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
| `AI_API_KEY` | 本地可空 | 空字符串 | 本地 Ollama 不校验；非本地地址未配置 Key 时校验失败 |
| `AI_MODEL` | 否 | `qwen2.5:7b` | 模型名，原样传给上游 |
| `DATABASE_URL` | 是 | `postgresql://daymind:daymind@127.0.0.1:5432/daymind?schema=public` | PostgreSQL 连接串（`docker-compose.yml` 默认值） |
| `REDIS_URL` | 否 | 空（回退进程内限流） | Redis 连接串，如 `redis://127.0.0.1:6379/0`；配置后登录/注册/改密/发信、`/api/chat`、`/api/export` 的限流计数统一存 Redis，多实例共享；连接失败自动回退进程内限流并告警 |
| `WEATHER_CITY` | 否 | `北京` | 天气默认城市；设置页填写城市后优先使用用户配置 |
| `SMTP_HOST` | 否 | `smtp.qq.com` | SMTP 服务器；QQ 邮箱用默认值即可 |
| `SMTP_PORT` | 否 | `465` | 465 = 直接 TLS，587 = STARTTLS |
| `SMTP_SECURE` | 否 | 端口为 465 时 true | 是否直接使用 TLS |
| `SMTP_USER` | 邮件功能必填 | 无 | 完整发件邮箱地址，例如 `3145981955@qq.com` |
| `SMTP_PASS` | 邮件功能必填 | 无 | 邮箱**授权码**，不是登录密码 |
| `SMTP_FROM` | 否 | 同 `SMTP_USER` | 发件人展示名，QQ 邮箱要求发件地址与账号一致 |
| `AUTH_SECRET` | 否 | 进程内随机 | 验证码 HMAC 密钥；固定后重启不会让未使用的验证码失效 |
| `VAPID_PUBLIC_KEY` | 后台推送必填 | 空 | Web Push 公钥（base64url）；与私钥任一为空时后台推送不启用 |
| `VAPID_PRIVATE_KEY` | 后台推送必填 | 空 | Web Push 私钥，属于敏感配置，不要提交到仓库 |
| `VAPID_SUBJECT` | 否 | `mailto:admin@daymind.local` | VAPID 联系人标识（mailto: 或 https URL） |

校验行为：

- 环境变量在**首次 AI 请求**时通过 `lib/env.ts` 懒加载校验，而不是进程启动时；校验失败返回 `500 SERVER_MISCONFIGURED`，日志中带具体字段原因。
- 本地模型上游超时为 120 秒，云端为 30 秒；前端聊天请求超时为 130 秒。
- 上游不支持 `response_format: json_object` 时（HTTP 400 且报错提到该字段），会去掉该参数重试一次。
- `SMTP_USER` / `SMTP_PASS` 任一为空即视为「邮件未配置」：验证与找回接口返回 `503 MAIL_NOT_CONFIGURED`，注册与登录不受影响。
- `AUTH_SECRET` 留空时每个进程随机生成，重启会让 10 分钟内未使用的验证码失效；生产环境建议固定。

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
| `Session` | 会话：只存令牌 SHA-256 摘要、过期时间、UA |
| `ApiKey` | 外部智能体凭证：`dmak_` 令牌的 SHA-256 摘要、展示前缀、最近使用与吊销时间 |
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
| `AppMeta` | 应用级键值标记，目前用于「示例数据只播种一次」 |

除 `User` / `Session` / `AppMeta` 外，所有业务表都带 `userId` 外键（`onDelete: Cascade`），接口层再按当前会话过滤一次，双重保证不会读到别人的数据。

迁移目录：

```text
prisma/migrations/
├─ 20261215202500_init                         # PostgreSQL 基线：全部 14 个模型一次建好
└─ migration_lock.toml                         # provider = "postgresql"
```

> 迁移历史说明：切换到 PostgreSQL 时，旧的 SQLite 迁移 SQL 不能复用，已合并为一份 Postgres 基线迁移（历史迁移保留在 git 历史中）。旧 SQLite `prisma/dev.db` 中的数据不会自动导入 PostgreSQL，需要时用设置页导出 JSON 或写脚本按外键顺序导入。

常用命令：

```bash
npm run db:migrate    # prisma migrate dev，创建并应用迁移
npm run db:studio     # Prisma Studio 查看/编辑数据
npx prisma migrate deploy   # 仅应用已有迁移（CI/生产）
npx prisma generate         # 重新生成 Client（npm install 后自动执行）
```

当前 schema 与迁移已全部面向 PostgreSQL；新增迁移直接用 `npm run db:migrate` 生成。

## 测试与构建

```bash
npm run lint          # ESLint
npm run typecheck     # tsc --noEmit
npm run check:errors  # 错误码契约：路由只允许引用 lib/errors.ts 的注册表
npm test              # Vitest，当前 25 个文件 / 197 个用例（含 26 个组件测试）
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
- `lib/rate-limit.test.ts`：固定窗口限流、窗口重置与内存上限；Redis Lua 计数与 key 前缀、reset；Redis 失败回退进程内
- `lib/reminders/core.test.ts`：到期判定（完成/未到点/窗口过期/已推送）、推送载荷、订阅投递、无订阅不认领、多实例认领冲突、410/累计失败清理订阅
- `lib/weather.test.ts`：天气代码映射、城市解析、缓存、超时与失败降级、提示词格式化
- `lib/auth/password.test.ts`：scrypt 哈希格式、正误密码、随机盐、篡改哈希与参数上限
- `lib/auth/credentials.test.ts`：邮箱归一化、密码长度策略、昵称与改密 schema
- `lib/auth/session.test.ts`：会话令牌随机性、只存摘要、30 天过期
- `lib/auth/codes.test.ts`：验证码生成、HMAC 摘要与用途隔离
- `lib/mail/config.test.ts`：SMTP 默认值、必填项与端口回落
- `lib/mail/templates.test.ts`：验证/重置邮件内容与昵称转义
- `app/components/__tests__/islandUtils.test.ts`：灵动岛四态尺寸、拖拽夹取、`Esc` 回退与到点判定
- `app/components/__tests__/TaskEditor.test.tsx`：空标题拦截、新建/编辑、子任务增删勾选
- `app/components/__tests__/AuthForm.test.tsx`：登录、注册长度校验、忘记密码三步
- `app/components/__tests__/AccountSection.test.tsx`：未验证/已验证状态、发码与确认
- `app/components/__tests__/ReminderWatcher.test.tsx`：到期提醒、localStorage 去重、已完成不提醒
- `app/components/__tests__/AuthForm.test.tsx` 内的 a11y 用例：tab/panel 关联、方向键切换、`aria-describedby` 指向出错字段
- `e2e/auth|tasks|password-reset|export|api-keys|island.spec.ts`：注册进首页、新建→完成→刷新、登录失败、忘记密码、导出、API Key 全链路、灵动岛展开与收起（独立 e2e.db + 本地 SMTP sink）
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
| `GET` | `/api/state` | 加载当前账号的任务、对话历史（最多 100 条，按创建时间正序）、偏好、能量、心情、账号信息 |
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
| `GET` | `/api/export` | 当前账号的全量 JSON 备份下载（不走统一 envelope） |

账号接口的保护措施：

- 登录按 **IP（20 次 / 5 分钟）** 与 **邮箱（10 次 / 5 分钟）** 双重限流，登录成功解封该邮箱
- 注册按 IP 限制（5 次 / 小时），改密码按用户限制（5 次 / 5 分钟）
- 邮箱不存在时也会跑一次同开销的哈希校验，避免用响应时间探测账号是否存在
- 密码用 Node 内置 scrypt（N=16384, r=8, p=1）加随机盐；数据库里没有明文，也没有可逆加密
- API Key 只存 SHA-256 摘要、创建时明文仅返回一次、吊销立即生效，每个账号最多 5 把活跃 Key

`/api/chat` 的保护措施：

- 按 用户 + IP 限流：每分钟 20 次（Redis 共享计数；未配置或故障时回退进程内 Map）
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
- **日志**：主要接口输出单行 JSON 日志（`ts`、`scope`、`level`、`event`、`requestId` 及上下文字段），便于按请求串联检索。
- **写请求有来源守卫**：所有 `POST` / `PATCH` / `DELETE` 先校验 `Sec-Fetch-Site` 与 `Origin`/`Host`，挡掉跨站提交和 DNS rebinding；`curl` 等不带这两个头的调用不受影响。
- **请求体流式限额**：`readJsonBody` 边读边计数，超过上限立即取消读取，不会先把整个 body 读进内存再判断。
- **示例数据只播种一次**：`AppMeta` 记录 `seed:tasks:<userId>` / `seed:habits:<userId>`，用户删光示例数据后重启不会再被塞回来。
- **账号与会话**：密码用 scrypt 加随机盐哈希；登录后签发 256 位随机令牌，cookie 为 `HttpOnly` + `SameSite=Lax`（HTTPS 下自动加 `Secure`），数据库只存令牌的 SHA-256 摘要。会话 30 天过期，剩余不足 20 天时滑动续期。
- **数据隔离是双层的**：查询与更新都带 `userId`（`where: { id, userId }`），别人的资源命中 P2025 后统一返回 404，不泄露存在性；表上还有 `userId` 外键 + 级联删除兜底。
- **账号模块用组合根装配**：`lib/auth/index.ts` 是唯一组装 `createAuthService({ prisma, hash, verify, issueSession })` 的地方，路由只依赖这个入口，密码哈希与会话签发可以在测试里替换。
- **错误码单一出处**：`lib/errors.ts` 的 `ERROR_CODES` 登记 59 个码（HTTP 状态 + 中文文案），`fail()` 的类型只接受注册表里的键；`npm run check:errors` 在 CI 里兜底扫描裸字符串。
- **请求级可观测性**：`lib/observability.ts` 为每个请求生成 `requestId`（或沿用 `x-request-id`），`finish()` 输出 `route / status / durationMs`，并对 password、cookie、token、验证码等字段脱敏；响应头回写 `x-request-id`。
- **状态分片与按需加载**：`app/store/slices/` 按域拆 7 个 slice（`useAppStore.ts` 只剩 29 行组合），非首屏的四个视图用 `next/dynamic` 懒加载；`e2e/performance.spec.ts` 用真实浏览器测量首屏脚本并守住 `bundle-budget.json` 的 `firstLoad`（当前登录页 150.4 KB、首页 164.7 KB，gzip 口径）。
- **两道体积门分工**：`check:bundle` 管 `.next/static` 总量（防失控），`e2e` 里的首屏门管用户实际下载量（防退化）；代码分割会让总量上涨但首屏下降，两个指标不能互相替代。

## 安全与部署

账号体系是 PostgreSQL 上的「个人账号」，不是面向公网的多租户认证服务。上线前的建议：

1. **默认只监听回环地址**：`npm run start:local`（等价于 `next start -H 127.0.0.1`）。需要局域网访问时再显式绑定网卡。
2. **对外暴露时必须启用 HTTPS**：会话 cookie 会按请求协议自动加 `Secure`，反向代理要转发 `X-Forwarded-Proto`（以及 `Host` / `X-Forwarded-Host`，否则写请求的来源守卫会把请求判为跨站）。
3. **邮件依赖外部 SMTP**：验证与找回需要 `SMTP_USER` / `SMTP_PASS`；QQ 邮箱要在「设置 → 账户」开启 SMTP 服务并生成授权码（不是登录密码）。邮件发送失败只影响验证与找回，不影响登录与日程功能。
4. **没有双因素、没有异地登录告警**：账号只存在于本机；对外开放前建议在前面再加一层反向代理鉴权（Nginx basic auth、Cloudflare Access、Tailscale 等）。
5. **验证码安全**：6 位数字、HMAC-SHA256 存储、10 分钟过期、最多 5 次尝试；发送按账号（3 封/10 分钟）与 IP（10 封/小时）限流，找回密码对不存在的邮箱静默返回成功，避免枚举账号。
6. **响应头**：`next.config.ts` 统一下发 CSP（`frame-ancestors 'none'`、`object-src 'none'`）、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`，生产环境额外下发 HSTS，并关闭 `X-Powered-By`。
7. **PostgreSQL 备份**：业务数据在 PostgreSQL 中，定期用 `pg_dump` 或云数据库快照备份；设置页的 JSON 导出只覆盖当前账号。
8. **配置自检**：`instrumentation.ts` 在进程启动时校验 `AI_*` 与邮件配置，输出 `config_ok` / `config_error`，并带上 `mailConfigured`；`GET /api/health` 同步返回 `aiConfigured` / `mailConfigured`，便于探活。
9. **导出**：设置页可导出当前账号的 JSON 全量备份；目前没有导入入口，恢复需要手动处理数据库或等待后续版本。

## 已知限制

- **可访问性只覆盖关键路径**：登录/注册的 tab 语义与方向键、表单错误的 `aria-describedby`、提醒浮层的 live region 与按钮命名都有测试守着；其余界面未做完整审计（没跑 axe，也没有键盘全流程回归）。
- **E2E 默认复用本机浏览器**：Windows 用 `channel: 'msedge'`（本机已装 Edge 即可），其它平台退回 `chromium`；可用 `PW_CHANNEL=chrome|msedge|chromium` 覆盖。CI 里装 chromium 后设 `PW_CHANNEL=chromium`。
- **限流依赖 Redis（带回退）**：配置 `REDIS_URL` 后登录 / 注册 / 改密 / 发信、`/api/chat`、`/api/export` 的计数都存在 Redis，多实例共享；Redis 未配置或暂时不可用时会自动回退到进程内 Map（30 秒冷却后重连）。回退期间各实例独立计数，多实例下的保护会变弱，生产环境应保证 Redis 可用并监控回退日志 `[rate-limit] Redis 不可用`。
- **AI 依赖外部服务**：本地 7B 模型推理较慢，偶尔会返回空回复或不合规 JSON；空回复会兜底为固定文案，不合规 JSON 不会改动任务。
- **环境变量校验时机**：启动时会打日志、`/api/health` 会暴露状态，但为了不让本地单机应用起不来，配置错误**不会阻止进程启动**，真正的失败仍发生在首次对话。
- **天气依赖外网**：优先请求 Open-Meteo（单次超时 4 秒），预报域名不可达时自动回退 wttr.in；全部失败只隐藏天气，不影响计划生成。
- **重复任务按 30 天展开**：不是循环规则 + 例外模型；编辑单条只影响当天，暂不支持整组编辑。
- **后台提醒依赖服务端进程与 Web Push**：需要配置 `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`，且 DayMind 服务（Node 进程）持续运行；浏览器需支持 Push API 并授权通知（Chrome/Edge 桌面、安装为 PWA 的浏览器；iOS Safari 需添加到主屏幕）。服务端每 20 秒扫描，超过 15 分钟未补发的不再推送；分段追提醒（`chunkReminders`）仍只在页面打开时工作。Electron 桌面壳不订阅 Web Push，壳内页面依靠 `ReminderWatcher`。
- **PWA 安装入口只在生产环境出现**：开发环境不注册 Service Worker，`beforeinstallprompt` 不会触发；Service Worker 只缓存 `/_next/static` 与图标，并处理 Web Push，不支持离线读写数据。
- **只有导出，没有导入**：`/api/export` 可下载当前账号的 JSON 备份，尚未提供恢复入口。
- **日历仅月视图**：界面上的「周」切换目前只是展示，不改变视图。
- **`/api/state` 返回全部任务与最近 100 条对话**：多年使用后快照会变大，后续需要按时间窗口分页。
- **旧数据只归第一个注册账号**：升级后如果要保留原数据，请第一时间注册；后续注册的账号从空白（含 3 条示例任务/习惯）开始。
- **仓库提交历史很短**：`git log` 只有脚手架与早期 API 接入两个提交，P2 之后的大部分实现仍以工作区文件为准；文档内容以代码、迁移和配置为依据。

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
