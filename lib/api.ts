import {
  AiProviderData,
  AppSnapshot,
  ChatReply,
  FocusSessionRecord,
  GoalData,
  HabitData,
  HabitColor,
  JournalEntryData,
  Mood,
  MoodLogRecord,
  Preferences,
  RescheduleResult,
  SearchResult,
  TaskConflict,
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

/** 是否运行在灵动岛页面上（桌面悬浮窗，或浏览器里直接打开 /island 调试） */
function isIslandWindow(): boolean {
  return typeof window !== 'undefined' && window.location.pathname.startsWith('/island');
}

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
    // 会话过期：整页跳登录，避免每个页面各自处理一遍。
    // 灵动岛页面例外：桌面悬浮窗只有一条的高度，登录页进去就出不来，未登录由岛自己提示
    if (response.status === 401 && redirectOnUnauthorized && !isIslandWindow()) {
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
  /** always = 先返回 pending 预览，确认后才落库；auto/不传 = 与改造前一致直接执行 */
  confirm?: 'auto' | 'always',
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
        confirm,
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

export interface WeatherCoords {
  latitude: number;
  longitude: number;
}

/** 读取天气；有坐标时优先按坐标查询，失败由调用方决定是否隐藏，不弹错误 */
export function requestWeather(city?: string, coords?: WeatherCoords): Promise<WeatherSummary> {
  const params = new URLSearchParams();
  if (city?.trim()) params.set('city', city.trim());
  if (coords) {
    params.set('lat', String(coords.latitude));
    params.set('lon', String(coords.longitude));
  }
  const query = params.toString();
  return requestJson<WeatherSummary>(
    `/api/weather${query ? `?${query}` : ''}`,
    { method: 'GET' },
    10_000,
  );
}

export function requestState(): Promise<AppSnapshot> {
  return requestJson<AppSnapshot>('/api/state', { method: 'GET' });
}

export function dismissNotification(id: string): Promise<{ id: string; read: true }> {
  return requestJson<{ id: string; read: true }>(`/api/notifications/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ read: true }),
  });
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
export type ApiKeyScope = 'read' | 'write' | 'admin';

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  scope: ApiKeyScope;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export function fetchApiKeys(): Promise<{ keys: ApiKeyRecord[] }> {
  return requestJson<{ keys: ApiKeyRecord[] }>('/api/keys', { method: 'GET' });
}

/** 创建 Key：返回的 token 明文只出现这一次，前端必须提示用户立即保存 */
export function createApiKey(
  name: string,
  scope: ApiKeyScope = 'write',
): Promise<{ token: string; key: ApiKeyRecord }> {
  return requestJson<{ token: string; key: ApiKeyRecord }>('/api/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, scope }),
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

// ───────────────────────── V3 ─────────────────────────

export interface AiProviderInput {
  name: string;
  kind: 'local' | 'cloud';
  baseUrl: string;
  /** 只写不读；传空字符串表示清除，不传表示保持不变 */
  apiKey?: string;
  model: string;
  isDefault?: boolean;
}

export interface AiProviderTestResult {
  ok: boolean;
  latencyMs?: number;
  /** 上游真实返回的模型名，便于确认填对了 */
  model?: string;
  error?: string;
}

export function fetchAiProviders(): Promise<{ providers: AiProviderData[] }> {
  return requestJson<{ providers: AiProviderData[] }>('/api/ai/providers', { method: 'GET' });
}

export function createAiProvider(input: AiProviderInput): Promise<{ provider: AiProviderData }> {
  return requestJson<{ provider: AiProviderData }>('/api/ai/providers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateAiProvider(
  id: string,
  patch: Partial<AiProviderInput>,
): Promise<{ provider: AiProviderData }> {
  return requestJson<{ provider: AiProviderData }>(`/api/ai/providers/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteAiProvider(id: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(`/api/ai/providers/${id}`, { method: 'DELETE' });
}

export function testAiProvider(id: string): Promise<AiProviderTestResult> {
  // 上游探测 10s 超时，这里留出建连与序列化余量
  return requestJson<AiProviderTestResult>(
    `/api/ai/providers/${id}/test`,
    { method: 'POST' },
    20_000,
  );
}

export function rescheduleDay(date: string, energy?: number): Promise<RescheduleResult> {
  return requestJson<RescheduleResult>('/api/tasks/reschedule', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, energy }),
  });
}

export function fetchConflicts(date: string): Promise<{ conflicts: TaskConflict[] }> {
  return requestJson<{ conflicts: TaskConflict[] }>(
    `/api/tasks/conflicts?date=${encodeURIComponent(date)}`,
    { method: 'GET' },
  );
}

/**
 * 确认后执行暂存的改动：复用 POST /api/chat，带 previewId 走同一套落库路径。
 * 非流式即可；预览已过期会返回 PREVIEW_EXPIRED，不存在返回 PREVIEW_NOT_FOUND。
 */
export function applyChatPreview(previewId: string): Promise<ChatReply> {
  return requestJson<ChatReply>('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: '确认执行' }],
      previewId,
    }),
  });
}

export function fetchJournal(date: string): Promise<{ entry: JournalEntryData }> {
  return requestJson<{ entry: JournalEntryData }>(
    `/api/journal?date=${encodeURIComponent(date)}`,
    { method: 'GET' },
  );
}

export function saveJournal(input: {
  date: string;
  content: string;
  mood?: Mood | null;
  energy?: number | null;
}): Promise<{ entry: JournalEntryData }> {
  return requestJson<{ entry: JournalEntryData }>('/api/journal', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** 全局搜索：任务、习惯、日记、目标各若干条（命令面板用） */
export function searchAll(query: string): Promise<SearchResult> {
  return requestJson<SearchResult>(`/api/search?q=${encodeURIComponent(query)}`, {
    method: 'GET',
  });
}

export function fetchGoals(): Promise<{ goals: GoalData[] }> {
  return requestJson<{ goals: GoalData[] }>('/api/goals', { method: 'GET' });
}

export function createGoal(input: {
  title: string;
  desc?: string;
  color?: string;
  targetDate?: string;
}): Promise<{ goal: GoalData }> {
  return requestJson<{ goal: GoalData }>('/api/goals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateGoal(
  id: string,
  patch: Partial<Pick<GoalData, 'title' | 'desc' | 'color' | 'targetDate' | 'status'>>,
): Promise<{ goal: GoalData }> {
  return requestJson<{ goal: GoalData }>(`/api/goals/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export function deleteGoal(id: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(`/api/goals/${id}`, { method: 'DELETE' });
}

export function fetchInboxLink(): Promise<{ token: string; url: string }> {
  return requestJson<{ token: string; url: string }>('/api/inbox/token', { method: 'GET' });
}

export function resetInboxToken(): Promise<{ token: string; url: string }> {
  return requestJson<{ token: string; url: string }>('/api/inbox/token', { method: 'POST' });
}

/** 无会话也能调用的捕获接口，token 在路径里；401 不触发全局跳登录 */
export function captureToInbox(
  token: string,
  input: { title: string; date?: string; time?: string },
): Promise<{ task: TaskData }> {
  return requestJson<{ task: TaskData }>(
    `/api/inbox/${encodeURIComponent(token)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    15_000,
    false,
  );
}

export function applyTemplate(
  id: string,
  startDate?: string,
): Promise<{ createdTasks: number; createdHabits: number; skipped: number }> {
  return requestJson<{ createdTasks: number; createdHabits: number; skipped: number }>(
    '/api/templates/apply',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, startDate }),
    },
  );
}

export function importCalendarIcs(
  ics: string,
  goalId?: string,
): Promise<{ imported: number; skipped: number }> {
  return requestJson<{ imported: number; skipped: number }>(
    '/api/calendar/import',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ics, goalId }),
    },
    30_000,
  );
}
// ───────────────────────── 通知中心 ─────────────────────────

export interface NotificationCenterItem {
  id: string;
  title: string;
  body: string;
  level: 'info' | 'success' | 'warning';
  createdAt: string;
  expiresAt: string | null;
  read: boolean;
}

export function fetchNotificationCenter(): Promise<{ notifications: NotificationCenterItem[] }> {
  return requestJson<{ notifications: NotificationCenterItem[] }>('/api/notifications', {
    method: 'GET',
  });
}

export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return requestJson<{ updated: number }>('/api/notifications', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ readAll: true }),
  });
}

// ───────────────────────── 登录会话与安全事件 ─────────────────────────

export interface SessionInfo {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export interface LoginEventInfo {
  id: string;
  email: string;
  success: boolean;
  reason: string | null;
  ip: string;
  createdAt: string;
}

export function fetchSessions(): Promise<{ sessions: SessionInfo[]; events: LoginEventInfo[] }> {
  return requestJson<{ sessions: SessionInfo[]; events: LoginEventInfo[] }>(
    '/api/auth/sessions',
    { method: 'GET' },
  );
}

export function revokeSession(id: string): Promise<{ revoked: boolean }> {
  return requestJson<{ revoked: boolean }>(`/api/auth/sessions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ───────────────────────── 备份导入 ─────────────────────────

export interface BackupImportResult {
  mode: 'merge' | 'replace';
  imported: {
    tasks: number;
    habits: number;
    habitChecks: number;
    focusSessions: number;
    moodLogs: number;
    chatMessages: number;
    goals: number;
    journalEntries: number;
  };
  skipped: {
    tasks: number;
    habits: number;
    focusSessions: number;
    moodLogs: number;
    chatMessages: number;
    goals: number;
    journalEntries: number;
  };
}

export async function importBackupFile(
  file: File,
  mode: 'merge' | 'replace',
  confirmReplace?: boolean,
): Promise<BackupImportResult> {
  const text = await file.text();
  let backup: unknown;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error('备份文件不是合法 JSON');
  }
  return requestJson<BackupImportResult>(
    '/api/import',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup, mode, confirmReplace }),
    },
    60_000,
  );
}
