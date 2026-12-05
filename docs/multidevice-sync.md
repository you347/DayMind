# DayMind 多设备同步技术方案

| 项目 | 内容 |
| --- | --- |
| 文档状态 | 设计稿（Design Draft），未实施 |
| 适用范围 | `daymind-agent`（Next.js 16 + Prisma 6 + SQLite + Zustand 5） |
| 编写日期 | 2026-11-16 |
| 目标读者 | 项目作者、后续接手开发者、代码评审者 |
| 本文约束 | 只做设计规划；不修改业务代码、不新增依赖、不执行 git 提交 |

> 阅读提示：文中 **P0/P1/P2** 表示同步优先级；**S0–S5** 表示实施阶段；**D1–D6** 表示需要用户拍板的关键取舍，汇总在[第 15 节](#15-待拍板清单)。所有工作量均为**人日（person-day）相对估算**，不是日历承诺。

---

## 0. 结论摘要

### 0.1 推荐路线

采用 **服务端权威（server-authoritative）+ 客户端离线镜像 + 变更日志增量同步**，而不是 P2P 或纯 CRDT：

1. 新增 `User / Device / Session` 身份层，所有业务表加 `userId`，现有 REST API 全部收敛到登录用户。
2. 所有写操作（含 AI 生成计划）在同一事务内追加 `ChangeLog`，客户端用**游标增量拉取**，用 **outbox 队列**离线写入。
3. 冲突默认按**记录级版本守卫 + LWW** 处理；`Task` 等重点实体升级为**字段级三方合并**；删除使用**墓碑（tombstone）**，避免离线重放把数据“复活”。
4. 数据库从 SQLite 切到 **PostgreSQL**，应用保持**长驻 Node 进程**（SSE、本地 Ollama、长耗时 AI 调用都需要它）。
5. 先在 `Task` 上做纵向切片验证协议，再扩展到习惯、偏好、专注与心情数据，最后做真实数据迁移与部署加固。

### 0.2 需要拍板的决策（摘要）

| 编号 | 决策 | 推荐选项 | 备选 | 影响 |
| --- | --- | --- | --- | --- |
| D1 | 服务端承载 | 长驻容器（PaaS/自建）+ 托管 PostgreSQL | 全自建；Vercel 纯托管 | 成本、运维、AI 可达性、SSE 稳定性 |
| D2 | 鉴权方式 | 个人阶段：设备配对码；多用户阶段：邮箱魔法链接 | OAuth；账号密码 | 体验、实现量、账号找回 |
| D3 | 冲突默认策略 | 记录级 LWW + 版本守卫；Task 字段级三方合并 | 纯 LWW；全量人工裁决 | 实现复杂度、数据丢失风险 |
| D4 | 同步范围 | 任务/子任务/习惯/账户偏好为 P0；聊天与 AI 离线不纳入 | 全量同步 | 工期、数据量、离线边界 |
| D5 | 删除与日志保留 | 墓碑与变更日志保留 90 天 | 30 天；永久 | 存储、离线窗口、恢复能力 |
| D6 | 现有设备数据 | 默认“以云端为准，本地导出留档”，提供高级“合并” | 强制合并；强制清空 | 迁移风险、用户预期 |

---

## 1. 现状盘点

### 1.1 运行形态与技术栈

- **单体 Next.js 应用**：App Router，API Route 全部 `runtime = 'nodejs'`，不是纯静态站点。
- **数据库**：Prisma 6.19.3 + SQLite（`prisma/schema.prisma`，`DATABASE_URL` 指向本地文件）。单文件、单写者、无水平扩展能力。
- **前端状态**：Zustand 5 单一 store，**未使用 persist 中间件**；页面挂载时调用 `bootstrap()` 拉取 `GET /api/state` 全量快照。
- **AI 调用**：服务端代调 OpenAI 兼容接口，默认本机 llama.cpp（`127.0.0.1:8080`，可切 Ollama `11434` 或云端），支持 SSE 流式；本地/局域网模型上游超时 120s、云端 30s、前端 130s。
- **PWA**：`app/manifest.ts` + `public/sw.js`；Service Worker **只缓存 `/_next/static` 与图标**，页面和 API 一律走网络。
- **鉴权**：无。所有接口默认可被同源/内网任何访问者读写；`/api/chat` 只有内存级 IP 限流（20 次/分钟）。
- **部署现状**：面向单机、单用户；CI 使用 SQLite 执行迁移、lint、测试、构建。

这些事实决定了：当前系统没有“用户”概念，也没有任何并发写保护；多设备同步不是加一个接口，而是要先补齐**身份、隔离、版本、增量**四块地基。

### 1.2 数据模型（`prisma/schema.prisma`）

| 表 | 主键 | 业务时间字段 | 技术时间戳 | 与同步相关的缺口 |
| --- | --- | --- | --- | --- |
| `Task` | `id` cuid | `date`（本地日期字符串）、`time`、`reminderAt` | `createdAt`、`updatedAt` | 无 `userId`、无 `version`、无 `deletedAt` |
| `Subtask` | `id` cuid | `position` | 仅 `createdAt` | 无 `updatedAt`，无法做 LWW |
| `Habit` | `id` cuid | 无 | `createdAt` | 无 `updatedAt`、无 `deletedAt` |
| `HabitCheck` | `id` cuid | `date` | 无 | 仅 `@@unique([habitId, date])`，无用户维度 |
| `ChatMessage` | `id` cuid | 无 | `createdAt` | 服务端追加写入，无用户维度 |
| `Preference` | `id` 固定 `'default'` | 无 | `updatedAt` | **单例设计**，多用户必须重键 |
| `FocusSession` | `id` cuid | `startedAt` | `createdAt` | `taskId` 无外键；无用户维度 |
| `MoodLog` | `id` cuid | 无 | `createdAt` | 追加型事件，无用户维度 |

补充事实：

- `Task.repeatRule` 为 `none | daily | weekdays | weekly`；**新建时由服务端展开成未来 30 天独立任务行**，没有“重复主记录”，每条 occurrence 都可单独编辑。
- AI 重新规划时，`persistPlan` 会 `deleteMany({ date, repeatRule: 'none' })` 后重建；重复任务条目保留。这是**破坏性写入**，多端下必须纳入变更日志与冲突保护。
- AI 生成任务的 `id` 使用 `randomUUID()`，用户手建任务由 Prisma 生成 cuid；因此“客户端生成 ID”在现有模型中并非完全不存在，但尚未统一。
- 首次访问会播种 3 条示例任务、3 个示例习惯和一个默认 `Preference`；迁移时需要区分 `source = 'seed'`。

### 1.3 前端状态（`app/store/useAppStore.ts`）

- 单一 Zustand store 承载：任务、聊天、能量/心情、偏好、选中任务、编辑器、进行中的番茄钟。
- **没有持久化中间件**：刷新即丢内存态，靠 `bootstrap()` 从服务端重建。
- CRUD 采用**乐观更新 + 失败回滚**：`toggleTask`、`updateTask`、`deleteTask`、子任务操作都是先改本地再发请求。
- 偏好写入有 400ms 防抖（`queuePreferenceSync`），滑杆拖动只发最后一次。
- `applyPlan` 按日期替换本地任务：服务端已替换该日任务，前端同步镜像。
- **没有轮询、WebSocket、BroadcastChannel**：另一个标签页或另一台设备的修改，必须刷新页面才能看到。
- 提醒去重存 `localStorage['daymind-notified']`，这是**设备级**状态，不应跨设备同步。

### 1.4 现有 REST API 形态

统一响应为 `{ ok: true, data }` 或 `{ ok: false, error: { code, message } }`（`lib/http.ts`）；请求体上限 32KB（`/api/focus` 单独 4KB）；所有路由 `dynamic = 'force-dynamic'`。

| 方法 | 路径 | 语义 | 备注 |
| --- | --- | --- | --- |
| GET | `/api/state` | 全量快照：全部任务 + 聊天/偏好/能量/心情 | 无分页；聊天取**最早** 100 条（`orderBy asc, take: 100`） |
| GET / POST | `/api/tasks` | 列表 / 新建（重复规则展开为多条） | POST 返回 `TaskData[]` |
| PATCH / DELETE | `/api/tasks/:id` | 更新 / 硬删除 | 无版本校验；不存在返回 404 |
| POST | `/api/tasks/:id/subtasks` | 新建子任务 | 返回完整任务 |
| PATCH / DELETE | `/api/subtasks/:id` | 更新 / 删除子任务 | 返回完整任务 |
| GET / POST | `/api/habits` | 列表（含近 90 天打卡）/ 新建 | 首次自动播种 |
| PATCH / DELETE | `/api/habits/:id` | 更新 / 硬删除 | |
| POST | `/api/habits/:id/toggle` | **切换**某天打卡 | 非幂等：重放会反向切换 |
| POST / GET | `/api/focus` | 写专注会话 / 读最近 N 天 | 追加型 |
| GET | `/api/mood?days=` | 心情/能量历史 | 追加型 |
| PATCH | `/api/preferences` | 局部更新偏好/能量/心情 | 单例行 |
| POST | `/api/chat` | 规划/复盘，JSON 或 SSE | 内存 IP 限流；AI 落库任务与消息 |
| GET | `/api/export` | 全量 JSON 备份下载 | 不走统一 envelope |
| GET | `/api/health` | 健康检查 | DB + AI 配置 |

与同步直接相关的缺口：

1. **无鉴权、无 `userId`**：任何请求都作用于同一份全局数据。
2. **无并发控制**：无 `version`、无 `If-Match`、无幂等键；两个设备后到者静默覆盖。
3. **硬删除**：删除后无法向离线客户端传播“这条没了”。
4. **多数表无 `updatedAt`**：无法用时间戳做增量或 LWW。
5. **`Preference` 单例**：`id = 'default'` 天然只支持一个用户。
6. **习惯打卡是 toggle 语义**：离线队列重放、双击、两个设备同时点，都会造成状态反转。
7. **AI 计划是删除后重建**：没有墓碑与计划批次标识，离线修改极易被覆盖或“复活”。
8. **限流在进程内存**：多实例或重启即失效；其他接口完全无限流。
9. **聊天快照取最早 100 条**：消息超过 100 条后，刷新页面看不到最新聊天；做增量同步时必须改为游标分页。
10. **PWA 不缓存页面/API**：离线打开会走 `bootstrap` 失败分支（`loadError`），当前没有离线可读能力。
11. **日期是本地日期字符串**：跨时区设备的“今天”不一致；同步方案需要明确以用户主时区为准。

### 1.5 当前已经存在的“隐性冲突”

即使没有多设备同步，以下场景已经在制造覆盖：

- **多标签页**：两个 store 各自乐观更新，后保存者覆盖前者，且没有提示。
- **两台设备指向同一服务**：另一端的修改只能靠刷新看到；刷新前继续编辑会直接覆盖。
- **AI 重规划 vs 手工编辑**：`deleteMany` + 重建发生在服务端，手工编辑没有版本校验，会被静默清除。
- **偏好防抖**：两个设备先后改语气，最后一次写入获胜，无任何冲突提示。
- **习惯双击/重放**：toggle 语义导致“点两次 = 没点”，离线重放会破坏用户意图。

---

## 2. 设计目标与非目标

### 2.1 目标

1. **2–5 台个人设备**之间可靠同步任务、子任务、习惯、偏好与统计事件。
2. **离线可读、离线可写**：断网时能创建/完成任务，恢复网络后自动补齐。
3. **收敛确定**：相同输入集合最终收敛到相同状态；不出现静默数据丢失。
4. **可解释、可恢复**：冲突有记录、有提示；删除可在保留期内恢复。
5. **增量而非全量**：日常同步只传输变化，移动网络下可用。
6. **演进式改造**：不推倒现有 REST 与 UI，先包一层同步能力，再逐步切换。
7. **保留现有 AI 能力**：AI 仍在服务端调用，计划生成纳入同步与冲突体系。

### 2.2 非目标

- 实时协同编辑（多人同时改同一任务并逐字合并）。
- 家庭/团队共享清单、任务指派、评论。
- 端到端加密（E2EE）与零知识服务端。
- P2P/局域网直连同步。
- 离线调用 AI 生成计划（模型在服务端，必须联网）。
- 聊天记录的离线发送与跨端合并。

---

## 3. 同步范围与优先级

### 3.1 实体优先级

| 实体 | 优先级 | 同步语义 | 冲突策略 | 说明 |
| --- | --- | --- | --- | --- |
| `Task` | **P0** | 可变文档 | 版本守卫 + 字段级三方合并 | 核心数据，先做纵向切片 |
| `Subtask` | **P0** | 可变子文档 | 记录级 LWW；`position` 用分数索引 | 生命周期跟随 Task |
| `Habit` | **P0** | 可变文档 | 记录级 LWW | 名称/图标/颜色 |
| `HabitCheck` | **P0** | 集合成员（`habitId + date`） | 幂等 set/remove，无 LWW | 把 toggle 改成显式状态 |
| `Preference`（账户级） | **P0** | 单行可变文档 | 记录级 LWW | `displayName/tone/detailed` |
| `Preference`（device 级） | **P0** | 仅本地 | 不参与同步 | `reminderSound`、通知权限 |
| `FocusSession` | **P1** | 追加型事件 | 幂等去重，无冲突 | 统计用，不可变 |
| `MoodLog` | **P1** | 追加型事件 | 幂等去重，无冲突 | 统计用，不可变 |
| `ChatMessage` | **P2** | 服务端追加日志 | 无冲突；分页读取 | 不做客户端 push |
| AI 计划批次 | **P0（随 Task）** | 服务端批量变更 | `planBatchId` + `planEpoch` | 删除/重建需整体应用 |
| 导出备份 | **P2** | 手动 JSON | 不适用 | 迁移与兜底手段 |

### 3.2 明确不同步的内容

- `localStorage['daymind-notified']`：提醒去重是设备级。
- Notification 权限、PWA 安装状态、音频解锁状态：浏览器/设备级。
- 番茄钟进行中的计时器：设备级临时状态。
- Service Worker 缓存：设备级。
- `activeView`、`selectedTaskId`、编辑器开关：纯 UI 状态。

### 3.3 账户级与设备级的拆分

当前 `Preference` 混合了两类语义，建议在设计中拆开：

| 字段 | 归属 | 理由 |
| --- | --- | --- |
| `displayName` | 账户 | 跨设备一致 |
| `tone` / `detailed` | 账户 | 影响 AI 输出风格 |
| `energy` / `mood`（最新值） | 账户 | 是全局状态，最新一次 meta 覆盖 |
| `reminderSound` | **设备** | 手机静音、电脑外放，语义不同 |
| 通知权限 | **设备** | 浏览器授予，无法同步 |

实现上可保留 `Preference` 表作为账户级单行（按 `userId` 唯一），设备级偏好放客户端 IndexedDB；是否需要在服务端备份设备偏好，列为可选（D4 范围内）。

---

## 4. 总体架构

```text
┌──────────────── 设备 A（PWA） ────────────────┐     ┌──────────────── 设备 B ────────────────┐
│ React UI + Zustand（内存视图）                 │     │ 同上                                   │
│ IndexedDB：records / outbox / meta / base      │     │                                        │
│ 同步器：flush outbox、pull cursor、冲突合并     │     │                                        │
└───────────────┬───────────────────────────────┘     └───────────────┬────────────────────────┘
                │ HTTPS  SameSite Cookie + X-Device-Id                │
                ▼                                                     ▼
      ┌──────────────────────────────────────────────────────────────────────────┐
      │ Next.js 长驻 Node 服务                                                     │
      │  ├─ Auth：登录/配对/会话/设备管理                                           │
      │  ├─ Sync API：push / pull / snapshot                                      │
      │  ├─ 既有 REST：内部改为 service 层（同一套校验与变更日志）                    │
      │  ├─ Chat/AI：服务端调用 Ollama 或云端模型，SSE 输出                          │
      │  └─ 事务边界：业务行 + ChangeLog 同事务写入                                 │
      └───────────────────────────────┬──────────────────────────────────────────┘
                                      ▼
                    PostgreSQL：User / Device / Session / 业务表 / ChangeLog
```

### 4.1 三条数据通路

1. **写通路**：UI 修改 → Zustand 乐观更新 → IndexedDB 写记录 + outbox → `POST /api/sync/push` → 服务端事务（业务行 + ChangeLog）→ 返回 `seq/version` → 客户端确认 outbox。
2. **读通路（增量）**：`GET /api/sync/pull?cursor=N` → 按 `seq` 升序返回变更 → 客户端按序应用并推进游标。
3. **读通路（冷启动/游标失效）**：`GET /api/sync/snapshot` → 一次性全量 → 建立本地镜像与初始游标。

### 4.2 关键设计原则

1. **服务端是唯一权威**：客户端只做缓存与乐观 UI，不自行决定最终版本。
2. **写入必留痕**：任何改变业务状态的操作，都在同一事务写 `ChangeLog`；AI 计划也不例外。
3. **变更序号单调**：`ChangeLog.seq` 由数据库自增生成，服务端按此排序；客户端时间只作为冲突提示，不作为权威排序。
4. **可变行有版本，追加事件有幂等键**：`Task/Habit/Preference/Subtask` 用 `version` 守卫；`FocusSession/MoodLog/HabitCheck` 用 `clientMutationId` 或业务唯一键保证幂等。
5. **删除是状态，不是消失**：墓碑保留 90 天，之后物理清除。
6. **客户端可生成 ID**：离线创建必须允许客户端提供 `id`（UUID）；服务端校验格式与唯一性，避免“先本地后补号”的复杂映射。
7. **同一份 service 层**：REST 与 sync 共用校验/写入逻辑，避免两套行为漂移。

---

## 5. 账号、设备与鉴权

### 5.1 身份模型

```text
User 1 ──< Device 1 ──< Session
  │            │
  │            └── DevicePreference（可选，设备级偏好备份）
  ├──< Task / Subtask / Habit / HabitCheck / FocusSession / MoodLog / ChatMessage
  └── Preference（账户级，1:1）
```

| 实体 | 关键字段 | 说明 |
| --- | --- | --- |
| `User` | `id`、`email?`、`displayName`、`timezone`、`createdAt`、`deletedAt?` | 个人自用阶段可以只有一个用户，但模型从第一天就按多用户设计 |
| `Device` | `id`（客户端 UUID）、`userId`、`name`、`platform`、`appVersion`、`lastSeenAt`、`revokedAt?` | 用于设备列表、审计、“退出其他设备” |
| `Session` | `id`、`userId`、`deviceId`、`tokenHash`、`expiresAt`、`lastUsedAt`、`revokedAt?` | 服务端存哈希，不使用不可撤销的 JWT |
| `DevicePreference` | `deviceId`、`reminderSound`、`notificationsEnabled` | 可选；默认只存本地 |

### 5.2 设备标识

- 客户端首次启动生成 `crypto.randomUUID()`，持久化在 IndexedDB 的 `meta` 中，作为 `X-Device-Id` 请求头。
- **设备 ID 不是凭证**：必须与登录会话绑定；服务端校验“该 session 是否属于该 device”，防止伪造审计信息。
- 设备注册时机：登录成功后 `POST /api/devices/register`，上报名称、平台、UA 摘要；同一设备重复注册做 upsert。
- 设备列表页支持：改名、查看最后活跃时间、撤销（`revokedAt` 置位并删除其所有会话）。
- 退出登录时保留设备 ID（便于识别），但清除本地缓存与 outbox；如有未同步变更需二次确认。

### 5.3 鉴权方案对比

| 方案 | 体验 | 安全性与找回 | 实现/运维成本 | 依赖 | 评价 |
| --- | --- | --- | --- | --- | --- |
| 设备配对码 | 新设备输入 8 位一次性码，主设备确认 | 中；所有设备丢失则无法登录（可配合恢复码） | 低 | 无 | 个人 2–5 台设备最省事 |
| 邮箱魔法链接 | 输邮箱 → 点链接 → 登录 | 中高；依赖邮箱安全 | 中 | 邮件服务（Resend/SES 等） | 多用户阶段的自然选择 |
| OAuth（GitHub/Google） | 一键授权 | 高（依赖第三方） | 中 | 应用注册、回调域名 | 国内网络与用户覆盖不稳定 |
| 账号 + 密码 | 传统注册登录 | 中；必须自己做找回与限流 | 中高 | 无（但需邮件找回） | 不建议自造密码体系 |
| Passkey/WebAuthn | 生物识别，体验好 | 高 | 高 | 设备支持、找回流程 | 可作为后续增强 |

> 不推荐“纯 JWT 无状态会话”：设备撤销、退出所有设备、会话轮换都需要服务端状态。

### 5.4 推荐方案（需拍板 D2）

**分两阶段：**

- **阶段 A（个人自用）**：设备配对码。
  - 已登录设备生成 8 位码，10 分钟有效、一次性、最多 5 次尝试。
  - 新设备输入码后获得 256-bit 随机会话令牌（Cookie 存储），服务端只存 SHA-256 哈希。
  - 主设备确认弹窗显示“新设备名称 + IP 归属地 + 时间”，防止误配。
  - 额外生成**恢复码**（一次性展示，用户自行保存），用于所有设备丢失时重置会话。
- **阶段 B（对外开放/多用户）**：邮箱魔法链接。
  - 15 分钟有效、一次性、绑定设备；同一邮箱限流。
  - 登录后仍走相同的 `User/Session/Device` 模型，切换成本低。

如果项目确定只在个人设备间使用，阶段 B 可以长期不做；如果准备公开发布，建议直接做阶段 B，避免二次迁移。

### 5.5 会话与安全细节

- Cookie：`HttpOnly; Secure; SameSite=Lax; Path=/`，名称 `dm_session`；生产必须 HTTPS。
- CSRF：在 `SameSite=Lax` 基础上，对状态变更请求校验 `Origin/Referer` 同源，并要求自定义头 `X-Requested-With: daymind`（跨站表单无法自带）。
- 会话：30 天滑动过期；每次登录轮换令牌；`lastUsedAt` 异步更新；支持“退出所有设备”。
- 登录/配对接口限流：按 IP + 账号双维度；配对码错误计数持久化，避免重启清零。
- 审计：登录、配对、撤销设备、导出数据写结构化日志（不含令牌与邮箱明文）。
- 数据隔离：提供 `requireUser(request)`，所有 service 函数强制接收 `userId`；禁止路由里直接 `prisma.task.findMany()` 不带用户条件。
- 测试：每个资源至少一条“用户 A 不能读/写用户 B 的记录”的集成测试。

### 5.6 多租户隔离的落地方式

| 层次 | 做法 | 备注 |
| --- | --- | --- |
| 路由层 | 统一 `withAuth(handler)`，解析会话并注入 `userId/deviceId` | 未登录返回 401 |
| Service 层 | 函数签名强制 `userId`，查询与写入都带 `where: { userId }` | 主要防线 |
| 数据库层 | 所有业务表 `userId` 非空 + 复合索引 | 防漏查 |
| 可选加固 | PostgreSQL RLS（行级安全） | 团队/公开阶段再考虑，Prisma 需 raw SQL 设置 `app.user_id` |

---

## 6. 服务端承载方式

### 6.1 现有约束

| 约束 | 影响 |
| --- | --- |
| SQLite 单文件 | 需要持久磁盘、单写者；无法直接跑在无状态 Serverless 上 |
| 本地模型服务 | 云端部署默认访问不到 `127.0.0.1`，llama.cpp / Ollama 需同机部署或隧道 |
| AI 长耗时 | 本地模型单次计划 25–40s，超时上限 120s；Serverless 函数时限可能不够 |
| SSE 流式 | 需要长连接与代理不缓冲；部分平台/网关会截断 |
| 内存限流 | 多实例/冷启动失效，必须改为共享存储 |
| PWA | 必须 HTTPS（localhost 除外） |

### 6.2 方案对比

| 方案 | 形态 | 成本（量级） | 优点 | 缺点 | 适配度 |
| --- | --- | --- | --- | --- | --- |
| A 全自建 | 家用主机/NAS 或 VPS + Docker Compose（Next + Postgres + Caddy） | ¥0–80/月 | 数据自主、可直连本地 Ollama、SSE 无平台限制 | 运维、备份、断电/断网、TLS 全自己负责 | 高（个人自用） |
| B 长驻容器 + 托管库 | Fly.io / Railway / Render + Neon/Supabase | $5–25/月 | 少运维、支持长驻 Node 与 SSE、数据库自动备份 | 本地 Ollama 仍需隧道；出网延迟 | **推荐** |
| C 纯托管 Serverless | Vercel + Neon | 免费–$20/月 | 零运维、预览部署、CDN | SQLite 不可用；函数时限/流式受限；内存限流失效；本地 Ollama 不可达；变更日志轮询/长连接需改造 | 低（当前形态） |

### 6.3 推荐（需拍板 D1）

**推荐 B：应用跑长驻容器，数据库用托管 PostgreSQL。**

理由：

1. 保留现有 Next.js Node 运行时与 SSE，不需要重写 AI 流式链路。
2. PostgreSQL 解决 SQLite 的单写者、备份、并发与多实例问题。
3. 托管数据库提供自动备份/PITR，降低个人项目的运维风险。
4. 若坚持零成本与本地模型，退化为 **A（家用主机 + Cloudflare Tunnel）**；两者共用同一套 Docker 镜像与迁移脚本，切换成本可控。

**不推荐 C 作为当前形态**：除非同时满足“AI 改为云端 API + 接受函数时限 + 重做限流/长连接”，否则改造面大于收益。

### 6.4 数据库选择：PostgreSQL

| 维度 | SQLite（现状） | PostgreSQL（目标） |
| --- | --- | --- |
| 并发写 | 单写者，`database is locked` 风险 | 行级锁、MVCC |
| 多实例 | 基本不可行 | 支持 |
| 备份 | 复制文件/导出 | 逻辑备份 + PITR |
| 托管 | 无 | Neon/Supabase/RDS 等 |
| 迁移成本 | — | Provider 切换 + 迁移历史重建 + 数据导入 |
| 个人规模性能 | 足够 | 足够且有冗余 |

**迁移成本必须如实计入**：Prisma 不支持跨 provider 自动迁移数据；需要“导出 → 建新库 → 导入 → 校验 → 切换”，并保留回滚窗口（详见第 11 节）。

### 6.5 部署拓扑与备份

```text
Internet ── TLS ──> Caddy/Nginx ──> Next.js 容器（单实例起）
                                      │
                                      ├─> PostgreSQL（托管或同机容器）
                                      ├─> AI：本地 Ollama（同机/内网）或云端 API
                                      └─> 对象存储：每日备份、导出文件
```

- 每日 `pg_dump` 到对象存储，保留 30 天；每周做一次恢复演练。
- 应用镜像固定版本，数据库迁移在发布前单独执行（`prisma migrate deploy`）。
- 健康检查：`/api/health` 扩展为 DB + 迁移版本 + AI 配置。
- 单实例起步；变更日志与限流改为数据库实现后，才考虑多实例。

---

## 7. 数据模型演进

### 7.1 通用同步字段

所有需要同步的**可变**表统一增加：

| 字段 | 类型 | 作用 |
| --- | --- | --- |
| `userId` | `String` | 租户隔离；非空，复合索引首列 |
| `version` | `Int @default(1)` | 每次成功写入 +1；客户端用于乐观并发 |
| `serverUpdatedAt` | `DateTime @updatedAt` | 服务端最后写入时间，仅展示/排查 |
| `deletedAt` | `DateTime?` | 墓碑；查询默认过滤 `null` |

追加型事件表（`FocusSession`、`MoodLog`、`HabitCheck`、`ChatMessage`）**不加 `version/deletedAt`**，只加 `userId` 与幂等键；它们不可变，删除通过父实体级联或补偿事件表达。

### 7.2 新增表

#### `User`

```prisma
model User {
  id          String    @id @default(cuid())
  email       String?   @unique
  displayName String    @default("DayMind 用户")
  timezone    String    @default("Asia/Shanghai")
  createdAt   DateTime  @default(now())
  deletedAt   DateTime?
  devices     Device[]
  sessions    Session[]
  preference  Preference?
  tasks       Task[]
  // ... 其他关系
}
```

#### `Device`

```prisma
model Device {
  id         String    @id            // 客户端生成的 UUID
  userId     String
  name       String
  platform   String    @default("web")
  appVersion String?
  lastSeenAt DateTime  @default(now())
  revokedAt  DateTime?
  createdAt  DateTime  @default(now())
  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  sessions   Session[]

  @@index([userId, lastSeenAt])
}
```

#### `Session`

```prisma
model Session {
  id         String    @id @default(cuid())
  userId     String
  deviceId   String
  tokenHash  String    @unique          // SHA-256(token)
  expiresAt  DateTime
  lastUsedAt DateTime  @default(now())
  revokedAt  DateTime?
  createdAt  DateTime  @default(now())
  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  device     Device    @relation(fields: [deviceId], references: [id], onDelete: Cascade)

  @@index([userId, expiresAt])
}
```

#### `ChangeLog`

```prisma
model ChangeLog {
  seq        BigInt   @id @default(autoincrement())  // 全局单调，按 userId 过滤
  userId     String
  entity     String   // task | subtask | habit | habitCheck | preference | focusSession | moodLog | chatMessage
  entityId   String
  op         String   // create | update | delete
  version    Int?     // 行版本（追加事件为 null）
  payload    Json     // 变更后的完整快照；delete 时为墓碑快照
  deviceId   String?  // 服务端发起的 AI 变更为 "server"
  clientAt   DateTime? // 客户端声明时间，仅冲突提示
  serverAt   DateTime @default(now())
  batchId    String?  // AI 计划批次，便于整体应用

  @@index([userId, seq])
  @@index([userId, entity, entityId])
  @@index([serverAt])
}
```

选择**全局自增 seq + `(userId, seq)` 索引**，而不是每用户独立序列：实现简单、事务内无需额外计数表；拉取时按 `userId` 过滤即可。数据量增长后可按 `serverAt` 归档。

> 注意：`seq` 为 `BigInt`（PostgreSQL `BIGSERIAL`），JSON 中统一以**字符串**传输，避免 JS `Number` 精度丢失；下文示例为可读性写作数字。

#### `MutationReceipt`（幂等收据）

```prisma
model MutationReceipt {
  userId           String
  clientMutationId String
  seq              BigInt?
  result           Json?
  createdAt        DateTime @default(now())

  @@id([userId, clientMutationId])
  @@index([createdAt])
}
```

重复 push 同一 `clientMutationId` 时直接返回首次结果，避免离线重放产生重复数据。

#### `UserSyncState`（可选）

```prisma
model UserSyncState {
  userId         String   @id
  minRetainedSeq BigInt   @default(0)  // 用于判断游标是否过期
  lastSeenAt     DateTime @default(now())
}
```

### 7.3 现有表改造

| 表 | 改动 |
| --- | --- |
| `Task` | 加 `userId/version/deletedAt`；保留 `createdAt/updatedAt`；新增 `completedAt DateTime?`；可选 `repeatGroupId String?`；索引 `(userId, date)`、`(userId, serverUpdatedAt)` |
| `Subtask` | 加 `userId/version/deletedAt/serverUpdatedAt`；`position` 从 `Int` 改为 `Float`（分数索引）或保留 `Int` 但在 S2 用 LWW 整体排序 |
| `Habit` | 加 `userId/version/deletedAt/serverUpdatedAt` |
| `HabitCheck` | 加 `userId`；唯一键改为 `@@unique([userId, habitId, date])`；保留复合业务键做同步标识 |
| `Preference` | 主键改为 `userId`（或 `id` 保留 + `userId @unique`）；拆出设备级偏好；`reminderSound` 不再作为账户同步字段 |
| `ChatMessage` | 加 `userId`；索引 `(userId, createdAt)`；考虑按保留期归档 |
| `FocusSession` | 加 `userId`；加 `clientMutationId?` 唯一键做幂等；`taskId` 维持无外键（任务删除后统计仍保留） |
| `MoodLog` | 加 `userId`；加 `clientMutationId?`；`createdAt` 保留 |

### 7.4 索引与约束

| 目的 | 索引 |
| --- | --- |
| 拉取变更 | `ChangeLog(userId, seq)` |
| 按实体查历史 | `ChangeLog(userId, entity, entityId)` |
| 幂等 | `MutationReceipt(userId, clientMutationId)` 主键 |
| 任务查询 | `Task(userId, date)`、`Task(userId, serverUpdatedAt)` |
| 习惯打卡 | `HabitCheck(userId, habitId, date)` 唯一 |
| 追加事件 | `FocusSession(userId, startedAt)`、`MoodLog(userId, createdAt)` |
| 聊天分页 | `ChatMessage(userId, createdAt)` |

### 7.5 ID 策略

- 保留现有 cuid 主键，不重写历史 ID。
- 新增记录允许两种来源：
  - 服务端生成 cuid（REST 在线创建）。
  - 客户端生成 UUID v4/v7（离线创建、AI 计划）。
- 服务端校验：长度 ≤ 64、只允许 `[A-Za-z0-9_-]`；全局主键冲突概率可忽略，但仍需在唯一约束冲突时返回明确错误。
- `HabitCheck` 的同步标识使用 `habitId:date` 复合键，避免客户端为“某天打卡”生成实体 ID 的额外复杂度。

### 7.6 时间与时钟

| 时间 | 权威性 | 用途 |
| --- | --- | --- |
| `serverAt` / `serverUpdatedAt` | 权威 | 排序、展示、增量窗口 |
| `clientAt` | 参考 | 冲突提示、决定同字段覆盖的“用户意图先后” |
| `seq` | 权威 | 增量拉取游标 |
| `Task.date` / `HabitCheck.date` | 业务语义 | 本地日期字符串，不做 UTC 转换 |

- 不信任客户端时钟做最终排序；即使设备时间错乱，服务端仍按 `seq` 收敛。
- 跨时区：以 `User.timezone` 作为“今天”的默认解释；设备本地日期与主时区不一致时，UI 明确提示“按主时区显示/按本机时间显示”，避免同一任务在两台设备落到不同日期。首期至少保证“日期字符串不因时区被改写”。

### 7.7 软删除与保留期

- 删除统一写 `deletedAt = now()`，并把 `version + 1`，同时写 `ChangeLog(op = 'delete', payload = 墓碑快照)`。
- 所有查询默认 `deletedAt: null`；恢复操作把 `deletedAt` 置空并写 `update` 变更。
- 保留 **90 天**（D5），之后由定时任务物理删除；`ChangeLog` 同步保留 90 天或每用户 10 万条，较小者优先。
- 游标早于保留窗口时，`pull` 返回 `CURSOR_EXPIRED`，客户端转全量快照。

---

## 8. 同步协议设计

### 8.1 端点总览

| 方法 | 路径 | 作用 | 认证 |
| --- | --- | --- | --- |
| POST | `/api/auth/pair/start` | 已登录设备生成配对码 | 会话 |
| POST | `/api/auth/pair/complete` | 新设备提交配对码换会话 | 无 |
| POST | `/api/auth/logout` | 注销当前会话 | 会话 |
| GET | `/api/devices` | 设备列表 | 会话 |
| DELETE | `/api/devices/:id` | 撤销指定设备及其会话 | 会话 |
| POST | `/api/devices/register` | 注册/更新设备信息 | 会话 |
| POST | `/api/sync/push` | 批量提交变更 | 会话 |
| GET | `/api/sync/pull?cursor=&limit=` | 增量拉取 | 会话 |
| GET | `/api/sync/snapshot` | 全量快照 + 当前游标 | 会话 |
| GET | `/api/chat/messages?before=&limit=` | 聊天分页（P2） | 会话 |

统一沿用 `{ ok, data } / { ok, error: { code, message } }`，便于前端复用 `lib/api.ts` 的请求封装。

### 8.2 push 请求与响应

```json
POST /api/sync/push
{
  "deviceId": "8f14e45f-ea4d-4b7c-9d3a-1c2b3d4e5f60",
  "mutations": [
    {
      "clientMutationId": "m-01J9Z3K2T7",
      "entity": "task",
      "entityId": "cm3x8z1a0000abcd",
      "op": "update",
      "baseVersion": 3,
      "clientAt": "2026-11-16T10:12:30.000+08:00",
      "patch": {
        "completed": true,
        "completedAt": "2026-11-16T10:12:30.000+08:00"
      }
    }
  ]
}
```

```json
{
  "ok": true,
  "data": {
    "applied": [
      {
        "clientMutationId": "m-01J9Z3K2T7",
        "entity": "task",
        "entityId": "cm3x8z1a0000abcd",
        "version": 4,
        "seq": 10241
      }
    ],
    "conflicts": [],
    "nextCursor": 10241,
    "serverTime": "2026-11-16T02:12:30.120Z"
  }
}
```

设计要点：

- **批量内逐条处理**：部分成功不整体失败；HTTP 仍返回 200，`conflicts` 里逐条给出原因。参数/鉴权/体积错误才用 4xx。
- **顺序**：同一批次内按数组顺序串行处理，保证同一实体的多次修改语义明确。
- **事务**：单条 mutation = 一个事务（业务行 + ChangeLog + Receipt）；批次不是一个大事务，避免长事务锁表。
- **上限**：≤ 100 条 mutation、≤ 256KB；超限返回 413 或 422。

### 8.3 pull 请求与响应

```json
GET /api/sync/pull?cursor=10241&limit=500
```

```json
{
  "ok": true,
  "data": {
    "changes": [
      {
        "seq": 10242,
        "entity": "task",
        "entityId": "cm3x8z1a0000abcd",
        "op": "update",
        "version": 4,
        "payload": { "id": "cm3x8z1a0000abcd", "title": "晨间复盘", "completed": true, "version": 4, "deletedAt": null },
        "batchId": null,
        "serverAt": "2026-11-16T02:12:31.000Z"
      }
    ],
    "nextCursor": 10250,
    "hasMore": false,
    "serverTime": "2026-11-16T02:12:32.000Z"
  }
}
```

- 只返回当前 `userId` 的变更；按 `seq` 升序。
- `payload` 采用**完整行快照**而非 patch：客户端直接 upsert，重放安全，逻辑简单；数据量小，代价可接受。
- 客户端必须在同一个 IndexedDB 事务内“应用记录 + 推进游标”，避免半应用。
- 如果本地记录 `version` 大于收到的 `version`，跳过该条（重复/乱序保护）。

### 8.4 snapshot

```json
{
  "ok": true,
  "data": {
    "cursor": 10250,
    "serverTime": "2026-11-16T02:12:32.000Z",
    "tasks": [],
    "subtasks": [],
    "habits": [],
    "habitChecks": [],
    "preference": { "displayName": "DayMind 用户", "tone": 35, "detailed": false, "energy": 75, "mood": "peaceful" },
    "focusSessions": [],
    "moodLogs": []
  }
}
```

- 在 PostgreSQL `REPEATABLE READ` 事务内读取，保证 `cursor` 与数据一致。
- `snapshot` 只给“当前有效行”（过滤墓碑）；客户端重建镜像后从 `cursor` 继续增量。
- 数据量控制：`focusSessions/moodLogs` 默认只带最近 90 天；聊天不放入快照。

### 8.5 幂等与重试

- 客户端为每次用户操作生成 `clientMutationId`（UUID），outbox 持久化；重试不换 ID。
- 服务端先查 `MutationReceipt`：命中则返回首次 `seq/version`，不重复写业务行。
- 网络超时（客户端未收到响应）时直接重试；服务端可能已成功，收据保证安全。
- `PATCH /api/tasks/:id` 等旧接口后续也接受可选 `clientMutationId` 头，内部复用同一逻辑。

### 8.6 错误与冲突码

| code | HTTP | 含义 | 客户端行为 |
| --- | --- | --- | --- |
| `UNAUTHENTICATED` | 401 | 会话缺失/过期 | 跳登录，保留 outbox |
| `DEVICE_REVOKED` | 401 | 设备被撤销 | 清会话，提示重新配对 |
| `VALIDATION_FAILED` | 400 | 字段不合法 | 标记该条失败，不重试 |
| `BODY_TOO_LARGE` | 413 | 批次过大 | 拆分批次 |
| `RATE_LIMITED` | 429 | 超限 | 按 `Retry-After` 退避 |
| `VERSION_CONFLICT` | 200（item） | `baseVersion` 过期 | 三方合并或提示 |
| `ENTITY_DELETED` | 200（item） | 目标已被删除 | 提示恢复或放弃 |
| `PLAN_EPOCH_STALE` | 200（item） | 该日期计划已被 AI 重排 | 提示“接受新计划/保留我的修改” |
| `CURSOR_EXPIRED` | 410 | 游标早于保留窗口 | 拉全量快照 |
| `ID_CONFLICT` | 200（item） | 客户端 ID 已存在且不是同一记录 | 换 ID 或按冲突处理 |

### 8.7 与现有 REST 的关系

采用“**双轨期**”，避免一次性重写前端：

1. **阶段 1**：REST 继续存在，但内部改为 service 层，自动写 `ChangeLog`。旧客户端行为不变，新同步客户端也能看到这些变更。
2. **阶段 2**：前端 CRUD 逐步切到 outbox + push；REST 保留给调试、导入脚本和未迁移页面。
3. **阶段 3**：REST 写接口可标记为 deprecated，但读接口（导出、健康检查）长期保留。
4. 所有 REST 写入都接受 `X-Device-Id`，缺失时记为 `server` 或 `unknown`。

这样可以先让“服务端产生的变更可被拉取”，再让“客户端产生的变更可被推送”，风险最低。

### 8.8 AI 计划写入纳入同步

`persistPlan` 当前是“删除当天普通任务 + 重建”。纳入同步后：

1. 为一个批次生成 `batchId`；删除的每条任务写墓碑变更，新建的每条写 `create` 变更，全部在同一事务。
2. 每个 `(userId, date)` 维护 `planEpoch`（可放在 `UserSyncState` 或单独表）；AI 重排时 `+1`。
3. 客户端离线修改携带 `basePlanEpoch`；若服务端已重排，返回 `PLAN_EPOCH_STALE`，避免“离线编辑把新计划覆盖回旧任务”。
4. 前端把同一 `batchId` 的变更作为一个原子批次应用，避免列表短暂出现“删一半”的中间态。

S2 可先不做 `planEpoch`，仅依赖墓碑与版本冲突；但必须在文档与 UI 上接受“AI 重排可能覆盖离线编辑”的风险。建议 S2 就加 `batchId`，`planEpoch` 放 S3。

---

## 9. 冲突解决策略

### 9.1 冲突分类

| 场景 | 示例 | 处理 |
| --- | --- | --- |
| 不同字段并发修改 | A 改标题，B 勾完成 | 自动合并 |
| 同字段并发修改 | 两端都改 `time` | 字段级 LWW（按 `clientAt`），提示 |
| 删除 vs 编辑 | A 删除，B 离线改标题 | 删除获胜，墓碑保留，可恢复 |
| 重复创建 | 两端都新建“喝水”习惯 | 不自动去重，用户手动合并（可选提示） |
| 子任务顺序 | 两端拖动排序 | 分数 `position` + LWW，极少冲突 |
| 习惯打卡 | 两端同一天都点 | 幂等 set，结果一致 |
| 偏好 | 两端改语气 | 记录级 LWW |
| AI 重排 vs 离线编辑 | 服务端重建当天计划 | `batchId` / `planEpoch` 保护 |
| 追加事件 | 两端各记一条专注 | 都保留，按 `clientMutationId` 去重 |

### 9.2 分层策略

| 层 | 机制 | 适用 | 成本 |
| --- | --- | --- | --- |
| L0 幂等 | `clientMutationId`、显式 set/remove | 打卡、专注、心情、创建 | 低 |
| L1 记录级 LWW | 无版本校验时按到达顺序最后写入获胜；有 `version` 守卫时返回冲突，客户端按 `clientAt` 决定覆盖 | 默认，所有可变行 | 低 |
| L2 字段级三方合并 | 客户端保存 base 快照，非重叠字段自动合并 | `Task`（重点）、`Preference` | 中 |
| L3 人工裁决 | 冲突横幅：保留本地/保留云端/查看差异 | 同字段且近期都改 | 中 |

推荐默认组合：**L1 兜底 + Task 走 L2 + 关键冲突升级 L3**。不做“全字段级 LWW”，因为需要每字段时间戳，schema 与写入成本都会翻倍，而个人日程的重叠修改概率并不高。

### 9.3 逐实体规则

#### Task

- 合并字段分组：
  - 内容组：`title/desc/time/date/duration/location/priority/estimatedMinutes/reminderAt/icon/color`
  - 状态组：`completed/completedAt`
  - 结构组：`repeatRule/subtasks`
- 非重叠组自动合并；同字段冲突按 `clientAt` 较新者获胜，并在任务卡上显示“已合并另一台设备的修改”提示（可展开查看）。
- `completed` 以显式动作为准：记录 `completedAt`，较新的动作获胜；**禁止**用 `!completed` 的隐式 toggle 参与同步。
- 删除获胜；墓碑保留 90 天，UI 提供“撤销删除/恢复”。

#### Subtask

- 以记录为单位 LWW；父任务删除时级联墓碑。
- `position` 改为 `Float`：新建/拖动时取相邻两项中点；偏差过大时后台重排。S2 也可先保留 `Int`，接受排序偶发覆盖。

#### Habit / HabitCheck

- `Habit` 记录级 LWW。
- `HabitCheck` 改为幂等语义：
  - `PUT /api/habits/:habitId/checks/:date` → 确保存在。
  - `DELETE /api/habits/:habitId/checks/:date` → 确保不存在。
  - 旧 `toggle` 接口保留但标记 deprecated；同步客户端不再使用。
- 这样离线重放、双击、两端同时操作都不会反转。

#### Preference

- 账户级字段记录级 LWW（`version`）。
- 设备级字段不进入同步；新设备默认 `reminderSound = true`，由用户在本机决定。
- `energy/mood` 是“最新快照”，由 AI meta 或手动设置写入；仍走 LWW，历史在 `MoodLog`。

#### FocusSession / MoodLog

- 追加型，不可变；`clientMutationId` 唯一键去重。
- 允许 `taskId` 指向已删除任务；统计展示时显示“已删除任务”。

#### ChatMessage

- 只由服务端 `/api/chat` 追加；不参与客户端 push。
- P2 再考虑通过变更日志让其他设备增量看到新消息；在此之前用分页接口 + 进入聊天页时刷新。
- 同时修复“快照取最早 100 条”的缺陷：改为取最新 N 条（`orderBy desc` 后反转），或直接改用分页接口。

### 9.4 为什么不用 CRDT

| 方案 | 适合 | 不适合本项目的点 |
| --- | --- | --- |
| Yjs / Automerge | 富文本协同、离线多人编辑 | 引入较大依赖与二进制存储；任务模型是“行级文档”，不是文本；调试与迁移成本高 |
| 纯操作转换（OT） | 实时协同编辑器 | 需要中心服务器串行化操作，复杂度高 |
| LWW + 变更日志 | 个人多设备、低频冲突 | 极端并发下可能丢字段（用三方合并缓解） |

结论：**变更日志 + 版本守卫 + 重点实体三方合并** 在 2–5 台个人设备规模下性价比最高；未来若做共享清单，再评估 CRDT。

### 9.5 可解释性与恢复

- 每个冲突记录 `ChangeLog`（双方 payload + `deviceId` + `clientAt`），保留 90 天。
- 任务编辑弹窗增加“此任务在另一台设备被修改”横幅，提供：
  - 查看差异（字段级高亮）。
  - 保留本地 / 保留云端 / 手动合并。
- 删除提供 30 天“最近删除”入口（墓碑仍在 90 天内）。
- 提供“同步诊断”页（设置页内）：当前游标、待同步条数、最近冲突、设备列表。

---

## 10. 离线与增量拉取

### 10.1 客户端存储设计（IndexedDB）

| Store | Key | 内容 |
| --- | --- | --- |
| `records` | `[entity, id]` | 各实体最新快照（含 `version/deletedAt`） |
| `outbox` | 自增 | 待推送 mutation，含 `clientMutationId/createdAt/retryCount` |
| `base` | `[entity, id]` | 三方合并用的 base 快照（可限制最近 200 条） |
| `meta` | 字符串 | `userId/deviceId/cursor/snapshotAt/schemaVersion` |
| `chat`（P2） | 自增 | 可选聊天缓存 |

- 数据量估算：任务按每天 10 条、一年 3650 条，单条约 0.5KB，约 2MB；习惯、专注、心情均远小于此。IndexedDB 足够。
- 请求持久化存储：`navigator.storage.persist()`，降低被浏览器清理的概率。
- 多账号命名空间：`daymind-u:{userId}`；退出登录默认清除该命名空间，若 outbox 非空需确认。

### 10.2 启动与同步状态机

```text
启动
 ├─ 读取 meta + 本地记录 → 立即渲染（可能短暂陈旧）
 ├─ 无快照 → GET /snapshot（骨架屏）→ 重建镜像 → 记录 cursor
 ├─ 有快照 → GET /pull?cursor → 按序应用 → 推进 cursor
 ├─ 回放 outbox → POST /push（带版本/幂等键）
 └─ 进入 idle，等待触发

状态：idle → syncing → idle
      网络失败 → backoff（1s,2s,4s…上限 60s）
      401 → auth_required（保留 outbox）
      409/冲突 → resolving → 自动合并或等待用户
      410 → snapshot_required
```

- **先读后拉**：用户先看到本地数据，避免白屏；拉取完成后再校正。
- **推送与拉取分离**：先 pull 再 push 可以减少“基于过期 base 的冲突”，但不是必须。
- **单次只跑一个同步流程**：Web Locks `daymind-sync` 防止多标签页重复推送。

### 10.3 outbox 设计

- 入队：用户操作先写本地记录，再追加 outbox，最后触发（300ms 防抖）flush。
- 合并：同一实体连续编辑可合并为一条 mutation（保留最早的 `clientMutationId` 或生成新的，需保证幂等语义；建议**不合并**，按操作顺序发送，逻辑最简单）。
- 重试：指数退避 + 抖动；429 尊重 `Retry-After`；400/422 标记失败并提示，不无限重试。
- 上限：outbox 超过 1000 条时提示用户检查网络，并暂停新的离线写入（防止无限堆积）。
- 多标签页：`BroadcastChannel('daymind-sync')` 广播“已推送/已拉取”，其他标签页只更新内存，不重复推送；配合 Web Locks 保证单写者。

### 10.4 Service Worker 演进

现状只缓存静态资源，建议分阶段：

1. **S3 离线可读**：预缓存应用 shell（HTML/JS/CSS/字体/图标）；导航请求 network-first，失败回退缓存。
2. **S3 离线可写**：API 不缓存，写入全靠 IndexedDB + outbox；页面离线也能操作本地镜像。
3. **S4 后台补齐**：支持 `SyncManager` 的浏览器注册 background sync；不支持时依赖 `online`/`visibilitychange` 触发。
4. **更新策略**：新 SW `skipWaiting` + 页面提示“有新版本，刷新后生效”；避免旧 chunk 导致白屏。
5. **缓存版本**：`daymind-static-v{n}`，激活时清理旧缓存。

### 10.5 拉取触发时机

- 应用启动、登录完成。
- 网络从离线恢复（`online`）。
- 页面重新可见（`visibilitychange`）。
- 窗口获得焦点（`focus`）。
- 每次 push 成功后。
- 可见状态下每 60 秒轮询（可配置；P2 可升级为 SSE 推送通知“有新变更”，再触发 pull）。
- 不做 WebSocket：当前规模轮询足够，且减少长连接运维。

### 10.6 离线边界

| 功能 | 离线行为 |
| --- | --- |
| 查看任务/习惯/统计 | 可用（本地镜像） |
| 新建/编辑/完成任务 | 可用，进入 outbox，显示“待同步” |
| 新建/删除习惯、打卡 | 可用，幂等队列 |
| 修改偏好 | 账户级字段入队；设备级字段仅本地 |
| AI 聊天/规划/复盘 | **不可用**，明确提示“需要联网” |
| 导出 JSON | 可用（基于本地镜像生成简化版）或提示联网获取完整版 |
| 多设备实时看到对方修改 | 需联网后 pull；不保证实时 |

---

## 11. 现有本地数据迁移路径

### 11.1 原则

1. **先备份，再迁移**：`/api/export` JSON + 直接复制 `dev.db` 文件 + 迁移前数据库快照。
2. **幂等可重跑**：导入脚本按主键 upsert，失败可重复执行。
3. **可回滚**：保留旧库与旧镜像，切换失败时恢复文件与进程。
4. **可预演**：提供 dry-run，输出将新增/更新/冲突的数量，不写库。
5. **不丢数据**：任何无法映射的字段写入迁移报告，而不是静默丢弃。

### 11.2 场景 A：单用户 SQLite → 多用户（同库）

适用于继续使用 SQLite、只加账号层的短期过渡。

1. 新建迁移脚本：创建 `legacy` 用户（`displayName` 取现有 `Preference.displayName`，`timezone` 取服务器时区）。
2. 所有业务表加可空 `userId` → 回填 `legacy.id` → 改为非空。
3. `Preference`：把 `id='default'` 的行复制为 `userId=legacy.id`；若改为 `userId` 主键，则重建表并保留字段。
4. 初始化 `version=1`、`deletedAt=null`、`serverUpdatedAt`（Task 用 `updatedAt`，其余用 `createdAt`）。
5. **不回填 ChangeLog**：首个客户端登录时走一次 `snapshot`，从当前 `seq` 开始增量。这样避免为历史数据生成大量日志。
6. 校验：逐表 `count` 对比、抽样字段对比、`Task` 按日期分组计数对比。
7. 前端首次登录：把本地 Zustand 空状态替换为 snapshot；旧 REST 仍可用但要求会话。

### 11.3 场景 B：SQLite → PostgreSQL

1. 冻结写入（维护窗口），备份。
2. 用导出脚本（或 `/api/export`）导出所有表为 JSON/NDJSON，记录 `counts` 与校验和。
3. 在 PostgreSQL 上执行**新的 baseline 迁移**（清空旧 SQLite 迁移历史，生成一份与新 schema 一致的初始迁移）；旧迁移目录保留在 git tag/分支中用于回滚。
4. 按外键顺序导入：`User → Device → Session → Preference → Task → Subtask → Habit → HabitCheck → FocusSession → MoodLog → ChatMessage`；`ChangeLog` 不从 SQLite 导入（重新开始），`Seq` 从 1 开始。
5. 修正自增序列：PostgreSQL `BIGSERIAL` 默认即可；若手工导入 `seq`，需 `setval`。
6. 校验：
   - 表行数、按日期分组计数一致。
   - 抽样 100 条记录字段逐项一致。
   - `Task.updatedAt`、`Preference.updatedAt` 保留。
   - 关系完整性：子任务数、打卡数、每任务子任务数。
7. 切换 `DATABASE_URL`，启动应用，执行 `/api/health` 与只读冒烟。
8. 保留旧 SQLite 文件 30 天；回滚即恢复环境变量与旧镜像。

> 注意：Prisma 的迁移文件与 provider 绑定，跨库不能直接 `migrate deploy` 旧 SQLite 迁移；必须重建 baseline，这一点常被低估。

### 11.4 场景 C：每台设备已有独立本地库

现实中可能每台设备都跑过自己的 DayMind 实例（各自 SQLite），首次接入统一服务端时需要选择：

| 选项 | 行为 | 适用 |
| --- | --- | --- |
| 以云端为准（默认） | 本地数据导出 JSON 留档，然后清空本地镜像、拉取云端 snapshot | 多数设备数据不重要，推荐 |
| 合并到云端 | 把本地数据作为一批 `import` mutation 推送；按冲突规则合并；聊天默认不合并 | 本地有重要记录 |
| 仅保留本地（离线模式） | 不登录，不参与同步 | 过渡期 |

合并实现：

- 复用导入脚本 + `push` 协议，标记 `source = 'import'`，`clientAt` 取本地 `updatedAt/createdAt`。
- `Task` 按 `id` 对齐；不同 id 的同类任务不自动去重，避免误合并。
- `HabitCheck` 按 `(habitId, date)` 幂等去重。
- `FocusSession` 按 `(taskId, startedAt, durationMs)` 去重。
- 聊天记录默认**不合并**（各端历史可能重复），只保留云端；如用户坚持合并，按 `(role, content, createdAt)` 去重。
- 导入前 dry-run，展示“新增 X / 合并 Y / 冲突 Z / 跳过 W”，用户确认后执行。

### 11.5 迁移工具与验收

| 工具 | 作用 |
| --- | --- |
| `scripts/export-sqlite.ts` | 导出全量数据 + counts + 校验和 |
| `scripts/import-postgres.ts` | 幂等导入、dry-run、冲突报告 |
| `scripts/backfill-user.ts` | 回填 `userId/version/serverUpdatedAt` |
| `scripts/verify-migration.ts` | 行数、分组计数、抽样字段、关系完整性 |
| 迁移报告 | Markdown/JSON，记录每步结果与异常 |

验收清单：

- [ ] 旧库与导出文件均已备份，且能恢复。
- [ ] 表行数、任务按日计数、子任务/打卡关系一致。
- [ ] 登录后能看到全部历史任务与习惯。
- [ ] 新建/完成/删除/打卡在两台设备上表现一致。
- [ ] 旧 REST 接口在迁移后仍通过冒烟测试。
- [ ] 回滚步骤在预发环境演练通过。

### 11.6 回滚

1. 停止新版本容器。
2. 恢复 `DATABASE_URL` 指向旧库（或恢复 PostgreSQL 快照）。
3. 启动旧镜像（带旧迁移版本）。
4. 校验 `/api/health` 与关键页面。
5. 保留现场日志与迁移报告，定位问题后再重试。

---

## 12. 分阶段实施计划

### 12.1 阶段划分

| 阶段 | 内容 | 交付物 | 验收标准 | 依赖 | 工作量（人日） |
| --- | --- | --- | --- | --- | --- |
| S0 决策与骨架 | 拍板 D1–D6；写 ADR；定义实体 schema 与错误码；准备迁移脚本骨架 | 决策记录、协议草案、测试数据 | 决策全部落定，协议评审通过 | 无 | 1–2 |
| S1 账号与隔离 | `User/Device/Session`；配对或魔法链接；`requireUser`；REST 全部加 `userId`；设备管理 UI；跨租户测试 | 可登录、可隔离的单设备版本 | 用户 A 无法访问用户 B 数据；退出所有设备生效 | S0 | 4–6 |
| S2 同步核心 | 通用字段、`ChangeLog`、`MutationReceipt`、push/pull/snapshot；REST 写入自动记日志；AI 计划 `batchId`；幂等/版本冲突测试 | curl 可完成两台设备任务同步 | 重复 push 不重复写；版本冲突返回可解释错误；拉取只返回增量 | S1 | 6–9 |
| S3 客户端离线 | IndexedDB 镜像、outbox、游标、同步状态机、冲突 UI、多标签页协调；SW 离线可读 | 断网创建/完成，恢复后自动同步 | 飞行模式 30 分钟后恢复，数据一致且无重复 | S2 | 5–7 |
| S4 迁移与部署 | 真实数据迁移、PostgreSQL 切换、Docker/TLS、备份与恢复演练、设备接入引导 | 生产可用环境 | 迁移校验全过；恢复演练成功；两台真实设备稳定同步 | S2（可与 S3 并行） | 3–5 |
| S5 加固与观测 | 限流迁移到 DB/Redis；指标与告警；安全评审；E2E/压力测试；文档与运维手册 | 可长期运行的版本 | 5xx/冲突率/同步延迟在阈值内；压测通过 | S3、S4 | 3–4 |

**合计：约 22–33 人日**（单人、熟悉代码库、包含测试，不含 UI 视觉打磨与公开发布合规）。若只做“个人 2–3 台设备 + 任务同步”，可裁剪到 **10–15 人日**（S1 + S2 + 最小 S3）。

### 12.2 建议的纵向切片

不要按“先做完账号、再做完全部同步”横向推进，而是尽早打通一个端到端切片：

1. 固定一个 `legacy` 用户（跳过登录 UI）。
2. 只同步 `Task` 的创建/完成/删除。
3. 两台浏览器（不同 profile）通过同一服务端验证：离线创建 → 恢复 → 两端一致 → 重复点击不重复。
4. 再补 `userId` 与真实登录，把切片“转正”。

这样能在 5–7 人日内验证协议、outbox、墓碑、冲突提示是否成立，再决定是否继续投入。

### 12.3 工作量估算假设

- 1 名开发者，熟悉现有代码；可与并行会话协作，但同步改造涉及全局，建议串行。
- 包含单元/集成测试与迁移脚本，不包含应用商店发布、运营后台、多语言。
- 不含“实时协同”“共享清单”“E2EE”等非目标。
- 估算不确定性约 ±30%；数据库跨库迁移与冲突 UI 是最容易超支的两块。

---

## 13. 风险与缓解

| # | 风险 | 概率 | 影响 | 缓解措施 | 预警信号 |
| --- | --- | --- | --- | --- | --- |
| R1 | 合并逻辑缺陷导致数据丢失 | 中 | 高 | 墓碑、base 快照、冲突日志、迁移前强制导出、灰度 | 用户反馈“任务消失” |
| R2 | 时钟偏差导致错误覆盖 | 中 | 中 | `seq` 权威、`clientAt` 仅提示、服务端时间展示 | 冲突集中在某台设备 |
| R3 | SQLite 锁/并发问题 | 中 | 中 | 尽早切 PostgreSQL；单实例；WAL + busy_timeout | `database is locked` 日志 |
| R4 | Prisma 跨库迁移失败 | 高 | 中 | 预演 2 次、导出校验、baseline 重建、回滚脚本 | 行数/关系校验不一致 |
| R5 | 重复任务展开导致数据膨胀 | 高 | 低中 | 限制重复任务数量；未来加 `repeatGroupId`；AI 重排保留重复行 | 单用户任务行数异常增长 |
| R6 | AI 重排覆盖离线编辑 | 中 | 高 | `batchId` + `planEpoch`；冲突提示；保留墓碑 | 用户报告计划“被改回去” |
| R7 | 离线重放复活已删除数据 | 中 | 中 | 墓碑 + `ENTITY_DELETED` 冲突；恢复需显式操作 | 删除后又出现 |
| R8 | 聊天历史无限增长/快照缺陷 | 高 | 低 | 分页接口、保留期、修复最早 100 条查询 | 刷新后看不到新消息 |
| R9 | 内存限流在多实例失效 | 高 | 低中 | 改为 DB/Redis 共享限流；按用户+IP | 429 行为不稳定 |
| R10 | SSE 被代理缓冲/超时 | 中 | 中 | 关闭 proxy buffering、心跳、非流式回退 | 回复“卡住后一次性出现” |
| R11 | PWA 缓存旧版本白屏 | 中 | 中 | 版本化缓存、skipWaiting 提示、network-first | 发布后用户需强刷 |
| R12 | 账号/设备全部丢失无法恢复 | 中 | 高 | 恢复码、导出备份、自建管理员重置 | 用户无法登录 |
| R13 | 数据泄露/未授权访问 | 低 | 高 | HTTPS、会话哈希、租户隔离测试、最小权限、磁盘加密 | 异常跨用户访问日志 |
| R14 | 时区导致任务落到错误日期 | 中 | 中 | 主时区设置、日期字符串不转 UTC、跨时区测试 | 旅行后任务“错一天” |
| R15 | 托管成本超预期 | 低 | 低 | 免费额度 + 预算告警；自建备选 | 月度账单突增 |
| R16 | 多标签页重复推送 | 中 | 低 | Web Locks + BroadcastChannel + 幂等收据 | 同一操作出现两次 |

---

## 14. 可观测性与测试策略

### 14.1 日志与指标

结构化日志字段（沿用现有 `logApi` 风格）：

```json
{
  "ts": "2026-11-16T02:12:31.000Z",
  "scope": "api/sync/push",
  "level": "info",
  "event": "batch_applied",
  "requestId": "req_...",
  "userId": "u_hashed",
  "deviceId": "d_...",
  "mutations": 12,
  "applied": 11,
  "conflicts": 1,
  "latencyMs": 48,
  "seqTo": 10250
}
```

关键指标：

| 指标 | 说明 | 建议告警 |
| --- | --- | --- |
| `sync_push_p95` / `sync_pull_p95` | 接口延迟 | > 1s |
| `sync_conflict_rate` | 冲突条数 / 总变更 | > 5% |
| `sync_error_rate` | 5xx / 总数 | > 1% |
| `changelog_lag` | 当前时间 - 最新 `seq` 时间 | 无变更但 lag 异常 |
| `outbox_depth`（客户端上报，可选） | 待同步条数 | 持续 > 50 |
| `db_pool_wait` | 连接池等待 | 持续升高 |
| `backup_age` | 最近成功备份时间 | > 26h |

### 14.2 测试矩阵

| 层次 | 用例 |
| --- | --- |
| 单元 | 字段级合并矩阵；LWW 比较；墓碑过滤；游标推进；错误码映射 |
| 属性测试 | 同一 mutation 重放 N 次结果一致；随机变更序列最终收敛 |
| 集成 | push → pull 闭环；重复 `clientMutationId`；`baseVersion` 过期；`CURSOR_EXPIRED` → snapshot |
| 并发 | 两个客户端交替修改同一任务；删除 vs 编辑；两端打卡同一天 |
| 迁移 | SQLite fixture → 导出 → PostgreSQL 导入 → 校验；dry-run 报告 |
| 离线 | Playwright：断网创建 → 恢复 → 两端一致；刷新不丢 outbox |
| 安全 | 跨用户读写探测；会话过期；设备撤销；CSRF/Origin |
| 性能 | 1 万条变更分页拉取；100 条批次推送；慢查询检查 |

### 14.3 客户端诊断

设置页增加“同步状态”：

- 当前设备、最后同步时间、游标。
- 待同步条数、失败条数与原因。
- 最近 20 条冲突（可查看双方值）。
- “立即同步”“导出诊断信息”按钮（脱敏）。

---

## 15. 待拍板清单

> 以下每项都会实质影响实现路径。建议在 S0 阶段结束前给出结论；未拍板时应选择“可回退的最小选项”。

### D1 服务端承载：自建 vs 托管

- **推荐**：长驻容器（Fly.io/Railway/Render）+ 托管 PostgreSQL；零成本备选为家用主机/NAS + Cloudflare Tunnel。
- **不推荐**：Vercel 纯托管（SQLite 不可用、SSE/函数时限、本地 Ollama 不可达、内存限流失效）。
- **需要你确认**：是否接受每月约 $5–25 的托管成本；是否必须保留本地 Ollama。
- **不决策的后果**：无法确定数据库、部署与 AI 调用方式，S2 之后的计划会反复。

### D2 鉴权方式

- **推荐**：个人阶段设备配对码 + 恢复码；若准备公开使用，直接上邮箱魔法链接。
- **备选**：OAuth（GitHub/Google）、账号密码（不建议自造）。
- **需要你确认**：是否接受引入邮件服务；是否会有第二个真实用户。
- **不决策的后果**：账号模型与会话实现无法开工，S1 阻塞。

### D3 冲突默认策略

- **推荐**：记录级版本守卫 + LWW 兜底；`Task` 做字段级三方合并；同字段近期冲突升级为用户选择。
- **备选**：纯 LWW（最省事但可能静默丢字段）；全量人工裁决（最安全但打扰多）。
- **需要你确认**：能否接受“同字段以较新操作为准 + 提示”，还是必须每次弹窗。
- **不决策的后果**：同步核心与 UI 交互无法定稿。

### D4 同步范围

- **推荐**：P0 任务/子任务/习惯/账户偏好；P1 专注/心情；P2 聊天分页；不做离线 AI。
- **备选**：把聊天也纳入 P0（数据量大、冲突语义弱，不建议）。
- **需要你确认**：聊天历史是否需要跨设备同步；专注/心情统计是否必须多端一致。
- **不决策的后果**：实体清单与测试范围摇摆，工作量估算失真。

### D5 删除与日志保留期

- **推荐**：墓碑 90 天、ChangeLog 90 天（或每用户 10 万条），以先到者为准。
- **备选**：30 天（省空间，但离线超过一个月就无法增量恢复）；永久（存储持续增长）。
- **需要你确认**：最长可能离线多久。
- **不决策的后果**：无法实现清理任务与 `CURSOR_EXPIRED` 策略。

### D6 现有设备数据迁移

- **推荐**：默认“以云端为准，本地导出留档”；提供高级“合并导入”，dry-run 后执行。
- **备选**：强制清空；强制合并。
- **需要你确认**：是否存在必须保留的多台历史设备数据；聊天是否合并。
- **不决策的后果**：迁移脚本与首次登录引导无法设计，存在误删风险。

---

## 16. 附录

### A. 目标 schema 草案（仅示意，不在本次落地）

```prisma
model Task {
  id               String    @id
  userId           String
  date             String
  time             String
  title            String
  desc             String    @default("")
  color            String    @default("blue")
  icon             String    @default("Activity")
  duration         String?
  location         String?
  completed        Boolean   @default(false)
  completedAt      DateTime?
  priority         String    @default("medium")
  estimatedMinutes Int?
  reminderAt       String?
  source           String    @default("user")
  repeatRule       String    @default("none")
  repeatGroupId    String?
  version          Int       @default(1)
  deletedAt        DateTime?
  createdAt        DateTime  @default(now())
  serverUpdatedAt  DateTime  @updatedAt
  subtasks         Subtask[]

  @@index([userId, date])
  @@index([userId, serverUpdatedAt])
  @@index([userId, repeatGroupId])
}
```

### B. 同步协议最小示例

```text
1. 新设备首次登录
   GET /api/sync/snapshot
   → { tasks, subtasks, habits, habitChecks, preference, cursor: 1200 }

2. 设备 A 离线新建任务（客户端生成 UUID）
   IndexedDB: records + outbox[{ clientMutationId, entity:"task", op:"create", patch:{...} }]

3. 恢复网络
   POST /api/sync/push
   → applied:[{ clientMutationId, seq:1201, version:1 }]

4. 设备 B 定时拉取
   GET /api/sync/pull?cursor=1200
   → changes:[{ seq:1201, entity:"task", op:"create", payload:{...} }]
   → 本地 upsert，cursor=1201

5. 两端同时完成同一任务
   A: baseVersion=1, patch:{ completed:true, completedAt:t1 }
   B: baseVersion=1, patch:{ completed:true, completedAt:t2 }
   服务端：A 成功 version=2；B 收到 VERSION_CONFLICT + server 行
   客户端 B 三方合并：completed 相同 → 无实质冲突，重试 baseVersion=2

6. 设备 A 删除任务，设备 B 离线编辑
   服务端：删除成功，墓碑 version+1
   设备 B push → ENTITY_DELETED → 提示“该任务已在其他设备删除”，可选择恢复（墓碑 90 天内）
```

### C. 术语表

| 术语 | 含义 |
| --- | --- |
| LWW | Last-Write-Wins，最后写入获胜 |
| 墓碑 / tombstone | 用 `deletedAt` 标记删除，保留一段时间用于同步 |
| 变更日志 / ChangeLog | 服务端按序记录所有变更的表 |
| 游标 / cursor | 客户端已应用到的 `ChangeLog.seq` |
| outbox | 客户端待推送变更队列 |
| 三方合并 | base（上次同步）+ local（本地修改）+ remote（服务端修改）合并 |
| snapshot | 某一时刻的全量有效数据快照 |
| planEpoch | 某用户某日期的 AI 计划代数，用于识别重排 |
| 幂等键 | `clientMutationId`，保证重试不重复写 |

### D. 与现有文档的关系

- 本文是**独立设计稿**，不替代 README，也不修改任何阶段规划文档。
- 实施时应拆分为独立任务单（如 `sync-p1-auth`、`sync-p2-core`），每阶段完成后更新本文的“状态”与决策记录。
- 与并行会话的约定：本文只读现有代码与文档，不修改业务文件；若并行会话调整了数据模型，实施前需重新核对第 1、7 节。

---

## 17. 最终建议

如果只做一件事：**先完成 S0 决策 + 固定 legacy 用户的 Task 端到端切片（5–7 人日）**，用真实的两台设备验证“离线创建 → 恢复同步 → 冲突提示 → 重复重放安全”。这一步能提前暴露 80% 的设计问题，且不要求先做完账号、迁移与部署。

在切片通过后，再按 S1 → S2 → S3 → S4 → S5 推进；其中 **S1 账号隔离** 与 **S4 数据迁移** 是不可跳过的门槛，**S3 离线体验** 可以根据实际设备数量裁剪。
