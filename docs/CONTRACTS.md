# DayMind 接口与协作契约（CONTRACTS）

> 本文件是并行改造期间的唯一契约来源。任何与本文冲突的实现以本文为准；需要变更先改本文并通知 Architect。

## 1. API 契约（不得改变）

### 1.1 成功响应

```json
{ "ok": true, "data": {} }
```

- HTTP 200（导出接口例外：直接返回文件流）；
- 所有 API 响应带 `Cache-Control: no-store`。

### 1.2 失败响应

```json
{ "ok": false, "error": { "code": "TASK_NOT_FOUND", "message": "任务不存在或已被删除" } }
```

- `code` 必须来自第 2 节的注册表；
- `message` 是给用户看的中文，不包含堆栈、SQL、密钥、路径；
- 5xx 只在服务端日志记录细节。

### 1.3 鉴权

- 除 `/api/health` 与 `/api/auth/*` 外，所有接口需要会话 cookie `daymind_session`；
- 外部智能体可用 `Authorization: Bearer dmak_xxx`，与 cookie 共用同一套接口；
- 每个 Key 带 scope：`read`（只读）/ `write`（读写，默认）/ `admin`（额外允许全量导出）；
- 任何 Bearer Key 都不能创建/查看/吊销 Key，也不能执行改密码、邮箱验证等账号安全操作；
- 未登录统一 `401 UNAUTHORIZED`，scope 不足统一 `403 KEY_SCOPE_FORBIDDEN`；
- 越权访问返回 `404`（不泄露资源是否存在）。

### 1.4 写请求守卫

所有 `POST` / `PATCH` / `DELETE` 必须先调用 `guardWrite(request)`，跨站返回 `403 CROSS_SITE_BLOCKED` 或 `ORIGIN_*`。

### 1.5 新增与扩展的接口（向后兼容）

| 接口 | 变更 | 说明 |
| --- | --- | --- |
| `GET /api/search?q=` | 新增 | 命令面板的全局搜索。`q` 去掉首尾空白后为 1–50 个字符，否则 `400 INVALID_REQUEST`。关键词里的 `%`、`_` 会被当作空白，不会被当成通配符；规整后没有可匹配内容时同样返回 400。按当前账号在任务（标题、描述）、习惯（名称）、日记（正文）、目标（标题、描述）中查找，每类最多 5 条，返回 `{ tasks, habits, journal, goals }`。日记只返回命中位置附近的片段 `snippet`，不返回全文。查询失败返回 `500 DATABASE_ERROR`。 |
| `GET /api/weather` | 扩展 | 天气可用时的返回里新增 `current`：当前气温、体感温度、天气现象、是否白天、湿度、风速。数据源没有实况时 `current` 为 `null`，调用方需退回显示当日预报。原有字段不变。 |

## 2. 错误码注册表（83 个）

> 命名规则：`<DOMAIN>_<REASON>`；新增码必须先在此登记，再在 `lib/errors.ts` 的 `ERROR_CODES` 中落地。

### SYSTEM（通用）

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_REQUEST` | 400 | 请求参数不合法（含 Zod 校验失败） |
| `INVALID_BODY` | 400 | 请求体读取失败 |
| `INVALID_JSON` | 400 | 请求体不是合法 JSON |
| `BODY_TOO_LARGE` | 413 | 请求体超过上限 |
| `RATE_LIMITED` | 429 | 触发限流，带 `Retry-After` |
| `DATABASE_ERROR` | 500 | 数据库读写失败 |
| `DB_UNAVAILABLE` | 503 | 健康检查时数据库不可用 |
| `STATE_LOAD_FAILED` | 500 | 加载快照失败 |
| `SERVER_MISCONFIGURED` | 500 | AI 环境变量无效 |
| `UPSTREAM_ERROR` | 502 | AI 上游不可用 |
| `AUTH_FAILED` | 500 | 账号模块未预期错误 |

### SECURITY

| code | HTTP | 语义 |
| --- | --- | --- |
| `UNAUTHORIZED` | 401 | 未登录或会话失效 |
| `CROSS_SITE_BLOCKED` | 403 | `Sec-Fetch-Site: cross-site` |
| `ORIGIN_INVALID` | 403 | `Origin` 无法解析（含 `null`） |
| `ORIGIN_MISMATCH` | 403 | `Origin` 与 `Host` 不一致 |

### AUTH

| code | HTTP | 语义 |
| --- | --- | --- |
| `EMAIL_TAKEN` | 409 | 邮箱已注册 |
| `USERNAME_TAKEN` | 409 | 登录账号已被占用 |
| `ACCOUNT_NOT_FOUND` | 404 | 邮箱未注册（验证码登录前置提示） |
| `INVALID_CREDENTIALS` | 401 | 账号或密码不正确（统一文案） |
| `ACCOUNT_DISABLED` | 403 | 账号不可登录（`!unusable`） |
| `INVALID_PASSWORD` | 400 | 当前密码不正确 / 新旧相同 |
| `CODE_INVALID` | 400 | 验证码错误或过期 |
| `CODE_TOO_MANY_ATTEMPTS` | 429 | 验证码尝试超 5 次 |
| `ALREADY_VERIFIED` | 409 | 邮箱已验证 |
| `MAIL_NOT_CONFIGURED` | 503 | SMTP 未配置 |
| `MAIL_SEND_FAILED` | 503 | SMTP 发送失败 |

### TASK

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_TASK` | 400 | 任务参数不合法 |
| `TASK_NOT_FOUND` | 404 | 任务不存在或不属于当前用户 |
| `TASK_LIST_FAILED` | 500 | 任务列表读取失败 |
| `TASK_CREATE_FAILED` | 500 | 任务创建失败 |
| `TASK_UPDATE_FAILED` | 500 | 任务更新失败 |
| `TASK_DELETE_FAILED` | 500 | 任务删除失败 |

### NOTIFICATION（灵动岛）

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_NOTIFICATION` | 400 | 通知参数不合法 |
| `NOTIFICATION_NOT_FOUND` | 404 | 通知不存在或已失效 |
| `NOTIFICATION_CREATE_FAILED` | 500 | 通知创建失败 |
| `NOTIFICATION_UPDATE_FAILED` | 500 | 通知状态更新失败 |

### UNDO（AI 删除撤销）

| code | HTTP | 语义 |
| --- | --- | --- |
| `UNDO_NOT_FOUND` | 404 | 撤销记录不存在或已被使用 |
| `UNDO_EXPIRED` | 410 | 撤销窗口已过期 |
| `UNDO_FAILED` | 500 | 恢复任务失败 |

### SUBTASK

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_SUBTASK` | 400 | 子任务参数不合法 |
| `SUBTASK_NOT_FOUND` | 404 | 子任务不存在或不属于当前用户 |
| `SUBTASK_CREATE_FAILED` | 500 | 子任务创建失败 |
| `SUBTASK_UPDATE_FAILED` | 500 | 子任务更新失败 |
| `SUBTASK_DELETE_FAILED` | 500 | 子任务删除失败 |

### HABIT

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_HABIT` | 400 | 习惯参数不合法 |
| `INVALID_HABIT_CHECK` | 400 | 打卡参数不合法 |
| `HABIT_NOT_FOUND` | 404 | 习惯不存在 |
| `HABIT_LIST_FAILED` | 500 | 习惯列表读取失败 |
| `HABIT_CREATE_FAILED` | 500 | 习惯创建失败 |
| `HABIT_UPDATE_FAILED` | 500 | 习惯更新失败 |
| `HABIT_DELETE_FAILED` | 500 | 习惯删除失败 |
| `HABIT_TOGGLE_FAILED` | 500 | 打卡写入失败 |

### PREFERENCE / EXPORT

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_PREFERENCES` | 400 | 偏好参数不合法 |
| `PREFERENCES_UPDATE_FAILED` | 500 | 偏好保存失败 |
| `EXPORT_FAILED` | 500 | 数据导出失败 |

### AI OPS（智能体操作指令）

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_OP` | 400 | 操作指令参数不合法 |
| `OP_TARGET_NOT_FOUND` | 404 | 操作目标不存在或不属于当前用户 |

### API KEY（外部智能体接入）

| code | HTTP | 语义 |
| --- | --- | --- |
| `INVALID_API_KEY_NAME` | 400 | API Key 名称不合法（1–40 字符） |
| `API_KEY_LIMIT` | 409 | 活跃 Key 超过 5 个上限 |
| `API_KEY_NOT_FOUND` | 404 | Key 不存在或已吊销 |
| `API_KEY_LIST_FAILED` | 500 | Key 列表读取失败 |
| `API_KEY_CREATE_FAILED` | 500 | Key 创建失败 |
| `API_KEY_REVOKE_FAILED` | 500 | Key 吊销失败 |
| `KEY_SCOPE_FORBIDDEN` | 403 | Key 的 scope 不足以执行该操作（只读写数据、非 admin 导出、Key 管理 Key） |

### AI PROVIDER（模型服务配置）

| code | HTTP | 语义 |
| --- | --- | --- |
| `AI_PROVIDER_NOT_FOUND` | 404 | Provider 不存在或不属于当前用户 |
| `AI_PROVIDER_LIMIT` | 409 | 每个账号最多 5 个 Provider |
| `AI_PROVIDER_INVALID_URL` | 400 | 地址不合法（cloud 非 https / 指向私网 / 元数据地址） |
| `AI_PROVIDER_TEST_FAILED` | 502 | 测试连接失败（上游不可达或返回非 200） |
| `SECRETS_KEY_MISSING` | 500 | 未配置 `SECRETS_KEY`，无法加密保存云端 Key |

### PREVIEW（执行前预览）

| code | HTTP | 语义 |
| --- | --- | --- |
| `PREVIEW_NOT_FOUND` | 404 | 预览不存在或不属于当前用户 |
| `PREVIEW_EXPIRED` | 410 | 预览超过 10 分钟有效期，需重新生成 |

### TASK ENGINE（重排 / 冲突）

| code | HTTP | 语义 |
| --- | --- | --- |
| `RESCHEDULE_FAILED` | 500 | 重排写入失败（事务已回滚） |

### CALENDAR（ICS）

| code | HTTP | 语义 |
| --- | --- | --- |
| `ICS_PARSE_FAILED` | 400 | ICS 解析失败，message 带行号 |

### JOURNAL（日记）

| code | HTTP | 语义 |
| --- | --- | --- |
| `JOURNAL_SAVE_FAILED` | 500 | 日记保存失败 |

### GOAL（目标 / 项目）

| code | HTTP | 语义 |
| --- | --- | --- |
| `GOAL_NOT_FOUND` | 404 | 目标不存在或不属于当前用户 |

### INBOX（分享捕获）

| code | HTTP | 语义 |
| --- | --- | --- |
| `INBOX_TOKEN_INVALID` | 404 | 捕获令牌无效或已重置 |

> **认证失败统一用 `UNAUTHORIZED`**：无论 Bearer 不存在、格式错误、已吊销还是过期，都返回同一个码，
> 不给探测者区分「key 是否存在」的机会。

## 3. 错误处理实现约定（C3）

1. `lib/errors.ts` 导出：
   - `ERROR_CODES: Record<ErrorCode, { status: number; message: string }>`
   - `class AppError extends Error { code; status; message; details? }`
   - `toErrorResponse(error: unknown, scope: string): NextResponse`
2. `AuthError`、`MailError` 继承 `AppError`，保留原有 `code/status`。
3. `toErrorResponse` 的映射顺序：
   - `AppError` → 自身 status/code/message；
   - `ZodError` → `INVALID_REQUEST` 400，message 取第一条 issue；
   - Prisma `P2025` → 404（由调用方给具体 code，缺省 `TASK_NOT_FOUND` 不合法，必须显式传）；
   - Prisma `P2002` → `EMAIL_TAKEN` 仅限 User.email，其它 409 需显式；
   - 其它 → `AUTH_FAILED`/`DATABASE_ERROR` 按 scope，500，并 `logApi('error')`。
4. 5xx 日志字段：`ts, scope, level, event, code, requestId?, userId?`；不含请求体全文。
5. 前端 `lib/api.ts` 增加 `ApiError { code, status, message }`，`requestJson` 抛出它；现有 catch 仍读 `message`。

## 4. Store 分片契约（C1）

对外只暴露 `useAppStore`（以及 `isTaskOnDate`、`GREETING`），**action/selector 名与签名不得改变**。

| slice | state | actions | 备注 |
| --- | --- | --- | --- |
| `ui` | `activeView`、`selectedTaskId`、`sending`、`ready`、`loadError`、`commandOpen`、`journalTargetDate` | `setActiveView`、`selectTask`、`setSending`、`setCommandOpen`、`openJournalDate`、`clearJournalTargetDate` | 纯 UI 状态；`openJournalDate` 一次写入视图与目标日期，日记视图读到后调用 `clearJournalTargetDate` |
| `auth` | `account` | `bootstrap`、`logout`、`setAccount` | `bootstrap` 会一次写入 tasks/chat/preferences/energy/mood/account，允许跨 slice `set` |
| `task` | `tasks` | `toggleTask`、`addTask`、`updateTask`、`deleteTask`、`addSubtask`、`toggleSubtask`、`deleteSubtask`、`applyPlan` | 乐观更新 + 失败回滚逻辑保持不变 |
| `chat` | `chatHistory` | `addMessage`、`replaceLastMessage` | `GREETING` 常量在此定义并 re-export |
| `preference` | `preferences`、`energy`、`mood` | `updatePreferences`、`setEnergy`、`applyMeta` | `queuePreferenceSync` 保持 400ms 防抖、空昵称跳过 |
| `focus` | `focus` | `startFocus`、`stopFocus` | 仅内存态 |
| `editor` | `editor` | `openTaskEditor`、`closeTaskEditor` | 弹窗开关与默认日期 |
| `notification` | `notifications` | `dismissNotification`、`markAllRead` | 灵动岛与通知中心共用 |
| `weather` | `weather`、`weatherRetryAt` | `loadWeather` | 灵动岛与首页天气卡片共用同一份缓存：10 分钟内不重复请求，失败后 1 分钟内不重试，并保留上一次成功的天气 |

文件布局：

```
app/store/
├─ types.ts            # AppState 组合类型、TaskEditorState
├─ slices/
│  ├─ uiSlice.ts
│  ├─ authSlice.ts
│  ├─ taskSlice.ts
│  ├─ chatSlice.ts
│  ├─ preferenceSlice.ts
│  ├─ focusSlice.ts
│  ├─ editorSlice.ts
│  ├─ notificationSlice.ts
│  └─ weatherSlice.ts
└─ useAppStore.ts      # ≤120 行，只做组合与 re-export
```

## 5. 文件所有权

| Owner | 可写路径 |
| --- | --- |
| A1 Architect | `docs/**`、`README.md`、`AGENTS.md` |
| A2 Backend | `lib/errors.ts`、`lib/observability.ts`、`lib/http.ts`、`app/api/**`、`scripts/check-*.mjs` |
| A3 Frontend | `app/store/**`、`app/components/AppShell.tsx`、`app/components/ViewSkeleton.tsx` |
| A4 QA | `vitest.config.ts`、`vitest.setup.ts`、`app/**/__tests__/**`、`e2e/**`、`playwright.config.ts`、`package.json`、`.github/workflows/ci.yml` |

规则：

- 跨所有权改动必须先沟通，由 owner 落盘；
- `package.json` 与 CI 只由 A4 改；其他人给精确 diff 片段；
- 同一文件不允许两个 agent 同时改。

## 6. 质量门

每个波次结束（Architect 执行）：

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run check:errors   # C3/C7 后
npm run check:bundle   # C7 后
npm run e2e            # C6 后
```

验收标准：

| 门 | 通过条件 |
| --- | --- |
| lint / typecheck | 0 error / 0 warning |
| test | 现有 102 + 新增全部通过 |
| build | 成功，且首屏 JS 不高于 C2 记录值 + 10% |
| check:errors | 无未注册错误码 |
| check:bundle | 不超过 baseline 10% |
| e2e | 5 条主链路通过 |

## 7. 变更协议

1. 需要新增错误码 → 先改本文件第 2 节 + `ERROR_CODES`，再使用；
2. 需要新增 store action → 先改第 4 节，再实现；
3. 需要新依赖 → 提给 A4，说明用途、体积、替代方案；
4. 需要改 API 契约 → 本文件升版本号并在 PR 说明兼容性。
