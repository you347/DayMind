# DayMind 阶段规划

## 文档说明

- 本文记录 DayMind 截至 **2026-12-02** 的已完成阶段、当前基线与后续方向。
- 依据：当前工作区代码、`prisma/migrations`、`package.json`、`next.config.ts`、CI 配置与 `git log`。
- 仓库已有 27 个提交（截至 2026-11-29），覆盖脚手架、账号体系、智能体接入、灵动岛与桌面壳；阶段划分仍以迁移目录和代码现状为准。
- 本文只做规划，不代表已排期；未完成项需要在动手前单独确认范围与验收标准。

## 阶段总览

| 阶段 | 主题 | 状态 | 依据 |
| --- | --- | --- | --- |
| P0 | create-next-app 脚手架 | 已完成 | 提交 `6f2b15e`（2026-04-20） |
| P1 | AI 对话接入与日程增删改 | 已完成 | 提交 `1a8347e`（2026-05-08） |
| P2 | 服务端持久化与工程化 | 已完成 | Prisma、`lib/*`、CI、测试 |
| P3-A | 流式回复、专注会话、模型空回复兜底 | 已完成 | `app/api/chat/route.ts`、`FocusTimer.tsx`、`lib/replyStream.ts` |
| P3-B | 晚间复盘、心情历史、能量趋势 | 已完成 | `mode: 'review'`、`MoodLog`、`InsightsView.tsx` |
| P3-C | 习惯打卡与子任务 | 已完成 | `Habit` / `HabitCheck` / `Subtask`、`HabitsView.tsx` |
| P3-D | PWA 与数据导出 | 已完成 | `app/manifest.ts`、`public/sw.js`、`/api/export` |
| P4-A | 重复任务与提醒增强 | 已完成 | 迁移 `20261116183000_add_repeat_rule_and_reminder_sound` |
| P4-B | 天气感知与规划增强 | 已完成 | `lib/weather.ts`、`/api/weather`、迁移 `20261116190000_add_preference_city` |
| P4-C | 账号体系与多用户数据隔离 | 已完成 | `lib/auth/*`、`app/login`、迁移 `20261117193000_add_auth` |
| P4-D | 智能体上下文、ops 操作、删除撤销与 API Key 接入 | 已完成 | `lib/chat/*`、`app/api/keys/*`、迁移 `20261119140336_add_api_keys` / `20261129130444_add_task_deletion` |
| P4-E | 灵动岛（Web）与 Electron 桌面壳 | 已完成 | `DynamicIsland.tsx`、`app/island/*`、`desktop/*` |
| P5 | 可靠性、部署与体验增强 | 进行中（P5-A 部分完成） | 见「后续方向」 |
| P6 | 云端模型、日程自愈与平台入口（V3） | 已完成 | `docs/AGENT_V3_PLAN.md`、迁移 `20261125224000_add_v3_provider_journal_goal` |
| P7 | Aurora 升级：主题、命令面板、周视图、备份导入、会话安全、通知中心、洞察增强、每日仪式、快照窗口化 | 已完成（2026-12-02） | `lib/theme.ts`、`CommandPalette.tsx`、`CalendarView` 周视图、`/api/import`、`/api/auth/sessions`、`NotificationCenter.tsx`、`lib/insights.ts`、`DailyRitualCard.tsx`、`GET /api/state` 窗口 |

## 已完成阶段

### P0 · 脚手架

**目标**：建立可运行的 Next.js App Router 工程。

**交付**

- `create-next-app` 初始化，TypeScript + Tailwind CSS + ESLint。
- 基础布局与全局样式。

**说明**：此时仍是模板状态，README 也是 create-next-app 默认内容。

### P1 · AI 对话接入与日程增删改

**目标**：让用户通过自然语言生成日程，并能对任务做基本增删改。

**交付**

- `POST /api/chat` 雏形：把用户消息发给 OpenAI 兼容模型，解析回复。
- 日程列表、任务卡片与勾选完成。
- 早期界面骨架（侧边栏、主内容区、右侧面板）。

**说明**：当时的业务数据在客户端持久化；当前代码已改为服务端 SQLite 快照，Zustand 不再 `persist` 业务数据。

### P2 · 服务端持久化与工程化

**目标**：从「前端本地状态 + 不可靠文本解析」升级为可维护的单用户本地服务。

**交付**

- **数据层**：Prisma 6 + SQLite（`prisma/dev.db`），初始迁移 `20261024035200_init`；`Task`、`ChatMessage`、`Preference` 落地。
- **API 层**：`/api/state` 一次性快照；任务、偏好 CRUD；统一 `{ ok, data }` / `{ ok, error }` envelope；32 KB 请求体限制；结构化 JSON 日志。
- **状态层**：Zustand 单一 store，启动 `bootstrap()` 拉快照；CRUD 乐观更新 + 失败回滚。
- **AI 可靠性**：`response_format: json_object`；服务端 Zod 校验；模型不支持 JSON 模式时自动去掉参数重试；解析失败只返回兜底文案，不清空任务；按 IP 限流（20 次/分钟）；本地 120 秒 / 云端 30 秒上游超时；前端 130 秒超时。
- **配置与质量**：`lib/env.ts` 环境变量校验与 URL 归一化；Vitest 单元测试；GitHub Actions CI（迁移、lint、test、build）。

### P3-A · 流式回复与专注会话

**目标**：减少等待焦虑，并让专注时长成为真实数据。

**交付**

- `POST /api/chat` 支持 `stream: true`，以 SSE 下发：
  - `delta`：累计原文快照；
  - `final`：校验、落库后的完整结果；
  - `error`：失败信息。
- 前端 `lib/replyStream.ts` 从可能不完整的 JSON 中增量提取 `reply` 字段，逐字上屏；未收到增量前失败可重试，已上屏后中途失败只提示错误。
- `FocusSession` 表与 `/api/focus`：番茄钟完成或中途停止都记录，不足 3 秒视为误触不落库。
- 针对 `qwen2.5:7b` 偶发空回复，`buildChatResult` 在 `trim()` 后回退固定文案。
- `aiTaskSchema` 的 `duration` / `location` 接受 `null`，避免本地模型返回 `null` 时整轮计划被 schema 拒绝。

### P3-B · 晚间复盘与统计增强

**目标**：让 AI 不只做计划，也能基于当天真实数据做复盘。

**交付**

- `chatRequestSchema.mode` 增加 `review`；复盘时服务端加载当天任务与专注记录，拼入系统提示；即使模型越权输出 `plan` 也会被忽略；回复限制 160 字。
- `MoodLog` 表：每次 AI 产出 `meta` 时追加心情/能量历史；`GET /api/mood?days=` 返回历史数据。
- 前端「复盘今天」按钮；`InsightsView` 增加近 7 天能量趋势迷你条形图。

### P3-C · 习惯打卡与子任务

**目标**：覆盖日程之外的两类高频记录：每日习惯与任务内检查项。

**交付**

- `Habit` / `HabitCheck`：`habitId + date` 唯一；`/api/habits` 首次访问播种 3 个示例习惯；打卡历史只取最近 90 天。
- `HabitsView`：创建习惯（8 个图标、5 种配色）、近 14 天打卡格、连续天数、删除。
- `Subtask`：任务内检查项，按 `position` 排序；任务卡片显示 `☑ 已完成/总数`；`TaskEditor` 支持增删改子任务。
- 子任务接口统一返回完整父任务，前端整条替换，避免局部状态不一致。

### P3-D · PWA 与数据导出

**目标**：让应用可安装，并让本地数据可带走。

**交付**

- `app/manifest.ts`：`/manifest.webmanifest`，`display: standalone`，主题色 `#3B82F6`。
- `public/sw.js`：只缓存 `/_next/static` 与 `/icon-512.png`，页面和 API 一律走网络；`PWASetup` 仅在生产环境注册。
- `app/layout.tsx`：manifest、图标、`appleWebApp`、`themeColor`。
- `GET /api/export`：直接返回带 `Content-Disposition` 的 JSON 备份（任务含子任务、习惯含全部打卡、专注、心情、对话、偏好与 counts）。
- `SettingsView`：导出按钮与「安装应用」卡片（仅 `beforeinstallprompt` 可用时出现）。

### P4-A · 重复任务与提醒增强

**目标**：支持日常重复安排，并补齐提醒体验。

**交付**

- `Task.repeatRule`：`none | daily | weekdays | weekly`；新建时用 `lib/repeat.ts` 展开为未来 30 天的独立任务行，提醒时间按天偏移。
- AI 重新规划时只删除 `repeatRule = 'none'` 的当天任务，保留重复条目；编辑单条只影响当天。
- `POST /api/tasks` 返回 `TaskData[]`，前端 `addTask` 适配数组。
- `Preference.reminderSound` 与 `lib/chime.ts`：Web Audio 合成双音；`ReminderWatcher` 在首次 `pointerdown` 解锁音频；toast 增加「5 分钟后」稍后提醒；通知点击聚焦窗口。
- 修复潜在 bug：`taskDraftSchema.partial()` 会把默认值带进 PATCH，导致勾选完成时覆盖字段；改为共用无默认值的 `taskFieldsSchema`，并有测试锁定。
- 迁移 `20261116183000_add_repeat_rule_and_reminder_sound`。

### P4-B · 天气感知与规划增强

**目标**：让计划考虑目标日期的天气，同时把天气当作可降级增强，而不是主流程依赖。

**交付**

- `lib/weather.ts`：Open-Meteo 地理编码 + 日预报（免 Key），预报源失败时自动回退 wttr.in（经纬度查询，WWO 天气码映射）；4 秒超时；成功缓存 10 分钟、失败缓存 1 分钟；根据降水与温度生成安排建议。
- 城市优先级：设置页偏好 `city` > 服务端 `WEATHER_CITY` > 默认「北京」。
- `Preference.city` 字段与迁移 `20261116190000_add_preference_city`；`SettingsView` 增加天气城市输入。
- `GET /api/weather`：`?city=` 优先，否则读偏好；任何失败都返回 `available: false`。
- `WeatherCard`：聊天页顶部显示城市、天气、温度区间、降水概率与建议；不可用时整体隐藏。
- `POST /api/chat` 的 plan 模式把目标日期天气拼入系统提示，要求模型在安排与回复中自然考虑天气；review 模式不注入天气。
- `lib/weather.test.ts`：9 个用例覆盖映射、城市解析、缓存、超时与失败降级。

### P4-C · 账号体系与多用户数据隔离

**目标**：从「单用户无鉴权」升级为同一实例上可注册多个独立个人账号，同时保证升级前的数据不丢。

**交付**

- `User` / `Session` 模型与迁移 `20261117193000_add_auth`：所有业务表加 `userId` 外键（级联删除），索引改为 `(userId, …)` 组合；`Preference` 改用 `userId` 做主键。
- `lib/auth/`：组合根 + 依赖注入的账号模块（`service` / `session` / `password` / `credentials` / `guard` / `rate-limit` / `errors`），路由只依赖 `index.ts` 的装配结果。
- 密码：Node 内置 scrypt（N=16384, r=8, p=1）+ 16 字节随机盐，格式 `scrypt$N$r$p$salt$hash`，校验用 `timingSafeEqual`；参数写在哈希里，后续调参不废旧密码。
- 会话：256 位随机令牌放 HttpOnly cookie，库里只存 SHA-256 摘要；30 天过期，剩余不足 20 天滑动续期；HTTPS 请求自动加 `Secure`。
- 注册 / 登录 / 登出 / me / 改密 5 个接口；登录按 IP（20/5min）与邮箱（10/5min）双重限流，成功即解封该邮箱；邮箱不存在时也跑一次同开销哈希，避免时间侧信道。
- 旧数据接管：迁移把历史数据挂到不可登录的 `legacy-owner`，第一个注册账号在事务里整体改归属并继承偏好（语调/城市/能量等），随后删除占位账号。
- 前端：`/login` 登录注册页（已登录访问会跳回首页）、首页服务端会话校验、设置页账号区（邮箱/验证/改密码/退出登录）、任意接口 401 自动跳登录。
- 邮件能力：`lib/mail/` 基于 nodemailer + SMTP（默认 QQ 邮箱 465/TLS），邮件发送失败统一返回 503，不影响登录与日程。
- 邮箱验证与找回密码：`EmailToken` 只存 6 位验证码的 HMAC 摘要，10 分钟有效、最多 5 次尝试；注册后可发验证码验证邮箱，忘记密码通过验证码重置并踢掉所有会话；找回密码对不存在的邮箱静默返回成功，避免枚举。
- 发送限流：验证码每账号 3 封/10 分钟，找回按邮箱 3 封/10 分钟 + IP 10 封/小时；验证码邮件昵称做 HTML 转义。
- 数据隔离：所有查询与更新都带 `userId`，别人的资源统一返回 404；接口层过滤 + 外键约束双层兜底。

### P4-D · 智能体上下文、ops 操作与删除撤销

**交付**

- 上下文注入：`lib/chat/context.ts` 取今天/明天/后天（含 `planDate`）的任务与今日习惯打卡状态，按日期分组并分配一次性短 ID。
- ops 白名单：`lib/chat/ops.ts` 执行完成/重新打开/改期/删除任务、打卡、建重复任务、改偏好等指令，每条强制 `userId` 归属校验，单条失败不影响其它指令；模型漏输出偏好指令时由 `inferPreferenceOps` 确定性兜底。
- 计划落库：`lib/chat/plan.ts` 只删除目标日期的普通任务，保留重复任务条目，删除与创建在同一事务内完成。
- 删除撤销：`TaskDeletion` 在删除前保存任务与子任务快照，`POST /api/tasks/restore` 在 10 分钟窗口内按 token 恢复；聊天界面显示「撤销」提示条，过期记录按窗口清理。
- 每周洞察：`lib/chat/weekly.ts` 汇总近 7 天任务完成率、专注时长、心情曲线与习惯打卡率。
- 合并说明：`app/api/chat/route.ts` 保留本地的「执行前确认」预览机制与 `resolveAiProvider` 云端模型解析，同时把删除路径接上撤销快照写入。

### P7 · Aurora 升级

**目标**：在不引入第三方 UI/主题库的前提下，把界面升级为「晨光 Aurora」视觉并补齐深色模式，同时把命令面板、周视图、备份恢复、会话安全、通知中心、洞察增强、每日仪式与快照窗口化落地。

**交付**

- **主题基础设施**：`app/globals.css` 定义 `--app-bg`、`--app-glow-1` / `--app-glow-2`、`--surface`、`--surface-strong`、`--surface-soft`、`--line`、`--ink-strong` / `--ink-body` / `--ink-muted`、`--accent` / `--accent-soft` 等语义 token，`.dark` 同步覆盖 Tailwind 内建 `--color-white` 与 `--color-slate-*`；`lib/theme.ts` 提供 `ThemeMode` 与解析/读写/应用函数；`ThemeProvider` + `useTheme` 支持「跟随系统 / 晨光 / 深夜」三态，localStorage 持久化、`matchMedia` 跟随系统配色；`layout.tsx` 内联首屏脚本防止闪烁；localStorage 不可用时回退「跟随系统」。
- **应用外壳与命令面板**：`AppShell` / `Sidebar` 改为晨光渐变光斑与语义 token 视觉；`CommandPalette` 支持 `Ctrl/Cmd+K` 打开、搜索任务、跳转今日 / 日历 / 习惯 / 洞察 / 日记 / 设置六个视图、新建任务与发起今日复盘，`↑` / `↓` 选择、`Enter` 执行、`Esc` 或点击外部关闭；`uiSlice` 增加 `commandOpen`。
- **日历周视图与拖拽改期**：`CalendarView` 增加月 / 周切换（保持锚定日期）、7 天时间轴任务块与上一周 / 下一周 / 今天导航；未完成任务可拖到其它日期或时间段，经 `updateTask` 改期，失败回滚并提示；月视图保留冲突标记、溢出展开与点击编辑。
- **备份导出与导入**：`lib/backup.ts` 提供 `BACKUP_VERSION = 2`、`backupPayloadSchema`、`buildBackup`、`importBackup` 与 `BackupImportResult`；`GET /api/export` 新增 `goals` / `journalEntries`；新增 `POST /api/import`，支持 merge / replace、10 MB 上限、覆盖二次确认、单事务回滚；`lib/errors.ts` 登记 `IMPORT_*` 与 `SESSION_*` 新错误码。
- **设置页与前端客户端**：`lib/api.ts` 新增通知、会话、备份导入函数与类型；`BackupSection` 提供文件选择、合并 / 覆盖模式、覆盖确认与结果统计；`SessionSection` 展示设备列表、当前设备标记、撤销与最近登录事件；`SettingsView` 集成主题切换与两个面板。
- **会话管理与登录事件**：Prisma `Session.lastSeenAt` + 新表 `LoginEvent` 与迁移 `20261202120000_add_session_management`；`lib/security-events.ts` 的 `recordLoginEvent` 永不抛错；新增 `GET /api/auth/sessions` 与 `DELETE /api/auth/sessions/[id]`；密码与验证码登录记录成功 / 失败事件；`resolveSession` 按 5 分钟节流刷新 `lastSeenAt`。
- **通知中心**：灵动岛新增带未读角标的铃铛入口；`NotificationCenter` 展示最近 30 条、已读 / 未读样式、空状态、单条已读与全部已读；`GET /api/notifications` 返回 `read` 状态，`PATCH /api/notifications` 支持 `{ readAll: true }`；`notificationSlice` 提供 `markAllRead`。
- **数据洞察增强**：`lib/insights.ts` 提供 `buildFocusHeatmap`、`buildHourlyFocus`、`calcHabitRate` 纯函数；`InsightsView` 新增最近 12 周专注热力图、近 28 天按小时分布与各习惯近 30 天完成率，既有指标与目标进度保留。
- **每日仪式卡**：`DailyRitualCard` 按时段展示晨间规划（05:00–11:59）/ 晚间复盘（18:00–04:59）、今日完成进度与一键按钮；`ChatView` 在天气卡下方集成并复用现有 `send` 链路。
- **快照窗口化**：`loadServerState` 默认取今天 -180 天 ~ 今天 +60 天任务并额外包含全部未完成任务，`all` 保持全量；`AppSnapshot.taskWindow` 落地；`GET /api/state?window=all` 返回全量；`authSlice` 以默认窗口 bootstrap。
- **深色适配清扫**：登录页、收件箱页、错误页与 `JournalView` / `HabitsView` / `TaskEditor` / `RescheduleDialog` / `RightPanel` / `ScheduleCard` / `IslandWindow` 的硬编码标题色与页面渐变替换为语义 token。

**说明**：本阶段只做视觉与体验升级，不引入新 UI 组件库；重复任务模型、Web Push、Redis 多实例限流、第三方日历 OAuth 与移动原生端仍在范围外。

## 当前基线（2026-12-02）

**数据与接口**

- 19 个 Prisma 模型、18 个迁移（含 `User`（username/email 双唯一） / `Session`（`lastSeenAt`） / `EmailToken` / `LoginEvent` / `ApiKey` / `TaskDeletion` / `AiProvider` / `JournalEntry` / `Goal` / `Notification` 与全表 `userId`）。
- Route Handlers 覆盖 auth（register/login/logout/me/password/forgot/reset/verify/sessions）、state、chat、tasks（含 restore）、subtasks、habits、focus、mood、weather、preferences、export、import、notifications、journal、goals、calendar、inbox、AI providers、keys 与 health。
- SQLite 单库，邮箱 + 密码账号，数据按 `userId` 隔离；同一实例可注册多个独立个人账号。
- 会话：HttpOnly cookie + 数据库令牌摘要，30 天滑动过期，改密码踢掉其它设备。

**前端**

- 6 个视图：`ChatView`、`CalendarView`、`InsightsView`、`HabitsView`、`JournalView`、`SettingsView`；登录页 + 设置页账号区，以及主题切换、备份导入、登录设备三个设置面板。
- 首页在服务端校验会话，未登录直接跳 `/login`，不会先渲染主界面再闪一下。
- Zustand 按域拆 8 个 slice（ui/auth/task/chat/preference/focus/editor/notification），`useAppStore` 只做组合；服务端快照启动；任务 CRUD 乐观更新与回滚。
- 桌面侧边栏（≥768px）、右侧面板（≥1280px）、移动端顶部导航；非首屏视图用 `next/dynamic` 懒加载。
- 快捷键 `N` 新建任务、`/` 聚焦聊天、`Ctrl/Cmd+K` 打开命令面板；灵动岛内提供通知中心与未读角标。

**质量**

- Vitest 30 个文件 / 284 个用例：单元 + jsdom 组件测试覆盖纯函数、schema 与关键交互（TaskEditor / AuthForm / AccountSection / ReminderWatcher 等，含 a11y 回归），`lib/chat/` 另有上下文、ops、计划、周统计与删除撤销的单测。
- Playwright E2E 13 条，覆盖注册进首页、账号+密码登录、邮箱+密码登录、邮箱验证码登录、登录失败、新建→完成→刷新、忘记密码、导出、API Key 全链路、灵动岛展开收起，以及登录页/首页首屏脚本体积门；跑在独立 `e2e.db` 与本地 SMTP sink 上，默认用本机 Edge（`PW_CHANNEL` 可覆盖）。
- 两道非测试质量门：`check:errors`（错误码契约，83 个码）与 `check:bundle`（gzip 体积预算）。
- CI 两条 job：`ci` 执行迁移、lint、typecheck、错误码契约、测试、构建、总量体积预算；`e2e` 装 chromium 后跑浏览器用例（含首屏体积门）。

## 后续方向

以下按优先级排列，未排期。每项在开始前应先确认是否仍符合「本地优先的个人账号」这一产品边界。

### P5-A · 数据可靠性与部署（优先级最高）

**目标**：让数据可迁移、可恢复，并让部署路径明确。

**已完成（2026-11-17）**

- 写请求来源守卫：校验 `Sec-Fetch-Site` 与 `Origin`/`Host`，挡掉跨站写与 DNS rebinding。
- `readJsonBody` 改为流式限额读取，超限立即取消，不会先把大包读进内存。
- 限流抽成 `lib/rate-limit.ts`，`/api/chat` 与 `/api/export` 共用，并给 Map 加了内存上界。
- 启动期配置校验（`instrumentation.ts`）与 `/api/health` 的 `aiConfigured` 字段。
- 安全响应头（CSP、`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`、生产环境 HSTS）与关闭 `X-Powered-By`。
- `npm run start:local` 只监听 `127.0.0.1`；README 补充反向代理、HTTPS 与鉴权前提。
- 示例数据播种改用 `AppMeta` 显式标记，用户清空数据后重启不会被重新塞入示例任务/习惯。
- `app/error.tsx` 路由级错误边界，渲染异常不再落到 Next 默认报错页。

候选任务：

1. **备份恢复**：新增导入接口与设置页恢复入口；导出格式加 `schemaVersion`，导入前做 Zod 校验与冲突策略（覆盖/合并）。
2. **PostgreSQL 路径**：抽象数据库配置；提供从 SQLite 迁移到 Postgres 的操作文档与脚本；确认 Prisma 迁移是否需要重建。
3. **限流与日志外置**：把进程内限流替换为可配置存储（单机可继续内存，多实例用 Redis）；统一 `focus` / `mood` 等路由的日志到 `lib/http.ts`。
4. **启动期配置校验**：已完成「启动时校验并打日志」，仍需决定生产环境是否改为启动失败（fail-fast）。
5. **部署说明**：已完成前置条件与监听地址说明，反向代理示例（Nginx）仍待补。

**验收**：全新环境按文档可完成安装、迁移、启动；导出文件可重新导入且数量一致；配置错误在健康检查中可见。

### P5-B · 提醒与后台能力

**目标**：让提醒不再依赖页面一直打开。

候选任务：

1. **Service Worker 通知 / Web Push**：评估浏览器支持与部署成本；至少先做到标签页在后台时仍能提醒。
2. **提醒调度下沉**：把「30 秒轮询 + localStorage 去重」改为可恢复的调度表，避免多标签页重复提醒。
3. **重复任务模型升级**：从「展开 30 天独立行」升级为「系列规则 + 单日例外」，支持整组编辑、跳过某天、修改未来安排；需要数据迁移与兼容旧数据。
4. **任务开始时提醒 / 提前提醒**：在 `reminderAt` 之外支持「提前 N 分钟」。

**风险**：Push 需要 HTTPS、权限与后端推送服务；重复任务模型升级会影响 AI 重新规划、统计与导出，需先写迁移方案。

### P5-C · 产品体验

**目标**：减少操作成本，让计划更容易被调整。

候选任务：

1. **日历增强**：P7 已交付周视图、拖拽改期与月视图溢出详情；跨天任务仍待补。
2. **AI 计划预览**：替换当天计划前展示差异（新增/删除/修改），由用户确认，降低误覆盖。V3 已交付执行前确认，P5 目标保持。
3. **搜索与命令面板**：P7 已交付 `Ctrl/Cmd+K` 命令面板（任务搜索、六个视图跳转、新建任务、今日复盘）；习惯/对话全文搜索仍待补。
4. **任务模板**：把常用安排保存为模板，一键生成。
5. **洞察扩展**：P7 已交付专注热力图、按小时分布与习惯完成率；周对比、可导出的统计摘要仍待补。
6. **移动端优化**：底部导航、触控目标、窄屏任务编辑流程。

**验收**：核心路径（聊天生成 → 调整 → 完成 → 复盘）在桌面与窄屏都能完成，且不引入不可逆的数据操作。

### P5-D · AI 能力与可观测性

**目标**：让 AI 行为可解释、可评估、可替换。

候选任务：

1. **模型提供方抽象**：把 OpenAI 兼容调用收敛为一个 provider 接口，支持本地/云端切换与超时策略配置。
2. **Prompt 版本化**：把系统提示与 schema 版本化，记录每次请求使用的版本。
3. **离线评测集**：收集典型输入（计划、复盘、闲聊、异常输出），用固定用例回归 JSON 合规率与计划质量。
4. **指标**：记录延迟、失败率、JSON 校验失败率、重试次数、计划条数；在健康检查或设置页展示最近状态。
5. **降级策略**：上游不可用时明确提示「计划未变更」，并提供稍后重试；不要把网络错误包装成模型结论。

**风险**：评测集会引入新的维护成本；指标存储需要决定是日志聚合还是落库。

### P5-E · 工程与质量

**目标**：把「手工回归」变成可重复的自动化验证。

候选任务：

1. **组件测试**：TaskEditor、ReminderWatcher、AuthForm 已覆盖；继续补 HabitsView、灵动岛面板与设置页的关键交互。
2. **E2E**：已覆盖注册登录、任务、导出、API Key 与灵动岛；继续补 AI ops 与周洞察的浏览器链路。
3. **可访问性**：键盘可达性、焦点管理、对比度、`aria-live` 提醒。
4. **错误边界**：为视图增加 error boundary，避免单个视图异常拖垮整页。
5. **依赖升级**：建立升级节奏，优先处理 Next.js / React / Prisma 的破坏性变更。

## 技术债与已知问题

| 项 | 现状 | 影响 | 建议 |
| --- | --- | --- | --- |
| 账号只在本机 | 邮箱 + 密码 + SMTP 验证/找回 | 依赖外部 SMTP，离线时无法验证或找回 | 对外开放前加反向代理鉴权；邮件失败时仍可用密码登录 |
| 限流在内存 | `Map` 按用户/IP/邮箱计数 | 多实例失效、重启清零 | 单机可接受；多实例换共享存储 |
| 环境变量校验不阻塞启动 | 启动打日志，`/api/health` 暴露状态 | 配置错误仍可能到首次对话才暴露 | 生产环境可改为 fail-fast |
| 重复任务展开 30 天 | 独立任务行 | 无法整组编辑、长期会累积数据 | 升级为系列 + 例外模型 |
| 提醒依赖页面 | 30 秒轮询 | 页面关闭不提醒 | 评估 Web Push / 后台调度 |
| 只有导出 | 备份导出 + 导入（merge / replace） | 已由 P7 解决；导入有 10 MB 上限与单事务回滚 | 保持备份格式版本化（当前 `version: 2`） |
| 日历仅月视图 | 月 / 周视图 + 拖拽改期 | 已由 P7 解决；跨天任务仍不支持 | 后续按需扩展跨天任务 |
| 通知只有页面内入口 | 通知中心 + 已读状态 | 无 Web Push，页面关闭后不提醒 | 需要后台提醒时再评估 Service Worker Push |
| 深色主题未全站审计 | 语义 token + Tailwind 色板覆盖 | 主要界面可读，未跑全站对比度审计 | 后续用 axe 覆盖关键路径 |
| 旧数据只归第一个账号 | 迁移后挂 `legacy-owner` | 第二个账号从空白开始 | 注册页已提示；如需拆分需手工处理 |
| 提交粒度较粗 | 27 个提交，功能多按阶段合并 | 单个功能难以独立回滚 | 后续按任务卡拆分提交并补标签 |
| 日志实现分散 | chat 路由自带 log 实现 | 字段与 `logApi` 略有差异 | 统一走 `lib/http.ts` 的 `logApi` |

## 暂缓事项

- 多人协作、组织/权限、评论与共享日程：账号体系已有，但产品定位仍是「个人日程」，不做组织与共享。
- 微服务拆分、消息队列、GraphQL：当前体量不需要，先保持单体 Route Handlers。
- 自研模型或本地推理运行时：继续使用 OpenAI 兼容接口，重点放在可靠性与评测。
- 复杂主题系统与组件库迁移：P7 已用 Tailwind 4 CSS-first 的语义 token 实现晨光 / 深夜双主题与三态切换，仍不引入第三方 UI/主题库。

## 验证清单

文档或功能变更后，至少执行：

```bash
npm run lint
npm test
npm run build
```

涉及数据库时：

```bash
npx prisma migrate deploy
npx prisma generate
```

手工回归建议覆盖：

1. 首次加载 `/api/state` 自动播种示例任务。
2. 与 AI 对话生成当天/明天计划；模型失败时任务不被清空，可重试。
3. 新建每天/工作日/每周任务，确认展开条数与提醒时间偏移。
4. 勾选完成不会覆盖任务其他字段（PATCH 默认值回归）。
5. 开启通知与提示音后，到期任务出现 toast / 系统通知，可「5 分钟后」。
6. 番茄钟完成后落库，并在洞察页显示真实专注。
7. 习惯打卡、连续天数与删除级联。
8. 设置页导出 JSON，counts 与实际数据一致。
9. 生产构建下 Service Worker 注册成功，`/manifest.webmanifest` 与图标可访问。
10. 设置页创建 API Key，用 Bearer 调 `/api/state` 成功；吊销后立即 401。
11. 灵动岛展开/面板/`Esc` 回退正常；桌面壳 `npm run desktop:smoke` 四态截图正常。

## 变更记录

- 2026-11-16：首次整理阶段规划，覆盖 P0–P4-B 与后续 P5 方向。
- 2026-11-29：补齐 P4-D（智能体上下文 / ops / API Key / 删除撤销）阶段记录。
- 2026-12-02：新增 P7「Aurora 升级」阶段，记录主题系统、命令面板、日历周视图与拖拽、备份导入、会话管理、通知中心、洞察增强、每日仪式卡与快照窗口化。
- 2026-12-08：合并两条分叉（P4-D 与 P7 并行开发），基线对齐到 19 个模型 / 18 个迁移 / 284 个用例 / 13 条 E2E / 83 个错误码。
