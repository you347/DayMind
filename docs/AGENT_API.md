# DayMind 智能体接入指南（AGENT API）

> **面向**：你自己的另一个 agent 系统 / 脚本 / 自动化流程。
> **能力**：拿到一把 API Key 后，可调用 DayMind 的全部业务接口——读写任务、发送灵动岛通知、习惯打卡、专注记录、偏好、导出数据，以及与内置 AI 对话。
> **配套**：Key 在 DayMind「系统设置 → 智能体接入」里创建，明文只显示一次。

---

## 1. 认证

所有请求带同一个头即可，不需要 cookie：

```http
Authorization: Bearer dmak_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

- Key 由 `dmak_` + 32 字节随机串组成，服务端只存 SHA-256 摘要，**库泄露也无法还原**；
- 每个账号最多 5 把活跃 Key，可随时在设置页吊销，**吊销立即生效**；
- Key 无效、已吊销、格式错误统一返回 `401 UNAUTHORIZED`，不区分原因（防探测）；
- 每把 Key 有独立 scope，创建时选择、列表里可见：

| scope | 能做什么 | 典型用途 |
| --- | --- | --- |
| `read` | 只读任务、习惯、专注、心情、天气、对话 | 只做汇总/展示的 agent |
| `write`（默认） | 在只读基础上读写业务数据、与内置 AI 对话 | 自动化脚本、另一个 agent |
| `admin` | 在读写基础上允许 `GET /api/export` | 备份任务 |

> 任何 Bearer Key 都**不能**创建/查看/吊销 Key，也不能改密码或验证邮箱——这些只接受浏览器会话，避免一把泄露的 key 自己提权或把主人锁在门外。scope 不足返回 `403 KEY_SCOPE_FORBIDDEN`。

> 浏览器里的 cookie 会话与 Bearer Key 共用同一套接口，互相不影响。

## 2. 响应约定

成功：

```json
{ "ok": true, "data": { } }
```

失败（HTTP 状态码同样有语义）：

```json
{ "ok": false, "error": { "code": "TASK_NOT_FOUND", "message": "任务不存在或已被删除" } }
```

完整错误码见 [`docs/CONTRACTS.md`](./CONTRACTS.md) 第 2 节。

## 3. 端点速查

### 快照与账号

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/state` | **推荐入口**：一次拿到任务、未读通知、对话、偏好、心情、账号 |
| GET | `/api/auth/me` | 当前账号信息（用 Key 调用可验证 Key 是否有效） |
| GET | `/api/health` | 健康检查（无需认证） |

### 灵动岛通知

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/notifications` | 发送一条灵动岛通知；`dedupeKey` 用于幂等去重 |
| PATCH | `/api/notifications/[id]` | 标记已读：`{ "read": true }` |

通知独立于日历任务，不参与排程、冲突检测或完成统计；默认 24 小时过期。`GET /api/state` 只返回当前未读且未过期的通知。

### 任务

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/tasks` | 任务列表 |
| POST | `/api/tasks` | 创建任务；`repeatRule: daily/weekdays/weekly` 会展开 30 天 |
| PATCH | `/api/tasks/[id]` | 改标题/时间/日期/完成状态等 |
| DELETE | `/api/tasks/[id]` | 删除任务 |
| POST | `/api/tasks/restore` | 撤销 AI 删除：`{ "tokens": ["..."] }`，10 分钟窗口内恢复任务与子任务 |
| POST | `/api/tasks/[id]/subtasks` | 加子任务 |
| PATCH / DELETE | `/api/subtasks/[id]` | 改 / 删子任务 |

创建任务请求体示例：

```json
{
  "title": "晨跑",
  "date": "2026-11-20",
  "time": "07:00",
  "desc": "",
  "priority": "medium",
  "repeatRule": "weekdays"
}
```

### 习惯与打卡

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/habits` | 习惯列表（含最近 90 天打卡日期） |
| POST | `/api/habits` | 新建习惯：`{ name, icon?, color? }` |
| PATCH / DELETE | `/api/habits/[id]` | 改 / 删习惯 |
| POST | `/api/habits/[id]/toggle` | 打卡：`{ date: "2026-11-20", checked?: true }`，省略 `checked` 为切换 |

### 专注与心情

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/focus` | 专注记录 |
| POST | `/api/focus` | 写入一次专注会话（`taskId` 必填） |
| GET | `/api/mood?days=7` | 心情/能量历史 |

### 偏好、导出与 AI

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| PATCH | `/api/preferences` | 改昵称、语气、详细度、城市等 |
| GET | `/api/export` | 导出全部数据（JSON 附件） |
| POST | `/api/chat` | 与内置 AI 对话（支持 `mode: plan / review / weekly-review`、`stream: true`） |
| GET | `/api/weather` | 天气摘要 |

### V3 新增端点

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / POST | `/api/ai/providers` | 模型配置列表 / 新增（≤5 个，Key 只回末四位） |
| PATCH / DELETE | `/api/ai/providers/[id]` | 修改 / 删除；`apiKey: ''` 表示清除 |
| POST | `/api/ai/providers/[id]/test` | 测试连接，10s 超时 |
| POST | `/api/tasks/reschedule` | 断点重排：`{ date, energy? }`，只动 `fixed=false` 的未完成任务 |
| GET | `/api/tasks/conflicts?date=` | 同日时间重叠 |
| POST | `/api/chat` | 加 `confirm: 'always'` 返回 `pending` + `previewId`，不落库；带 `previewId` 再调一次才执行 |
| GET / PUT | `/api/journal?date=` / `/api/journal` | 日记读取 / upsert |
| GET / POST | `/api/goals` | 目标列表 / 新建 |
| PATCH / DELETE | `/api/goals/[id]` | 修改 / 删除（任务脱钩，不级联删除） |
| GET / POST | `/api/inbox/token` | 获取 / 重置捕获令牌 |
| POST | `/api/inbox/[token]` | 免登录捕获（不需要 Authorization，30 次/分钟/IP） |
| POST | `/api/templates/apply` | 应用模板 `{ id, startDate? }` |
| GET | `/api/calendar/export` | 导出 `.ics` |
| POST | `/api/calendar/import` | 导入 `.ics` `{ ics, goalId? }` |

> 重排与冲突接口由外部 agent 直接调用时不需要走 `/api/chat`；`plan_day` 仍适合「整日重新规划」这类需要语言理解的场景。

### Key 管理（通常只在设置页用）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/keys` | 列出 Key（只回前缀） |
| POST | `/api/keys` | 创建 Key（明文只回一次） |
| DELETE | `/api/keys/[id]` | 吊销 Key |

## 4. 典型场景

### 4.1 先验证 Key，再读今日安排

```bash
export DAYMIND_KEY="dmak_xxx"
export DAYMIND_BASE="http://127.0.0.1:3000"

curl -s "$DAYMIND_BASE/api/auth/me" -H "Authorization: Bearer $DAYMIND_KEY"
curl -s "$DAYMIND_BASE/api/state" -H "Authorization: Bearer $DAYMIND_KEY"
```

### 4.2 发送一条灵动岛提醒

```bash
curl -s -X POST "$DAYMIND_BASE/api/notifications" \
  -H "Authorization: Bearer $DAYMIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"任务回顾","body":"回顾一下《项目复盘》，建议先复核关键结论。","level":"info","dedupeKey":"verbot-task-123-run-456","expiresAt":"2026-11-28T10:00:00Z"}'
```

### 4.3 创建一条明日任务

```bash
curl -s -X POST "$DAYMIND_BASE/api/tasks" \
  -H "Authorization: Bearer $DAYMIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"项目复盘","date":"2026-11-20","time":"15:00","desc":"","priority":"high"}'
```

### 4.4 帮用户打卡

```bash
curl -s -X POST "$DAYMIND_BASE/api/habits/<habitId>/toggle" \
  -H "Authorization: Bearer $DAYMIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"date":"2026-11-19","checked":true}'
```

### 4.5 让 DayMind 内置 AI 动手（ops 协议）

`POST /api/chat` 的模型输出里可携带 `ops` 数组，由 DayMind 白名单执行。外部 agent 也可以直接复用这套对话接口：

```bash
curl -s -X POST "$DAYMIND_BASE/api/chat" \
  -H "Authorization: Bearer $DAYMIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [{"role":"user","content":"把牙医预约改到明天下午4点"}],
    "localDate": "2026-11-19",
    "localTime": "22:00"
  }'
```

返回的 `data.opsApplied` 会告诉你有几条指令成功、几条失败。若本轮删除过任务，`data.deletedTasks` 会给出 `{ token, title }` 列表，可在 10 分钟内调用 `POST /api/tasks/restore` 撤销。

当前 ops 白名单（11 种）：

| 指令 | 参数 | 典型话术 |
| --- | --- | --- |
| `create_task` | `title, time, date?, desc?, priority?, estimatedMinutes?, location?` | 「明天下午三点加个会」 |
| `complete_task` | `target`(短 ID) | 「写完了」 |
| `uncomplete_task` | `target` | 「那个先别标完成」 |
| `update_task` | `target, time?, title?, date?, desc?, priority?, estimatedMinutes?, location?, reminderAt?` | 「推迟到 4 点」「标成高优先级」 |
| `delete_task` | `target` | 「取消明天的聚餐」 |
| `add_subtask` | `target, title` | 「把写报告拆成三步」 |
| `toggle_habit_check` | `habit, date?, checked?` | 「帮我打卡阅读」 |
| `update_habit` | `habit, name?, icon?, color?` | 「把阅读习惯改名成读书」 |
| `delete_habit` | `habit` | 「删掉喝水这个习惯」 |
| `create_recurring_task` | `title, time, repeatRule, startDate?, desc?` | 「每周一三五晚七点跑步」 |
| `update_preferences` | `tone?, detailed?, city?` | 「以后简洁点」「我在深圳」 |

返回的 `data.opsApplied` 会告诉你有几条指令成功、几条失败；失败原因会写进 `reply`（例如「找不到编号 #9（未执行）」）。`target` 只能是本次上下文注入的短 ID（`#1..#n`），服务端会强制 `userId` 归属校验。

### 4.6 Node.js 最小客户端

```js
const BASE = 'http://127.0.0.1:3000';
const headers = {
  Authorization: `Bearer ${process.env.DAYMIND_KEY}`,
  'Content-Type': 'application/json',
};

async function call(path, init = {}) {
  const response = await fetch(`${BASE}${path}`, { ...init, headers: { ...headers, ...init.headers } });
  const payload = await response.json();
  if (!payload.ok) throw new Error(`${payload.error.code}: ${payload.error.message}`);
  return payload.data;
}

const state = await call('/api/state');
console.log(`今天有 ${state.tasks.length} 条任务`);
```

## 5. 安全建议

1. **Key 等同密码**：不要提交进 Git、不要写进前端代码，放在环境变量或密钥管理里；
2. 一个系统一把 Key，命名写清用途，出问题只吊销那一把；
3. **按最小权限选 scope**：只读脚本给 `read`，需要写数据才给 `write`，导出备份才给 `admin`；
4. 定期看列表里的「最近使用」时间，异常立即吊销；
5. 对外暴露 DayMind 时（反向代理），建议只放行 `/api/*` 且强制 HTTPS；
6. 写操作有跨站守卫与限流（chat 20 次/分钟、export 10 次/分钟），脚本请做退避重试。

## 6. 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `401 UNAUTHORIZED` | Key 错误/已吊销/格式不对 | 重新创建；确认 `Bearer ` 后有空格 |
| `403 CROSS_SITE_BLOCKED` | 浏览器带 `Sec-Fetch-Site: cross-site` | 服务端脚本一般不会触发；检查代理是否改写请求头 |
| `429 RATE_LIMITED` | 触发限流 | 按 `Retry-After` 秒数退避 |
| `404 TASK_NOT_FOUND` | 任务不属于当前 Key 的账号 | Key 绑定创建者账号，不能跨账号操作 |
