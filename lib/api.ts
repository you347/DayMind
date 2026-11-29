import {
  AppSnapshot,
  ChatReply,
  FocusSessionRecord,
  HabitData,
  HabitColor,
  Mood,
  MoodLogRecord,
  Preferences,
  TaskData,
  TaskDraft,
  WeatherSummary,
} from '../app/types';
import { extractReplyFromJson } from './replyStream';
import { toTimeKey } from './date';

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

/** 服务端统一错误 envelope 的前端映射；message 保持可直接展示 */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const CLIENT_TIMEOUT_MS = 130_000;
const CRUD_TIMEOUT_MS = 15_000;

async function requestJson<T>(
  input: string,
  init: RequestInit = {},
  timeoutMs = CRUD_TIMEOUT_MS,
  /** 登录相关接口自身会返回 401，不能触发全局跳转 */
  redirectOnUnauthorized = true,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error('请求超时，请稍后重试');
    }
    throw new Error('网络连接失败，请检查网络后重试');
  }

  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;

  if (!response.ok || !payload || payload.ok !== true) {
    // 会话过期：整页跳登录，避免每个页面各自处理一遍
    if (response.status === 401 && redirectOnUnauthorized && typeof window !== 'undefined') {
      window.location.assign('/login');
    }
    const message =
      payload && payload.ok === false
        ? payload.error.message
        : `服务暂时不可用（HTTP ${response.status}）`;
    const code = payload && payload.ok === false ? payload.error.code : 'HTTP_ERROR';
    throw new ApiError(code, response.status, message);
  }

  return payload.data;
}

/** 当前登录账号（不含密码等凭据） */
export interface AccountInfo {
  id: string;
  username: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

/** 密码登录：identifier 可以是账号名，也可以是邮箱 */
export function loginAccount(input: {
  identifier: string;
  password: string;
}): Promise<{ user: AccountInfo }> {
  return requestJson<{ user: AccountInfo }>(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

/** 验证码登录第一步：给已注册邮箱发登录码 */
export function requestLoginCode(email: string): Promise<{ sent: boolean; email: string }> {
  return requestJson<{ sent: boolean; email: string }>(
    '/api/auth/login/code/send',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

/** 验证码登录第二步：邮箱 + 验证码换会话 */
export function loginWithCode(input: {
  email: string;
  code: string;
}): Promise<{ user: AccountInfo }> {
  return requestJson<{ user: AccountInfo }>(
    '/api/auth/login/code',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

/** 注册第一步：给邮箱发注册验证码（顺带检查账号是否被占用） */
export function requestRegisterCode(input: {
  email: string;
  username?: string;
}): Promise<{ sent: boolean; email: string }> {
  return requestJson<{ sent: boolean; email: string }>(
    '/api/auth/register/code',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

/** 注册第二步：账号 + 密码 + 邮箱 + 验证码 */
export function registerAccount(input: {
  username: string;
  email: string;
  password: string;
  code: string;
  displayName?: string;
}): Promise<{ user: AccountInfo }> {
  return requestJson<{ user: AccountInfo }>(
    '/api/auth/register',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

export function logoutAccount(): Promise<{ loggedOut: boolean }> {
  // 退出时不需要 401 跳转：会话可能已经过期，调用方自己会整页跳登录
  return requestJson<{ loggedOut: boolean }>('/api/auth/logout', { method: 'POST' }, CRUD_TIMEOUT_MS, false);
}

export function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ changed: boolean }> {
  return requestJson<{ changed: boolean }>('/api/auth/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** 给当前账号发送邮箱验证码 */
export function sendEmailVerification(): Promise<{ sent: boolean; email: string }> {
  return requestJson<{ sent: boolean; email: string }>(
    '/api/auth/verify/send',
    { method: 'POST' },
    CRUD_TIMEOUT_MS,
    false,
  );
}

export function confirmEmailVerification(code: string): Promise<{ user: AccountInfo }> {
  return requestJson<{ user: AccountInfo }>(
    '/api/auth/verify/confirm',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

/** 请求重置密码验证码（无论邮箱是否存在都返回成功） */
export function requestPasswordReset(email: string): Promise<{ sent: boolean }> {
  return requestJson<{ sent: boolean }>(
    '/api/auth/password/forgot',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

export function resetPassword(input: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ reset: boolean }> {
  return requestJson<{ reset: boolean }>(
    '/api/auth/password/reset',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    CRUD_TIMEOUT_MS,
    false,
  );
}

/** 调用 /api/chat，并把统一响应格式转换为异常或数据 */
export async function requestChat(
  messages: { role: 'user' | 'assistant'; content: string }[],
  localDate: string,
  preferences: { tone: number; detailed: boolean },
  targetDate?: string,
): Promise<ChatReply> {
  return requestJson<ChatReply>(
    '/api/chat',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        localDate,
        localTime: toTimeKey(new Date()),
        targetDate,
        preferences,
      }),
    },
    CLIENT_TIMEOUT_MS,
  );
}

/**
 * 流式调用 /api/chat：SSE delta 快照里增量提取 reply 字段逐字回调，
 * 结束后返回与 requestChat 相同的完整数据（plan/meta 落库后统一下发）。
 */
export async function requestChatStream(
  messages: { role: 'user' | 'assistant'; content: string }[],
  localDate: string,
  preferences: { tone: number; detailed: boolean },
  targetDate: string | undefined,
  onDelta: (text: string) => void,
  mode: 'plan' | 'review' | 'weekly-review' = 'plan',
): Promise<ChatReply> {
  let response: Response;
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        localDate,
        localTime: toTimeKey(new Date()),
        targetDate,
        preferences,
        stream: true,
        mode,
      }),
      signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error('请求超时，请稍后重试');
    }
    throw new Error('网络连接失败，请检查网络后重试');
  }

  if (!response.ok || !response.body) {
    const payload = (await response.json().catch(() => null)) as ApiEnvelope<never> | null;
    const message =
      payload && payload.ok === false
        ? payload.error.message
        : `服务暂时不可用（HTTP ${response.status}）`;
    const code = payload && payload.ok === false ? payload.error.code : 'HTTP_ERROR';
    throw new ApiError(code, response.status, message);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let final: ChatReply | null = null;

  const handleEvent = (line: string) => {
    if (!line.startsWith('data:')) return;
    const payloadText = line.slice(5).trim();
    if (!payloadText) return;

    let event: { type?: string; text?: string; message?: string; data?: ChatReply };
    try {
      event = JSON.parse(payloadText);
    } catch {
      return;
    }

    if (event.type === 'delta' && typeof event.text === 'string') {
      onDelta(extractReplyFromJson(event.text));
    } else if (event.type === 'final' && event.data) {
      final = event.data;
    } else if (event.type === 'error') {
      throw new Error(event.message || 'AI 服务暂时不可用，请稍后重试');
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf('\n');
        if (line) handleEvent(line);
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }

  if (!final) {
    throw new Error('AI 服务暂时不可用，请稍后重试');
  }
  return final;
}

/** 读取天气；失败由调用方决定是否隐藏，不弹错误 */
export function requestWeather(city?: string): Promise<WeatherSummary> {
  const query = city?.trim() ? `?city=${encodeURIComponent(city.trim())}` : '';
  return requestJson<WeatherSummary>(`/api/weather${query}`, { method: 'GET' }, 10_000);
}

export function requestState(): Promise<AppSnapshot> {
  return requestJson<AppSnapshot>('/api/state', { method: 'GET' });
}

/** 新建任务；重复规则会展开成多条独立任务，因此返回数组 */
export function createTask(draft: TaskDraft): Promise<TaskData[]> {
  return requestJson<TaskData[]>('/api/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  });
}

export function patchTask(
  id: string,
  patch: Partial<TaskDraft> & { completed?: boolean },
): Promise<TaskData> {
  return requestJson<TaskData>(`/api/tasks/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteTask(id: string): Promise<{ id: string }> {
  return requestJson<{ id: string }>(`/api/tasks/${id}`, { method: 'DELETE' });
}

export interface RestoreDeletedResult {
  tasks: TaskData[];
  restored: number;
  skipped: number;
  expired: number;
  missing: number;
}

/** 撤销 AI 删除：token 来自 /api/chat 返回的 deletedTasks */
export function restoreDeletedTasks(tokens: string[]): Promise<RestoreDeletedResult> {
  return requestJson<RestoreDeletedResult>('/api/tasks/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tokens }),
  });
}

type PreferencePatch = Partial<Preferences> & { energy?: number; mood?: Mood };

export function patchPreferences(patch: PreferencePatch): Promise<PreferencePatch> {
  return requestJson<PreferencePatch>('/api/preferences', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

/** 专注结束后落库一条会话记录（调用方 fire-and-forget） */
export function createFocusSession(input: {
  taskId: string;
  startedAt: string;
  durationMs: number;
  completed: boolean;
}): Promise<FocusSessionRecord> {
  return requestJson<FocusSessionRecord>('/api/focus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** 读取最近 N 天的专注会话记录（供数据洞察汇总） */
export function fetchFocusSessions(days = 28): Promise<FocusSessionRecord[]> {
  return requestJson<FocusSessionRecord[]>(`/api/focus?days=${days}`, { method: 'GET' });
}

/** 读取最近 N 天的心情/能量历史（供数据洞察趋势） */
export function fetchMoodLogs(days = 28): Promise<MoodLogRecord[]> {
  return requestJson<MoodLogRecord[]>(`/api/mood?days=${days}`, { method: 'GET' });
}

/** 读取习惯列表（含最近 90 天打卡日期，首次使用会自动播种示例习惯） */
export function fetchHabits(): Promise<HabitData[]> {
  return requestJson<HabitData[]>('/api/habits', { method: 'GET' });
}

export function createHabit(input: {
  name: string;
  icon: string;
  color: HabitColor;
}): Promise<HabitData> {
  return requestJson<HabitData>('/api/habits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function deleteHabit(id: string): Promise<{ id: string }> {
  return requestJson<{ id: string }>(`/api/habits/${id}`, { method: 'DELETE' });
}

/** 切换某天的打卡；checked 传入目标状态时幂等，省略时保持旧的切换语义 */
export function toggleHabitCheck(
  id: string,
  date: string,
  checked?: boolean,
): Promise<{ checked: boolean }> {
  return requestJson<{ checked: boolean }>(`/api/habits/${id}/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(checked === undefined ? { date } : { date, checked }),
  });
}

/** 外部智能体接入凭证（列表只含前缀，不含可用 token） */
export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export function fetchApiKeys(): Promise<{ keys: ApiKeyRecord[] }> {
  return requestJson<{ keys: ApiKeyRecord[] }>('/api/keys', { method: 'GET' });
}

/** 创建 Key：返回的 token 明文只出现这一次，前端必须提示用户立即保存 */
export function createApiKey(name: string): Promise<{ token: string; key: ApiKeyRecord }> {
  return requestJson<{ token: string; key: ApiKeyRecord }>('/api/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export function revokeApiKey(id: string): Promise<{ revoked: boolean }> {
  return requestJson<{ revoked: boolean }>(`/api/keys/${id}`, { method: 'DELETE' });
}

/** 子任务的增删改都返回携带最新子任务列表的完整任务 */
export function createSubtask(taskId: string, title: string): Promise<TaskData> {
  return requestJson<TaskData>(`/api/tasks/${taskId}/subtasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
}

export function patchSubtask(
  subtaskId: string,
  patch: { title?: string; completed?: boolean },
): Promise<TaskData> {
  return requestJson<TaskData>(`/api/subtasks/${subtaskId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteSubtask(subtaskId: string): Promise<TaskData> {
  return requestJson<TaskData>(`/api/subtasks/${subtaskId}`, { method: 'DELETE' });
}
