import { ZodError } from 'zod';
import type { NextResponse } from 'next/server';
import { fail, logApi } from './http';

/**
 * 错误码注册表（唯一出处）。
 *
 * 新增错误码的顺序：先更新 docs/CONTRACTS.md 第 2 节，再在这里登记，
 * 最后才能在路由里使用。路由层不再允许出现裸字符串错误码。
 */
export const ERROR_CODES = {
  // SYSTEM（通用）
  INVALID_REQUEST: { status: 400, message: '请求参数不合法' },
  INVALID_BODY: { status: 400, message: '无法读取请求内容' },
  INVALID_JSON: { status: 400, message: '请求体必须是合法 JSON' },
  BODY_TOO_LARGE: { status: 413, message: '请求内容过大' },
  RATE_LIMITED: { status: 429, message: '请求过于频繁，请稍后再试' },
  DATABASE_ERROR: { status: 500, message: '数据库操作失败，请稍后重试' },
  DB_UNAVAILABLE: { status: 503, message: '数据库连接异常' },
  STATE_LOAD_FAILED: { status: 500, message: '无法读取本地数据，请稍后重试' },
  SERVER_MISCONFIGURED: { status: 500, message: 'AI 服务尚未配置，请检查服务端环境变量' },
  UPSTREAM_ERROR: { status: 502, message: 'AI 服务暂时不可用，请稍后重试' },
  AUTH_FAILED: { status: 500, message: '账号操作失败，请稍后重试' },

  // SECURITY
  UNAUTHORIZED: { status: 401, message: '请先登录后再操作' },
  CROSS_SITE_BLOCKED: { status: 403, message: '不允许跨站写入' },
  ORIGIN_INVALID: { status: 403, message: '请求来源无法识别' },
  ORIGIN_MISMATCH: { status: 403, message: '请求来源与站点不一致' },

  // AUTH
  EMAIL_TAKEN: { status: 409, message: '这个邮箱已经注册过了' },
  USERNAME_TAKEN: { status: 409, message: '这个账号已经被占用了' },
  ACCOUNT_NOT_FOUND: { status: 404, message: '该邮箱还没有注册，请先创建账号' },
  INVALID_CREDENTIALS: { status: 401, message: '账号或密码不正确' },
  ACCOUNT_DISABLED: { status: 403, message: '该账号不可登录' },
  INVALID_PASSWORD: { status: 400, message: '当前密码不正确' },
  CODE_INVALID: { status: 400, message: '验证码不正确或已过期，请重新获取' },
  CODE_TOO_MANY_ATTEMPTS: { status: 429, message: '尝试次数过多，请重新获取验证码' },
  ALREADY_VERIFIED: { status: 409, message: '邮箱已经验证过了' },
  MAIL_NOT_CONFIGURED: {
    status: 503,
    message: '邮件服务尚未配置，请联系管理员填写 SMTP 配置',
  },
  MAIL_SEND_FAILED: { status: 503, message: '邮件发送失败，请稍后重试' },

  // TASK
  INVALID_TASK: { status: 400, message: '任务参数不合法' },
  TASK_NOT_FOUND: { status: 404, message: '任务不存在或已被删除' },
  TASK_LIST_FAILED: { status: 500, message: '读取任务失败，请稍后重试' },
  TASK_CREATE_FAILED: { status: 500, message: '创建任务失败，请稍后重试' },
  TASK_UPDATE_FAILED: { status: 500, message: '更新任务失败，请稍后重试' },
  TASK_DELETE_FAILED: { status: 500, message: '删除任务失败，请稍后重试' },

  // NOTIFICATION（灵动岛）
  INVALID_NOTIFICATION: { status: 400, message: '通知参数不合法' },
  NOTIFICATION_NOT_FOUND: { status: 404, message: '通知不存在或已失效' },
  NOTIFICATION_CREATE_FAILED: { status: 500, message: '创建通知失败，请稍后重试' },
  NOTIFICATION_UPDATE_FAILED: { status: 500, message: '更新通知失败，请稍后重试' },

  // UNDO（AI 删除撤销）
  UNDO_NOT_FOUND: { status: 404, message: '撤销记录不存在或已被使用' },
  UNDO_EXPIRED: { status: 410, message: '撤销窗口已过期，任务无法恢复' },
  UNDO_FAILED: { status: 500, message: '恢复任务失败，请稍后重试' },

  // SUBTASK
  INVALID_SUBTASK: { status: 400, message: '子任务参数不合法' },
  SUBTASK_NOT_FOUND: { status: 404, message: '子任务不存在或已被删除' },
  SUBTASK_CREATE_FAILED: { status: 500, message: '创建子任务失败，请稍后重试' },
  SUBTASK_UPDATE_FAILED: { status: 500, message: '更新子任务失败，请稍后重试' },
  SUBTASK_DELETE_FAILED: { status: 500, message: '删除子任务失败，请稍后重试' },

  // HABIT
  INVALID_HABIT: { status: 400, message: '习惯参数不合法' },
  INVALID_HABIT_CHECK: { status: 400, message: '打卡参数不合法' },
  HABIT_NOT_FOUND: { status: 404, message: '习惯不存在或已被删除' },
  HABIT_LIST_FAILED: { status: 500, message: '读取习惯失败，请稍后重试' },
  HABIT_CREATE_FAILED: { status: 500, message: '创建习惯失败，请稍后重试' },
  HABIT_UPDATE_FAILED: { status: 500, message: '更新习惯失败，请稍后重试' },
  HABIT_DELETE_FAILED: { status: 500, message: '删除习惯失败，请稍后重试' },
  HABIT_TOGGLE_FAILED: { status: 500, message: '打卡失败，请稍后重试' },

  // PREFERENCE / EXPORT
  INVALID_PREFERENCES: { status: 400, message: '偏好参数不合法' },
  PREFERENCES_UPDATE_FAILED: { status: 500, message: '保存偏好失败，请稍后重试' },
  EXPORT_FAILED: { status: 500, message: '导出数据失败，请稍后重试' },

  // IMPORT（备份导入）
  IMPORT_INVALID: { status: 400, message: '备份文件格式不合法' },
  IMPORT_TOO_LARGE: { status: 413, message: '备份文件超过 10 MB' },
  IMPORT_FAILED: { status: 500, message: '导入数据失败，请稍后重试' },

  // SESSION（登录设备管理）
  SESSION_NOT_FOUND: { status: 404, message: '会话不存在或已被撤销' },
  SESSION_CURRENT_CANNOT_REVOKE: {
    status: 400,
    message: '不能撤销当前正在使用的会话，请使用退出登录',
  },
  SESSION_LIST_FAILED: { status: 500, message: '读取登录设备失败，请稍后重试' },
  SESSION_REVOKE_FAILED: { status: 500, message: '撤销设备失败，请稍后重试' },

  // AI OPS（操作指令）
  INVALID_OP: { status: 400, message: '操作指令参数不合法' },
  OP_TARGET_NOT_FOUND: { status: 404, message: '要操作的任务不存在或不属于当前账号' },

  // API KEY（外部智能体接入）
  INVALID_API_KEY_NAME: { status: 400, message: 'API Key 名称不合法' },
  API_KEY_LIMIT: { status: 409, message: 'API Key 数量已达上限（5 个），请先吊销不用的' },
  API_KEY_NOT_FOUND: { status: 404, message: 'API Key 不存在或已被吊销' },
  API_KEY_LIST_FAILED: { status: 500, message: '读取 API Key 失败，请稍后重试' },
  API_KEY_CREATE_FAILED: { status: 500, message: '创建 API Key 失败，请稍后重试' },
  API_KEY_REVOKE_FAILED: { status: 500, message: '吊销 API Key 失败，请稍后重试' },
  KEY_SCOPE_FORBIDDEN: { status: 403, message: '这把 API Key 没有执行该操作的权限' },

  // AI PROVIDER（模型服务配置）
  AI_PROVIDER_NOT_FOUND: { status: 404, message: '模型配置不存在或已被删除' },
  AI_PROVIDER_LIMIT: { status: 409, message: '模型配置最多 5 个，请先删掉不用的' },
  AI_PROVIDER_INVALID_URL: { status: 400, message: '模型地址不合法' },
  AI_PROVIDER_TEST_FAILED: { status: 502, message: '连接模型服务失败，请检查地址与 Key' },
  SECRETS_KEY_MISSING: {
    status: 500,
    message: '未配置 SECRETS_KEY，无法加密保存云端 Key',
  },

  // PREVIEW（执行前预览）
  PREVIEW_NOT_FOUND: { status: 404, message: '预览不存在或已失效，请重新生成' },
  PREVIEW_EXPIRED: { status: 410, message: '预览已过期（超过 10 分钟），请重新生成' },

  // TASK ENGINE（重排 / 冲突）
  RESCHEDULE_FAILED: { status: 500, message: '重新安排失败，已回滚到原来的时间' },

  // CALENDAR（ICS）
  ICS_PARSE_FAILED: { status: 400, message: '日历文件解析失败' },

  // JOURNAL（日记）
  JOURNAL_SAVE_FAILED: { status: 500, message: '日记保存失败，请稍后重试' },

  // GOAL（目标 / 项目）
  GOAL_NOT_FOUND: { status: 404, message: '目标不存在或已被删除' },

  // INBOX（分享捕获）
  INBOX_TOKEN_INVALID: { status: 404, message: '捕获链接无效或已重置' },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

/**
 * 业务错误：status / 默认 message 都从注册表取。
 * 需要覆盖文案时传第三个参数（例如动态拼接校验失败字段）。
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  status: number;
  details?: unknown;

  constructor(code: ErrorCode, details?: unknown, message?: string) {
    super(message ?? ERROR_CODES[code].message);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_CODES[code].status;
    this.details = details;
  }
}

function prismaCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : null;
}

function uniqueTarget(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const meta = (error as { meta?: { target?: unknown } }).meta;
  const target = meta?.target;
  if (Array.isArray(target)) return target.join(',');
  return typeof target === 'string' ? target : '';
}

/**
 * 把任意异常收敛成统一错误响应。
 *
 * - AppError：直接使用自身 code/status/message；
 * - ZodError：INVALID_REQUEST 400，message 取第一条 issue；
 * - Prisma P2025：必须由调用方显式给 404 类 code（fallback），否则按 500 处理；
 * - Prisma P2002：仅 User.email 唯一冲突映射为 EMAIL_TAKEN，其它需显式 fallback；
 * - 未知错误：scope 为 auth 时 AUTH_FAILED，否则 DATABASE_ERROR；fallback 可指定域内 5xx 码。
 */
export function toErrorResponse(
  error: unknown,
  scope: string,
  fallback?: ErrorCode,
): NextResponse {
  if (error instanceof AppError) {
    if (error.status >= 500) {
      logApi(scope, 'error', 'request_failed', {
        code: error.code,
        reason: error.message,
      });
    }
    return fail(error.status, error.code, error.message);
  }

  if (error instanceof ZodError) {
    const issue = error.issues[0];
    const detail =
      `请求参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim();
    return fail(400, 'INVALID_REQUEST', detail);
  }

  const code = prismaCode(error);

  if (code === 'P2025') {
    // 由调用方给具体资源码（TASK_NOT_FOUND 等）；缺失说明是遗漏，按服务端错误兜底
    const notFound = fallback && ERROR_CODES[fallback].status === 404 ? fallback : null;
    if (notFound) return fail(404, notFound, ERROR_CODES[notFound].message);
    logApi(scope, 'error', 'unhandled_prisma_error', {
      code: 'P2025',
      reason: error instanceof Error ? error.message : 'record not found',
    });
    return fail(500, 'DATABASE_ERROR', ERROR_CODES.DATABASE_ERROR.message);
  }

  if (code === 'P2002') {
    if (uniqueTarget(error).toLowerCase().includes('email')) {
      return fail(409, 'EMAIL_TAKEN', ERROR_CODES.EMAIL_TAKEN.message);
    }
    const conflict = fallback && ERROR_CODES[fallback].status === 409 ? fallback : null;
    if (conflict) return fail(409, conflict, ERROR_CODES[conflict].message);
    logApi(scope, 'error', 'unhandled_prisma_error', {
      code: 'P2002',
      reason: error instanceof Error ? error.message : 'unique constraint failed',
    });
    return fail(500, 'DATABASE_ERROR', ERROR_CODES.DATABASE_ERROR.message);
  }

  // 未知错误一律 5xx：fallback 只在它是域内 5xx 码时采用，避免把未知异常误报成 4xx
  const defaultCode = scope.startsWith('auth') ? 'AUTH_FAILED' : 'DATABASE_ERROR';
  const fallbackCode =
    fallback && ERROR_CODES[fallback].status >= 500 ? fallback : defaultCode;
  logApi(scope, 'error', 'request_failed', {
    code: fallbackCode,
    reason: error instanceof Error ? error.message : 'unknown',
  });
  return fail(
    ERROR_CODES[fallbackCode].status,
    fallbackCode,
    ERROR_CODES[fallbackCode].message,
  );
}
