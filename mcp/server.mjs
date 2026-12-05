#!/usr/bin/env node
/**
 * DayMind MCP server（stdio）
 *
 * 独立进程，不依赖 Next 运行时：只通过 HTTP 调 DayMind 的 /api/* 接口。
 * 认证：Authorization: Bearer ${DAYMIND_API_KEY}
 * 基址：DAYMIND_BASE_URL（默认 http://127.0.0.1:3000）
 *
 * 设计约束：
 * - 不写死 baseURL 与 key；
 * - 任何路径都不把 DAYMIND_API_KEY 写进日志 / 错误 / tool 返回值；
 * - 统一解 envelope，ok=false 时把 error.code 与 error.message 原样作为 tool error 返回。
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const DEFAULT_BASE_URL = 'http://127.0.0.1:3000';
const DEFAULT_TIMEOUT_MS = 30_000;
/** 本地模型生成完整计划常需 1–2 分钟，与 Next 端 /api/chat 的超时对齐 */
const PLAN_TIMEOUT_MS = 120_000;

/** 配置每次请求时读取，方便宿主进程（Claude / Cursor）注入环境变量 */
function readConfig() {
  const rawBase = (process.env.DAYMIND_BASE_URL || '').trim() || DEFAULT_BASE_URL;
  return {
    baseUrl: rawBase.replace(/\/+$/, ''),
    apiKey: (process.env.DAYMIND_API_KEY || '').trim(),
  };
}

class DayMindError extends Error {
  constructor(code, message, { status = 0, notReady = false } = {}) {
    super(message);
    this.name = 'DayMindError';
    this.code = code;
    this.status = status;
    this.notReady = notReady;
  }
}

function truncate(value, max = 300) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 原始请求：返回 { status, contentType, raw, payload, envelope }；网络/超时/业务错误直接抛 DayMindError */
async function send(pathname, { method = 'GET', body, query, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const { baseUrl, apiKey } = readConfig();
  if (!apiKey) {
    throw new DayMindError(
      'MISSING_API_KEY',
      '未配置 DAYMIND_API_KEY：请在 MCP 客户端配置里填入 dmak_ 开头的 Key（DayMind 设置 → 智能体接入）。',
    );
  }

  const url = new URL(`${baseUrl}${pathname}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }

  const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json, text/plain, */*' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new DayMindError(
        'REQUEST_TIMEOUT',
        `${method} ${pathname} 请求超时（${Math.round(timeoutMs / 1000)}s）。DayMind 可能未启动或正在忙碌。`,
      );
    }
    throw new DayMindError(
      'DAYMIND_UNREACHABLE',
      `无法连接 DayMind（${baseUrl}）：请确认服务已启动，且 DAYMIND_BASE_URL 正确。`,
    );
  }

  const raw = await response.text();
  let payload;
  try {
    payload = raw.length > 0 ? JSON.parse(raw) : undefined;
  } catch {
    payload = undefined;
  }

  const isEnvelope =
    payload !== undefined && payload !== null && typeof payload === 'object' && typeof payload.ok === 'boolean';

  if (isEnvelope) {
    if (!payload.ok) {
      throw new DayMindError(
        payload.error?.code || `HTTP_${response.status}`,
        payload.error?.message || '请求失败',
        { status: response.status },
      );
    }
    return { status: response.status, contentType: response.headers.get('content-type') || '', raw, payload, envelope: true };
  }

  // 没有 envelope：404/405 基本意味着路由还没合并（例如 C6 的 /api/tasks/reschedule）
  if (response.status === 404 || response.status === 405) {
    throw new DayMindError(
      'ENDPOINT_NOT_READY',
      `${pathname} 接口尚未就绪（HTTP ${response.status}），可能仍在开发或未合并。`,
      { status: response.status, notReady: true },
    );
  }
  if (!response.ok) {
    throw new DayMindError(`HTTP_${response.status}`, truncate(raw) || `${method} ${pathname} 返回空响应`, {
      status: response.status,
    });
  }

  return { status: response.status, contentType: response.headers.get('content-type') || '', raw, payload, envelope: false };
}

/** 解 envelope 的常规调用：成功返回 data，失败抛 DayMindError */
async function request(pathname, options) {
  const result = await send(pathname, options);
  if (result.envelope) return result.payload.data;
  return result.payload !== undefined ? result.payload : result.raw;
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toText(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: 'text', text }] };
}

function toErrorText(error) {
  const text =
    error instanceof DayMindError
      ? `${error.code}: ${error.message}`
      : `MCP_TOOL_ERROR: ${error instanceof Error ? error.message : String(error)}`;
  return { isError: true, content: [{ type: 'text', text }] };
}

/** 统一兜底：业务/网络错误都以可读文本返回，不让进程崩溃 */
function handler(fn) {
  return async (args) => {
    try {
      return toText(await fn(args ?? {}));
    } catch (error) {
      return toErrorText(error);
    }
  };
}

/** 对「可能尚未合并」的接口做降级：返回可读的接口未就绪说明，而不是崩溃 */
async function withNotReady(label, fn) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof DayMindError && error.notReady) {
      return [
        `接口未就绪：${label} 在当前 DayMind 版本中还不可用。`,
        '',
        `原因：${error.message}`,
        '建议：先用 get_state / list_tasks 读取现状，等该接口合并后再试；或稍后重试。',
      ].join('\n');
    }
    throw error;
  }
}

const dateKey = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
  .describe('本地日期，格式 YYYY-MM-DD（例如 2026-11-25）');
const timeKey = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间格式应为 HH:mm（00:00–23:59）')
  .describe('24 小时制时间，格式 HH:mm（例如 09:30）');
const priorityEnum = z.enum(['low', 'medium', 'high']).describe('优先级：low / medium / high');

const server = new McpServer(
  { name: 'daymind-mcp', version: '1.0.0' },
  {
    instructions:
      'DayMind 是你的日程与习惯后端。回答「我今天有什么安排」时优先调用 get_state（一次拿任务/习惯/偏好/账号）。' +
      '写操作前先用 list_tasks 或 get_state 确认目标任务的真实 id；删除任务必须经用户明确要求。' +
      '遇到 ENDPOINT_NOT_READY 说明该接口尚未上线，改用 get_state/list_tasks 手工核对。',
  },
);

// 1. get_state —— 回答「我今天有什么」的首选入口
server.registerTool(
  'get_state',
  {
    title: '获取完整状态',
    description:
      '一次返回任务、习惯（含最近 90 天打卡）、偏好、能量/心情与账号信息。' +
      '当用户问「我今天/这周有什么安排」「我有哪些习惯」「我的偏好是什么」时优先用它，避免多次往返。',
    inputSchema: {},
  },
  handler(async () => {
    const [state, habits] = await Promise.all([request('/api/state'), request('/api/habits')]);
    return {
      account: state.account,
      preferences: state.preferences,
      energy: state.energy,
      mood: state.mood,
      tasks: state.tasks,
      habits,
    };
  }),
);

// 2. list_tasks
server.registerTool(
  'list_tasks',
  {
    title: '查询任务列表',
    description:
      '按日期查询任务。date 查某一天；from/to 查区间（含端点）；都不传则返回全部任务。' +
      '需要真实任务 id（用于 update/complete/delete/add_subtask）时先调用它。',
    inputSchema: {
      date: dateKey.optional().describe('只看这一天（YYYY-MM-DD）'),
      from: dateKey.optional().describe('区间起始日期（含）'),
      to: dateKey.optional().describe('区间结束日期（含）'),
    },
  },
  handler(async ({ date, from, to }) => {
    const tasks = await request('/api/tasks');
    const list = Array.isArray(tasks) ? tasks : [];
    const filtered = list.filter((task) => {
      if (date) return task.date === date;
      if (from && task.date < from) return false;
      if (to && task.date > to) return false;
      return true;
    });
    return filtered;
  }),
);

// 3. create_task
server.registerTool(
  'create_task',
  {
    title: '创建任务',
    description:
      '新建一条任务。用户说「加个会」「明天上午写周报」时用。' +
      '只创建一条；需要重复规则请走 plan_day。不传 date 默认今天，不传 priority 默认 medium。',
    inputSchema: {
      title: z.string().trim().min(1).max(80).describe('任务名称，最多 80 字'),
      time: timeKey.describe('开始时间 HH:mm，例如 15:00'),
      date: dateKey.optional().describe('任务日期，默认今天'),
      desc: z.string().max(300).optional().describe('备注描述，最多 300 字'),
      priority: priorityEnum.optional(),
      estimatedMinutes: z.number().int().min(5).max(720).optional().describe('预计耗时（分钟，5–720）'),
      fixed: z.boolean().optional().describe('是否固定时间（课程/会议），一键重排时不移动'),
      goalId: z.string().max(64).optional().describe('归属目标 id（可选）'),
    },
  },
  handler(async (args) => {
    const body = {
      title: args.title,
      time: args.time,
      date: args.date ?? localDateKey(),
      desc: args.desc ?? '',
      priority: args.priority ?? 'medium',
    };
    if (args.estimatedMinutes !== undefined) body.estimatedMinutes = args.estimatedMinutes;
    if (args.fixed !== undefined) body.fixed = args.fixed;
    if (args.goalId !== undefined) body.goalId = args.goalId;
    // repeatRule 缺省由服务端补 'none'；POST 返回数组（重复任务会展开成多条）
    return request('/api/tasks', { method: 'POST', body });
  }),
);

// 4. update_task
server.registerTool(
  'update_task',
  {
    title: '修改任务',
    description:
      '修改已有任务的字段（时间/标题/日期/描述/优先级/耗时/地点/提醒）。' +
      '需要真实任务 id；至少提供一个要改的字段。用户说「推迟到 4 点」「标成高优先级」时用。',
    inputSchema: {
      id: z.string().min(1).max(64).describe('任务 id（来自 list_tasks）'),
      time: timeKey.optional(),
      title: z.string().trim().min(1).max(80).optional(),
      date: dateKey.optional(),
      desc: z.string().max(300).optional(),
      priority: priorityEnum.optional(),
      estimatedMinutes: z.number().int().min(5).max(720).optional(),
      location: z.string().max(60).optional(),
      reminderAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/, '提醒时间格式应为 YYYY-MM-DDTHH:mm')
        .optional()
        .describe('提醒时间，本地时间格式 YYYY-MM-DDTHH:mm'),
    },
  },
  handler(async ({ id, ...fields }) => {
    const body = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    if (Object.keys(body).length === 0) {
      throw new DayMindError('INVALID_ARGUMENTS', '至少提供一个要修改的字段（time/title/date/desc/priority/estimatedMinutes/location/reminderAt）。');
    }
    return request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  }),
);

// 5. complete_task
server.registerTool(
  'complete_task',
  {
    title: '设置任务完成状态',
    description:
      '把任务标记为完成或取消完成。用户说「写完了」「这个先别标完成」时用。' +
      'completed 默认 true；传 false 表示撤销完成。',
    inputSchema: {
      id: z.string().min(1).max(64).describe('任务 id'),
      completed: z.boolean().optional().describe('默认 true；false 表示取消完成'),
    },
  },
  handler(async ({ id, completed }) => {
    return request(`/api/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { completed: completed ?? true },
    });
  }),
);

// 6. delete_task
server.registerTool(
  'delete_task',
  {
    title: '删除任务',
    description:
      '删除一条任务。仅在用户明确要求删除时调用（例如「删掉明天的聚餐」「取消这个任务」）；' +
      '不确定意图时先询问，不要自行删除。',
    inputSchema: {
      id: z.string().min(1).max(64).describe('任务 id'),
    },
  },
  handler(async ({ id }) => request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' })),
);

// 7. add_subtask
server.registerTool(
  'add_subtask',
  {
    title: '添加子任务',
    description: '给已有任务拆一条子任务。用户说「把写报告拆成三步」时用；需要父任务 id。',
    inputSchema: {
      taskId: z.string().min(1).max(64).describe('父任务 id'),
      title: z.string().trim().min(1).max(80).describe('子任务标题'),
    },
  },
  handler(async ({ taskId, title }) =>
    request(`/api/tasks/${encodeURIComponent(taskId)}/subtasks`, { method: 'POST', body: { title } }),
  ),
);

// 8. list_habits
server.registerTool(
  'list_habits',
  {
    title: '列出习惯',
    description:
      '返回全部习惯及其最近 90 天打卡日期。用户问「我有哪些习惯」「今天习惯打卡情况」时用；' +
      '打卡前先调用它拿 habitId。',
    inputSchema: {},
  },
  handler(async () => {
    const habits = await request('/api/habits');
    return Array.isArray(habits) ? habits : [];
  }),
);

// 9. toggle_habit
server.registerTool(
  'toggle_habit',
  {
    title: '习惯打卡',
    description:
      '给某个习惯在某天打卡。checked=true 幂等设为已打卡、false 取消；省略则切换当前状态。' +
      '用户说「帮我打卡阅读」「今天喝水打了」时用，需先 list_habits 拿 habitId。',
    inputSchema: {
      habitId: z.string().min(1).max(64).describe('习惯 id（来自 list_habits）'),
      date: dateKey.describe('打卡日期 YYYY-MM-DD'),
      checked: z.boolean().optional().describe('目标状态；省略表示切换'),
    },
  },
  handler(async ({ habitId, date, checked }) => {
    const body = { date };
    if (checked !== undefined) body.checked = checked;
    return request(`/api/habits/${encodeURIComponent(habitId)}/toggle`, { method: 'POST', body });
  }),
);

// 10. get_insights
server.registerTool(
  'get_insights',
  {
    title: '获取洞察数据',
    description:
      '聚合最近 N 天（默认 7）的任务、心情/能量历史与专注记录，供生成周报/复盘。' +
      '用户问「这周我状态怎么样」「做个周报」时用。',
    inputSchema: {
      days: z.number().int().min(1).max(90).optional().describe('统计天数，默认 7'),
    },
  },
  handler(async ({ days }) => {
    const window = days ?? 7;
    const [state, moodHistory, focusSessions] = await Promise.all([
      request('/api/state'),
      request('/api/mood', { query: { days: window } }),
      request('/api/focus', { query: { days: window } }),
    ]);
    const focus = Array.isArray(focusSessions) ? focusSessions : [];
    const totalFocusMinutes = Math.round(focus.reduce((sum, item) => sum + (item.durationMs || 0), 0) / 60_000);
    const completedSessions = focus.filter((item) => item.completed).length;
    return {
      days: window,
      generatedAt: new Date().toISOString(),
      tasks: state.tasks,
      preferences: state.preferences,
      energy: state.energy,
      mood: state.mood,
      moodHistory,
      focusSessions: focus,
      focusSummary: {
        sessions: focus.length,
        completedSessions,
        totalFocusMinutes,
      },
    };
  }),
);

// 11. plan_day
server.registerTool(
  'plan_day',
  {
    title: '让 DayMind 规划一天',
    description:
      '把用户的原话交给 DayMind 内置 AI，生成/调整当天或目标日期的计划（可落库）。' +
      '用户说「帮我安排今天」「重新规划明天」时用；这是最慢的调用，超时 120s。',
    inputSchema: {
      message: z.string().min(1).max(4000).describe('用户原话，例如「下午有点累，帮我重排」'),
      localDate: dateKey.describe('客户端本地日期，用于给计划打上正确日期'),
      localTime: timeKey.describe('客户端当前本地时间，避免把任务排到过去'),
      targetDate: dateKey.optional().describe('要规划的目标日期，默认等于 localDate'),
      mode: z.enum(['plan', 'review', 'weekly-review']).optional().describe('plan（默认）/ review / weekly-review'),
    },
  },
  handler(async ({ message, localDate, localTime, targetDate, mode }) => {
    const body = {
      messages: [{ role: 'user', content: message }],
      localDate,
      localTime,
    };
    if (targetDate) body.targetDate = targetDate;
    if (mode) body.mode = mode;
    return request('/api/chat', { method: 'POST', body, timeoutMs: PLAN_TIMEOUT_MS });
  }),
);

// 12. reschedule_day
server.registerTool(
  'reschedule_day',
  {
    title: '一键重排一天',
    description:
      '按能量水平重排某天的弹性任务（固定时间任务不动）。用户说「今天累，帮我重排」时用。' +
      '依赖 /api/tasks/reschedule，若当前版本尚未提供会返回可读的「接口未就绪」。',
    inputSchema: {
      date: dateKey.describe('要重排的日期'),
      energy: z.number().int().min(0).max(100).optional().describe('当天能量 0–100；不传则用偏好里的值'),
    },
  },
  handler(async ({ date, energy }) =>
    withNotReady('一键重排（/api/tasks/reschedule）', async () => {
      const body = { date };
      if (energy !== undefined) body.energy = energy;
      return request('/api/tasks/reschedule', { method: 'POST', body });
    }),
  ),
);

// 13. get_conflicts
server.registerTool(
  'get_conflicts',
  {
    title: '查询日程冲突',
    description:
      '检查某天任务之间是否存在时间冲突。用户问「明天有没有撞时间」时用。' +
      '依赖 /api/tasks/conflicts，若当前版本尚未提供会返回可读的「接口未就绪」。',
    inputSchema: {
      date: dateKey.describe('要检查的日期'),
    },
  },
  handler(async ({ date }) =>
    withNotReady('冲突检测（/api/tasks/conflicts）', async () => {
      try {
        return await request('/api/tasks/conflicts', { query: { date } });
      } catch (error) {
        // 路由存在但只接受 POST 时会返回 405，做一次兼容重试
        if (error instanceof DayMindError && error.status === 405) {
          return request('/api/tasks/conflicts', { method: 'POST', body: { date } });
        }
        throw error;
      }
    }),
  ),
);

// 14. export_ics
server.registerTool(
  'export_ics',
  {
    title: '导出日历 ICS',
    description:
      '获取 /api/calendar/export 的 iCalendar 文本（可直接存成 .ics），或返回下载提示 URL。' +
      '用户说「把日程导出到日历」「给我 ics 文件」时用。',
    inputSchema: {},
  },
  handler(async () => {
    const result = await send('/api/calendar/export');
    if (result.envelope) {
      const data = result.payload.data;
      if (typeof data === 'string') return data;
      if (data && typeof data.ics === 'string') return data.ics;
      if (data && typeof data.url === 'string') {
        const { baseUrl } = readConfig();
        const href = new URL(data.url, `${baseUrl}/`).toString();
        return `日历导出已就绪，请在浏览器打开下载：${href}`;
      }
      return data ?? '导出接口未返回内容。';
    }
    if (result.raw && result.raw.trim().length > 0) return result.raw;
    throw new DayMindError('EXPORT_EMPTY', '导出接口返回了空内容，请稍后重试。');
  }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
