import { timeKeySchema } from './schemas';

/**
 * 断点重排引擎（AGENT_V3_PLAN C2 / D7 / D8）。
 *
 * 纯函数：不读数据库、不读时钟、不读环境变量，`now` 由调用方传入。
 * 同样的输入永远得到同样的输出，便于单测与「为什么这样排」的解释。
 */

export interface ReschedulableTask {
  id: string;
  title: string;
  /** HH:mm */
  time: string;
  estimatedMinutes?: number;
  priority?: 'low' | 'medium' | 'high';
  completed?: boolean;
  /** 固定时间（课程/会议）：不移动 */
  fixed?: boolean;
}

export interface RescheduleInput {
  tasks: ReschedulableTask[];
  /** 当前本地时间 HH:mm */
  now: string;
  dayStart?: string; // 默认 '08:00'
  dayEnd?: string; // 默认 '23:00'
  bufferMinutes?: number; // 默认 5
  energy?: number; // 0-100，默认 75
}

export interface RescheduleOutput {
  updates: { id: string; time: string }[];
  overflow: string[];
  reasons: string[];
}

const DEFAULT_DAY_START = '08:00';
const DEFAULT_DAY_END = '23:00';
const DEFAULT_BUFFER_MINUTES = 5;
const DEFAULT_ENERGY = 75;
const DEFAULT_DURATION_MINUTES = 30;
const MIN_DURATION_MINUTES = 5;
const MAX_DURATION_MINUTES = 720;
const LOW_ENERGY_THRESHOLD = 40;
const HEAVY_TASK_MINUTES = 60;
const MAX_REASONS = 4;

interface FlexTask {
  id: string;
  /** 原定开始时间（分钟数） */
  start: number;
  /** 已钳制到 5–720 的时长 */
  duration: number;
  /** 优先级权重，越小越靠前：high=0 medium=1 low=2 */
  weight: number;
  /** 能量低时要往后放的重任务：priority=high 且时长 >= 60 */
  isHeavyHigh: boolean;
}

/** 复用 timeKeySchema，保证时间规则与 API 校验一致（HH:mm、00:00–23:59） */
function parseTimeKey(value: string): number | null {
  if (!timeKeySchema.safeParse(value).success) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

/** 规则 7：所有输出时间补零到 HH:mm */
function formatTimeKey(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

/** 规则 2：缺省 30，下限 5，上限 720 */
function clampDuration(minutes: number | undefined): number {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return DEFAULT_DURATION_MINUTES;
  return Math.min(MAX_DURATION_MINUTES, Math.max(MIN_DURATION_MINUTES, Math.round(minutes)));
}

function normalizeBuffer(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_BUFFER_MINUTES;
  return Math.max(0, Math.round(value));
}

function normalizeEnergy(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_ENERGY;
  return Math.min(100, Math.max(0, value));
}

/** 规则 3：priority 权重 high=0 medium=1 low=2；未知值按 medium 处理 */
function weightOf(priority: ReschedulableTask['priority']): number {
  switch (priority) {
    case 'high':
      return 0;
    case 'low':
      return 2;
    default:
      return 1;
  }
}

/** 规则 3：权重 → 原 time 升序 → id 兜底，保证排序完全确定 */
function compareFlex(a: FlexTask, b: FlexTask): number {
  if (a.weight !== b.weight) return a.weight - b.weight;
  if (a.start !== b.start) return a.start - b.start;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function compareByStart(a: FlexTask, b: FlexTask): number {
  if (a.start !== b.start) return a.start - b.start;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function fixedNote(count: number): string {
  return `有 ${count} 条固定任务保持不动`;
}

export function rescheduleDay(input: RescheduleInput): RescheduleOutput {
  const tasks = Array.isArray(input.tasks) ? input.tasks : [];
  if (tasks.length === 0) return { updates: [], overflow: [], reasons: [] };

  const dayStartRaw = input.dayStart ?? DEFAULT_DAY_START;
  const dayEndRaw = input.dayEnd ?? DEFAULT_DAY_END;
  const energy = normalizeEnergy(input.energy);
  const buffer = normalizeBuffer(input.bufferMinutes);
  const reasons: string[] = [];

  // 规则 1：已完成 / 固定的任务不进入 updates 与 overflow；时间不合法的任务同样出局
  let fixedCount = 0;
  let invalidCount = 0;
  const flexible: FlexTask[] = [];

  for (const task of tasks) {
    if (task.completed) continue;
    if (task.fixed) {
      fixedCount += 1;
      continue;
    }
    const start = parseTimeKey(task.time);
    if (start === null) {
      invalidCount += 1;
      continue;
    }
    const duration = clampDuration(task.estimatedMinutes);
    flexible.push({
      id: task.id,
      start,
      duration,
      weight: weightOf(task.priority),
      isHeavyHigh: task.priority === 'high' && duration >= HEAVY_TASK_MINUTES,
    });
  }

  // 规则 5：起点 = max(now, dayStart)。now 不合法时退化为 dayStart（纯函数不能读时钟兜底）
  let now = parseTimeKey(input.now);
  if (now === null) {
    now = parseTimeKey(dayStartRaw) ?? 0;
    reasons.push(`当前时间格式不合法，按 ${dayStartRaw} 开始安排`);
  }

  const dayStart = parseTimeKey(dayStartRaw);
  const dayEnd = parseTimeKey(dayEndRaw);

  if (dayStart === null || dayEnd === null || dayStart > dayEnd) {
    // 配置异常不抛错：宁可原地不动，也不要把用户的日程排乱
    const detail =
      dayStart !== null && dayEnd !== null ? `（${dayStartRaw} > ${dayEndRaw}）` : '';
    const configNote = `日程起止时间配置异常${detail}，本次未做调整`;
    if (invalidCount > 0) reasons.push(`有 ${invalidCount} 条任务时间格式不合法，已跳过`);
    if (fixedCount > 0) reasons.push(fixedNote(fixedCount));
    return {
      updates: [],
      overflow: flexible.map((task) => task.id),
      reasons: [configNote, ...reasons].slice(0, MAX_REASONS),
    };
  }

  if (invalidCount > 0) reasons.push(`有 ${invalidCount} 条任务时间格式不合法，已跳过`);

  const start = Math.max(now, dayStart);

  if (start > dayEnd) {
    // 收工时间已过：今天没有任何窗口，全部留到明天
    if (flexible.length > 0) {
      reasons.push(`现在已过 ${dayEndRaw}，${flexible.length} 条任务已移到明天`);
    }
    if (fixedCount > 0) reasons.push(fixedNote(fixedCount));
    return {
      updates: [],
      overflow: flexible.map((task) => task.id),
      reasons: reasons.slice(0, MAX_REASONS),
    };
  }

  // 规则 3 + 规则 4：先按优先级排，能量低时把「high 且 >= 60 分钟」整体挪到末尾
  const ordered = [...flexible].sort(compareFlex);
  let sequence = ordered;
  let heavyMoved = 0;

  if (energy < LOW_ENERGY_THRESHOLD) {
    const heavy = ordered.filter((task) => task.isHeavyHigh);
    if (heavy.length > 0) {
      const light = ordered.filter((task) => !task.isHeavyHigh);
      // filter 返回新数组，就地排序不会影响 ordered / flexible
      heavy.sort(compareByStart);
      sequence = [...light, ...heavy];
      heavyMoved = heavy.length;
    }
  }

  // 规则 6：逐条累加，不抢占过去，也不把下午的任务硬提到上午
  const updates: { id: string; time: string }[] = [];
  const overflow: string[] = [];
  let cursor = start;

  for (const task of sequence) {
    if (cursor < task.start) cursor = task.start;
    if (cursor + task.duration > dayEnd) {
      overflow.push(task.id);
      // 溢出任务不推进游标，后面的短任务仍有机会塞进来
      continue;
    }
    updates.push({ id: task.id, time: formatTimeKey(cursor) });
    cursor += task.duration + buffer;
  }

  if (overflow.length > 0) {
    reasons.push(`${overflow.length} 条任务超出 ${dayEndRaw}，已移到明天`);
  }
  if (heavyMoved > 0) {
    reasons.push(`今天能量偏低，把 ${heavyMoved} 条 1 小时以上的重任务排到了后面`);
  }
  if (fixedCount > 0) reasons.push(fixedNote(fixedCount));
  // 一条都没排上时「最早从几点开始」没有意义，不输出
  if (start > dayStart && updates.length > 0) {
    reasons.push(`最早从 ${formatTimeKey(start)} 开始安排`);
  }

  return { updates, overflow, reasons: reasons.slice(0, MAX_REASONS) };
}
