# DayMind MCP Server

让 Claude Desktop / Cursor / 任意 MCP 客户端直接读写 DayMind：查今日安排、建任务、打卡、生成计划、导出 ICS。

独立 Node 进程，走 **stdio** 传输，只通过 `Authorization: Bearer <DayMind API Key>` 调 DayMind 的 `/api/*`，不依赖 Next 运行时。

## 1. 前置条件

- Node.js >= 20
- DayMind 已启动（默认 `http://127.0.0.1:3000`）
- 一把 `dmak_` 开头的 API Key：DayMind「系统设置 → 智能体接入 → 创建 Key」（scope 至少 `write`）

```bash
cd mcp
npm install
```

## 2. 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `DAYMIND_BASE_URL` | 否 | DayMind 地址，默认 `http://127.0.0.1:3000` |
| `DAYMIND_API_KEY` | 是 | `dmak_` 开头；只存在客户端配置里，不要提交进 Git |

## 3. Claude Desktop 配置

编辑 `claude_desktop_config.json`：

- macOS：`~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows：`%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "daymind": {
      "command": "node",
      "args": ["C:\\Users\\Lenovo\\Desktop\\DayMind\\mcp\\server.mjs"],
      "env": {
        "DAYMIND_BASE_URL": "http://127.0.0.1:3000",
        "DAYMIND_API_KEY": "dmak_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
      }
    }
  }
}
```

改完完全退出并重启 Claude Desktop（不是关闭窗口）。

## 4. Cursor 配置

编辑 `~/.cursor/mcp.json`（或项目内 `.cursor/mcp.json`）：

```json
{
  "mcpServers": {
    "daymind": {
      "command": "node",
      "args": ["C:\\Users\\Lenovo\\Desktop\\DayMind\\mcp\\server.mjs"],
      "env": {
        "DAYMIND_BASE_URL": "http://127.0.0.1:3000",
        "DAYMIND_API_KEY": "dmak_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
      }
    }
  }
}
```

在 Cursor 的 Settings → MCP 里应能看到 `daymind` 显示绿色/已连接。

> macOS / Linux 把 `args` 里的路径换成绝对路径，例如 `/Users/you/DayMind/mcp/server.mjs`，并使用正斜杠。

## 5. 验证连通性（重要）

首次接入后，先让模型调用 **`list_tasks`**（或 `get_state`）：

- 返回任务数组 → Key 与地址都正确；
- 返回 `UNAUTHORIZED: ...` → Key 错误/已吊销；
- 返回 `DAYMIND_UNREACHABLE` → DayMind 没启动，或 `DAYMIND_BASE_URL` 写错；
- 返回 `MISSING_API_KEY` → `env` 里没配上 `DAYMIND_API_KEY`。

`list_tasks` 通过后再用需要写权限的 `create_task` / `complete_task` / `toggle_habit`。

## 6. 工具一览

| tool | 用途 |
| --- | --- |
| `get_state` | 一次拿任务 + 习惯 + 偏好 + 账号；回答「我今天有什么」的首选 |
| `list_tasks` | 按 `date` / `from`+`to` 查任务 |
| `create_task` | 新建一条任务 |
| `update_task` | 改时间/标题/日期/描述/优先级/耗时/地点/提醒 |
| `complete_task` | 标记完成 / 取消完成 |
| `delete_task` | 删除任务（仅用户明确要求时） |
| `add_subtask` | 给任务拆子任务 |
| `list_habits` | 习惯列表 + 最近 90 天打卡 |
| `toggle_habit` | 习惯打卡 / 取消打卡 |
| `get_insights` | 聚合最近 N 天任务、心情、专注，供周报 |
| `plan_day` | 交给内置 AI 规划一天（超时 120s） |
| `reschedule_day` | 按能量重排一天（依赖 `/api/tasks/reschedule`） |
| `get_conflicts` | 查某天日程冲突（依赖 `/api/tasks/conflicts`） |
| `export_ics` | 取 `/api/calendar/export` 的 ICS 文本或下载提示 |

## 7. 错误语义

DayMind 统一 envelope：`{ ok: true, data }` / `{ ok: false, error: { code, message } }`。

- `ok=false` 时，MCP 返回的 tool error 原文为 `CODE: message`（例如 `TASK_NOT_FOUND: 任务不存在或已被删除`），不会吞成 “failed”；
- 网络/超时错误码：`DAYMIND_UNREACHABLE`、`REQUEST_TIMEOUT`；
- 尚未合并的接口（如 `reschedule_day` / `get_conflicts`）不会报崩溃，而是返回一段「接口未就绪」的可读说明，建议改用 `get_state` / `list_tasks`。

## 8. 本地测试

```bash
node --test mcp/server.test.mjs
```

测试只 spawn 本进程做 `initialize` + `tools/list`，**不需要 DayMind 服务在跑**。
