# DayMind 智能体能力升级规划（任务卡编排）

> **版本**：v1（2026-11-17）
> **状态**：待启动——经用户确认后按波次执行
> **目标**：把 AI 从「只会排单日任务/建习惯」升级为「看得见现状、动得了数据、可被外部智能体系统调用」的完整智能体。
> **关联**：[ADR-0001](./ADR-0001-eisland-reuse.md)（本轮正式启用其「明确不采用」表中暂缓的 ReAct 思想——先做单轮 ops 白名单，不做多轮工具循环）、[CONTRACTS.md](./CONTRACTS.md)

---

## 0. 背景与现状

| 能力 | 现状 | 缺口 |
| --- | --- | --- |
| AI 感知 | ❌ 完全盲态：模型不知道今天有什么任务、哪些习惯待打卡 | 「把下午的会议推后一小时」无法执行 |
| AI 操作 | 仅 plan（替换当日任务）+ habits（新建习惯） | 不能完成/修改/删除任务、不能打卡、不能建重复任务、不能改偏好 |
| 查日程 | ❌ 无 | 「明天我有什么安排」答不了 |
| 数据洞察 | 仅晚间复盘（当日） | 心情/专注/习惯周趋势有数据无出口 |
| 外部接入 | ❌ 仅 cookie 会话 | 用户的另一个 agent 系统无法调用 DayMind |

## 1. 总体设计（4 个决策）

- **D1 单轮 ops 白名单，不做 ReAct 多轮循环**：本地 qwen2.5:7b 跑多轮工具调用慢且不稳；单轮「上下文注入 + ops 数组」可覆盖 90% 场景，schema 用 discriminatedUnion 强校验，服务端白名单执行。留好升级位：等接入云端大模型再演进多轮。
- **D2 短 ID 映射防越权**：注入上下文时给每条任务分配 `#1..#n` 短 ID；ops 只能引用短 ID，服务端映射回真实任务并强制 `userId` 归属校验。模型拿不到也引用不了别人的数据，token 也省。
- **D3 API Key 走独立凭证层**：`dmak_` 前缀 + 32 字节随机 token，库里只存 SHA-256 摘要（与会话同一套哈希哲学），创建时明文只显示一次，可吊销可重签。`requireUser` 先查 cookie 会话、无会话再查 `Authorization: Bearer`，浏览器与外部智能体共用同一套 API。
- **D4 失败不阻断聊天**：ops / habits 落库失败只记日志并在回复中说明，与 persistPlan 同一容错模式；前端收到 `opsApplied > 0` 或 `plan` 后增量刷新对应数据，不整页重载。

## 2. 任务卡编排（A0–A9）

> 角色沿用既有四角色：**Architect**（契约与迁移）、**Backend**（服务端逻辑）、**Frontend**（页面与状态）、**QA**（测试与回归）。

### A0 契约定义与 schema 扩展（Architect）
- `lib/schemas.ts`：新增 `aiOpSchema`（discriminatedUnion，7 种指令见下表）挂到 `aiOutputSchema.ops`；`chatRequestSchema.mode` 增加 `'weekly-review'`；`ChatReply` 增加 `opsApplied: { ok: number; failed: number }`。
- `docs/CONTRACTS.md` 同步登记新错误码（`OP_TARGET_NOT_FOUND`、`API_KEY_INVALID`、`API_KEY_REVOKED` 等）与 ops 指令表。
- **验收**：`npm run check:errors` 通过；schema 单测覆盖每种子类型的合法/非法样例。

**ops 指令白名单（7 种）**

| 指令 | 参数 | 对应话术 |
| --- | --- | --- |
| `complete_task` | `target`(短ID) | 「写完周报了」 |
| `uncomplete_task` | `target` | 「那个先别标完成」 |
| `update_task` | `target, time?, title?, date?` | 「会议改到 3 点」「推到明天」 |
| `delete_task` | `target` | 「把明天的聚餐取消掉」 |
| `toggle_habit_check` | `habit`(名称), `date?, checked?` | 「帮我打卡今天的阅读」 |
| `create_recurring_task` | `title, time, repeatRule(daily/weekdays/weekly), startDate?…` | 「每周一三五晚上跑步」 |
| `update_preferences` | `tone?, detailed?, city?` | 「你以后简洁点」「我在深圳」 |

### A1 上下文注入：AI 看得见现状 + 自然语言查日程（Backend）
- `app/api/chat/route.ts`：新增 `loadUserContext(userId, today, planDate)`——取今天/明天/后天（含 planDate 若更远）的任务（时间、标题、完成态、短 ID）与习惯列表（今日是否已打卡），拼成紧凑文本块注入 system prompt。
- 依赖 A0 的短 ID 规则：注入块即 ID 映射表，`taskIdMap` 传入后续执行环节。
- **验收**：「我今天/明天有什么安排」能准确回答；E2E 断言回复包含真实任务标题。

### A2 ops 执行引擎（Backend）
- `app/api/chat/route.ts`：新增 `applyOps(userId, ops, taskIdMap)`——逐条白名单执行：任务类强制 `userId` 归属校验；`toggle_habit_check` 按名称忽略大小写匹配；`create_recurring_task` 复用 `expandOccurrenceDates`（30 天展开、提醒时间同步平移）；`update_preferences` 走 upsert。
- 执行结果记入日志并追加确定性回复说明（「已完成：写周报；未找到：#9」）；复盘模式（review/weekly-review）禁用 ops。
- **验收**：单测 + E2E 覆盖每条指令的成功与失败路径；越权引用（他人短 ID）返回 not-found 而非报错泄露。

### A3 前端刷新与模式入口（Frontend）
- `ChatView.tsx`：final 事件里 `opsApplied.ok + planApplied + habitsCreated.length > 0` 时调用 `bootstrap()` 增量刷新（或新增轻量 `refreshTasks()`）；`mode` 类型放宽到 `'plan' | 'review' | 'weekly-review'`。
- 侧边栏/聊天页新增「每周洞察」入口按钮。
- **验收**：对话后任务列表无需手动刷新即更新；a11y 检查通过。

### A4 每周洞察模式（Backend + Frontend）
- `route.ts`：`loadWeeklyDataSummary(userId, today)`——近 7 天：每日心情/能量曲线、每日专注分钟数、习惯打卡率（按习惯）、任务完成率；`buildWeeklyReviewSystemPrompt` 要求输出趋势解读 + 下周一条建议，plan/ops/habits 强制 null。
- **验收**：无数据周给出温和兜底文案；有数据周的趋势数字与 DB 统计一致（QA 用固定种子数据校验）。

### A5 API Key 数据模型与认证层（Architect + Backend）
- `prisma/schema.prisma`：`ApiKey { id, userId, name, tokenHash(unique), prefix(前8位展示用), createdAt, lastUsedAt, revokedAt }` + 迁移；`User` 增加反向关联。
- `lib/auth/api-keys.ts`：`createApiKey`（生成 `dmak_` token，明文只返回一次）、`hashApiKey`、`resolveApiKey`（吊销/不存在统一返回 null，不区分提示防探测）。
- `lib/auth/guard.ts`：`requireUser` 先 cookie 后 Bearer；命中 key 时异步更新 `lastUsedAt`（失败忽略）。**注意 `headers()` 只能在 Route Handler 用，Server Component 路径维持仅 cookie。**
- **验收**：Bearer 调通全部既有 API（tasks/habits/focus/preferences/export…）；吊销后立即失效；错误码进 CONTRACTS。

### A6 Key 管理 API（Backend）
- `app/api/keys/route.ts`（GET 列表——只回 name/prefix/时间，永不回 token；POST 创建，限每用户最多 5 把活跃 key）+ `app/api/keys/[id]/route.ts`（DELETE 吊销）；`guardWrite` + 限流全接上。
- **验收**：E2E 建 key→用 key 调 /api/state→吊销→401 全链路。

### A7 Key 管理 UI（Frontend）
- `SettingsView`（或账户区）新增「智能体接入」区块：创建时一次性弹窗展示完整 token（复制按钮），列表可吊销；空态说明看 `docs/AGENT_API.md`。
- **验收**：组件测试（创建流程/吊销确认）；移动端布局不破。

### A8 外部智能体接入文档（Architect）
- `docs/AGENT_API.md`：认证方式（Bearer）、全部可用端点速查表（沿用 11 组 API）、常见 agent 场景示例脚本（查今日安排/创建任务/打卡/拉周报数据）、安全建议（key 保密、按需吊销）。
- README 链接入口。
- **验收**：文档中的 curl 示例由 QA 实际跑通一遍。

### A9 全量回归与验收（QA）
- 新增/更新：schema 单测（ops 7 类 × 合法/非法）、E2E（上下文查询、ops 三条代表性指令、weekly-review、API Key 全链路）、`check:errors`、体积门。
- 终局门槛：lint 0 / tsc 0 / 全部单测 / build / check:bundle / e2e 全绿。

## 3. 波次与依赖

```
Wave 1（地基）  A0 ──► A1
                      │
Wave 2（操作）  A2 ──► A3        A4（仅依赖 A0，可与 Wave 2 并行）
                      │
Wave 3（开放）  A5 ──► A6 ──► A7
                      │
Wave 4（交付）  A8（依赖 A6）──► A9（依赖全部）
```

| 波次 | 卡 | 产出 |
| --- | --- | --- |
| 1 | A0、A1 | 契约就位；AI 答得上「今天/明天有什么安排」 |
| 2 | A2、A3、A4 | AI 能完成/改/删任务、打卡、建重复任务、改偏好；周报可看 |
| 3 | A5、A6、A7 | 外部智能体可持 key 操作全部功能 |
| 4 | A8、A9 | 文档交付 + 全绿回归 |

## 4. 角色执行提示词（复用）

- **Architect**：「你是 DayMind 的架构负责人。先读 docs/CONTRACTS.md 与 ADR-0001，再动手。所有对外结构变更必须先过 schema/错误码注册表，禁止路由里手写字符串错误码；迁移只增不破。」
- **Backend**：「你是 DayMind 后端工程师。所有 ops 执行必须强制 userId 归属校验；失败走 safePersist 风格 try/catch，绝不阻断聊天主流程；日志带短 ID 与结果，不落敏感信息。」
- **Frontend**：「你是 DayMind 前端工程师。改动最小化：复用 bootstrap/refresh 机制，不新增全局状态；交互组件补 a11y 属性（aria-pressed/aria-describedby）；不引入新依赖。」
- **QA**：「你是 DayMind 的 QA。每张卡先写失败用例再验证修复；E2E 用 msedge 通道；终局必须 lint/tsc/test/build/check:errors/check:bundle/e2e 七项全绿才算完成。」

## 5. 风险与回滚

| 风险 | 缓解 | 回滚 |
| --- | --- | --- |
| 本地 7B 输出 ops 格式抖动 | discriminatedUnion 宽容归一化（沿用 normalizedTimeSchema 经验）；失败即弃 ops 不弃回复 | 移除 aiOutputSchema.ops 字段 |
| ops 误操作删错任务 | delete/update 仅限注入上下文中的短 ID；回复中确定性复述执行结果 | 删除 applyOps 调用点 |
| API Key 泄露 | 只存哈希、可吊销、最多 5 把、lastUsedAt 审计 | revoke 即全失效，不涉及数据迁移回滚 |
| 上下文注入撑爆 prompt | 任务只取 3 天 + planDate，标题截断；超长截尾保最新 | 上下文块整体可独立摘除 |
| 周报统计与 UI 口径不一 | QA 用固定种子数据对拍 DB 统计 | weekly-review 仅是新增 mode，天然可禁用 |

## 6. 明确不做（本轮）

- ReAct 多轮工具循环：等云端大模型接入再演进（单轮 ops 覆盖 90% 场景）；
- API Key 细粒度 scope（读/写分离）：先全权限 + 可吊销，有真实需求再加 scope 字段；
- 自然语言直接查询任意历史区间：只注入今天/明天/后天，更多靠「每周洞察」。

---

## 7. 执行记录（2026-11-19 完成）

| 卡 | 状态 | 主要落点 |
| --- | --- | --- |
| A0 | ✅ | `lib/schemas.ts`（`aiOpSchema` 7 指令 discriminatedUnion、`reply` 容错、可选字段接受 null）；`lib/errors.ts` + `docs/CONTRACTS.md`（56 个错误码）；`ChatReply.opsApplied` |
| A1 | ✅ | `app/api/chat/route.ts` 的 `loadUserContext`：今天/明天/后天 + planDate 任务（短 ID）、习惯今日打卡状态注入 prompt |
| A2 | ✅ | `applyOps` 白名单执行（归属校验、逐条容错、确定性结果注记）；`inferPreferenceOps` 偏好兜底；习惯与重复任务/打卡的确定性去重；计划先落库再执行 ops |
| A3 | ✅ | `ChatView` 在 `opsApplied>0` 时 `bootstrap()` 刷新；新增「每周洞察」按钮；`mode` 类型三态贯通 `lib/api.ts` |
| A4 | ✅ | `loadWeeklyDataSummary`（任务完成率/专注/心情/习惯四维）+ `buildWeeklyReviewSystemPrompt`；plan/ops/habits 强制 null |
| A5 | ✅ | `prisma` 新增 `ApiKey`（迁移 `add_api_keys`）；`lib/auth/api-keys.ts`；`requireUser` 支持 Bearer，无效一律 401 |
| A6 | ✅ | `GET/POST /api/keys`、`DELETE /api/keys/[id]`（软吊销、上限 5 把、只回前缀） |
| A7 | ✅ | `app/components/ApiKeySection.tsx`（一次性明文 + 复制 + 吊销确认）挂到系统设置页 |
| A8 | ✅ | `docs/AGENT_API.md`（认证、端点速查、curl/Node 示例、安全建议）+ README 链接 |
| A9 | ✅ | 新增 `e2e/api-keys.spec.ts`；七项质量门：lint 0 / tsc 0 / 151 单测 / build / check:errors 56 / 体积 230.1KB（上限 249.9）/ **11 条 E2E 全过** |

### 实现中的关键修正

1. **模型对可选字段输出 null**：ops 全部可选字段改为 `nullish → undefined`，`reply` 缺省给空串由展示层兜底，避免整轮被 schema 拒绝。
2. **7B 串话**：历史记忆从 20 条降到 10 条，并把「只看最后一条用户消息」提为规则第 1 条。
3. **偏好指令只口头答应**：增加 `inferPreferenceOps` 确定性兜底（简洁→tone 80、温柔→tone 20、详细/简短→detailed），模型漏输出也能落库。
4. **习惯与重复任务重复创建**：同轮 ops 里出现同名 `create_recurring_task` / `toggle_habit_check` 时，habits 数组中的同名项被过滤。
5. **E2E 认证假阳性**：Playwright `request` fixture 共享浏览器 cookie，改用 `playwrightRequest.newContext()` 独立上下文验证 Bearer，改用走 `requireUser` 的 `/api/state` 断言。

### 已知限制（本地模型）

- qwen2.5:7b 在长上下文下 ops 输出仍有波动（偶发漏 date 字段、把偏好请求当成闲聊）。服务端已用确定性注记兜底（「（未执行）」提示 + 真实执行结果复述），不会出现「说做了但没做」的静默失败。
- 生产建议接云端大模型（`AI_API_URL` 改指向即可），单轮 ops 协议无需改动。

---

## 8. v2 能力补齐（2026-11-25）

> 触发：一轮代码审查发现「权限不足」的真实根因是工具面缺失 + plan 的破坏性覆盖，而非模型能力。

| 问题 | 修复 | 落点 |
| --- | --- | --- |
| 「加一条任务」只能走 plan，而 plan 会 `deleteMany` 当天所有非重复任务 | 新增 `create_task`；`persistPlan` 改为只替换 `source='ai'` 的条目，手写任务与同名条目保留并在回复中说明 | `lib/schemas.ts`、`app/api/chat/route.ts` |
| 不能拆子任务 | 新增 `add_subtask`（target + title，position 自动追加） | 同上 |
| 习惯只能创建与打卡，不能改/删 | 新增 `update_habit`（改名/图标/配色）、`delete_habit`（连带打卡记录） | 同上 |
| `update_task` 只能改时间/标题/日期 | 扩展 `desc` / `priority` / `estimatedMinutes` / `location` / `reminderAt` | 同上 |
| 上下文只有今天/明天/后天 | 扩为「过去 2 天 + 未来 6 天 + planDate」，上限 80 条，超出保留较新条目 | `loadUserContext` |
| API Key 全权限、可用 Key 签发 Key | 增加 `read/write/admin` scope；Key 不能创建/查看/吊销 Key，不能改密码或验证邮箱；`/api/export` 要求 admin | `lib/auth/*`、`app/api/keys/*` |
| 本地模型只认 127.0.0.1，局域网服务被当公网（强制 Key + 30s 超时） | `isLocalUrl` 支持 RFC1918 私网、IPv6 ULA/链路本地，并修正 `[::1]` 方括号匹配 | `lib/env.ts` |
| 文档默认 Ollama 11434，本机是 llama.cpp 8080 | `.env.example` / README 改为 llama.cpp 优先，标注 `-c 8192 --jinja`；新增 `.env.local` | `.env.example`、`README.md` |

**质量门**：tsc 0 / lint 0 / 154 单测 / check:errors 57。

**仍然不做**：ReAct 多轮工具循环（等云端模型）；Key 的读/写接口级白名单（当前只到 scope 粒度）。
