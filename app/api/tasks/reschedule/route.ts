import { NextResponse } from 'next/server';
import type { RescheduleResult } from '@/app/types';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { shiftDateKey, toTimeKey } from '@/lib/date';
import { fail, guardWrite, logApi, ok, readJsonBody, withRequestId } from '@/lib/http';
import { createRequestLogger } from '@/lib/observability';
import { rescheduleDay, type ReschedulableTask } from '@/lib/reschedule';
import { rescheduleRequestSchema, timeKeySchema } from '@/lib/schemas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 用户偏好里没有 energy 时的兜底值，与重排引擎默认值一致 */
const DEFAULT_ENERGY = 75;
/** 与 lib/reschedule.ts 的低能量阈值保持一致（引擎对该值负责，这里只用于选择文案） */
const LOW_ENERGY_THRESHOLD = 40;
/** 与 lib/reschedule.ts 的重任务门槛保持一致：high 且 >= 60 分钟 */
const HEAVY_TASK_MINUTES = 60;
/** 引擎里「重任务后移」文案的固定前缀，用于换成更具体的说法时去重（lib/reschedule.ts 只读，故按前缀匹配） */
const ENGINE_HEAVY_REASON_PREFIX = '今天能量偏低';

type TaskPriority = NonNullable<ReschedulableTask['priority']>;

/** 数据库里 priority 是 String，收敛到引擎接受的枚举；未知值按 medium 处理 */
function normalizePriority(value: string): TaskPriority {
  return value === 'high' || value === 'low' ? value : 'medium';
}

/** 能量从哪来：决定要不要（以及怎么）在 reasons 里解释依据 */
type EnergySource = 'body' | 'mood' | 'preference' | 'default';

/** body 显式传入能量属于用户自己的选择，不需要解释；其余来源各给一句人话 */
function energyReason(source: EnergySource, energy: number): string | null {
  switch (source) {
    case 'mood':
      return `按你今天记录的能量（${energy}）安排了任务`;
    case 'preference':
      return `按你设置的能量（${energy}）安排了任务`;
    case 'default':
      return `按默认能量（${energy}）安排了任务`;
    default:
      return null;
  }
}

interface CountableTask {
  id: string;
  time: string;
  estimatedMinutes: number | null;
  priority: string;
  completed: boolean;
  fixed: boolean;
}

/**
 * 数出「被引擎后移的 high 重任务」条数：用引擎输出的顺序对比原始时间顺序，
 * 位置变靠后的 high 任务计一条。数据对不上（状态/时间与引擎口径不一致）时返回 null，
 * 由调用方沿用引擎自带的文案，不硬编条数。
 */
function countPushedHeavyTasks(
  tasks: CountableTask[],
  updates: { id: string; time: string }[],
): number | null {
  const packed = new Set(updates.map((update) => update.id));
  const originals: { id: string; start: number; heavy: boolean }[] = [];

  for (const task of tasks) {
    if (!packed.has(task.id)) continue;
    // 引擎只把「未完成、未固定、时间合法」的任务放进 updates，不符即口径不一致
    if (task.completed || task.fixed) return null;
    if (!timeKeySchema.safeParse(task.time).success) return null;
    const [hours, minutes] = task.time.split(':').map(Number);
    originals.push({
      id: task.id,
      start: hours * 60 + minutes,
      heavy: normalizePriority(task.priority) === 'high' && (task.estimatedMinutes ?? 0) >= HEAVY_TASK_MINUTES,
    });
  }

  if (originals.length !== updates.length) return null;
  // 与引擎的 compareByStart 同口径：原 time 升序，id 兜底
  originals.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const newIndex = new Map(updates.map((update, index) => [update.id, index]));
  let pushed = 0;
  originals.forEach((task, index) => {
    if (!task.heavy) return;
    const next = newIndex.get(task.id);
    if (next !== undefined && next > index) pushed += 1;
  });
  return pushed;
}

export async function POST(request: Request): Promise<NextResponse> {
  const logger = createRequestLogger('api/tasks/reschedule', request);
  const respond = (response: NextResponse, data?: Record<string, unknown>) => {
    logger.finish(response.status, data);
    return withRequestId(response, logger.requestId);
  };

  const blocked = guardWrite(request);
  if (blocked) return respond(blocked);

  const auth = await requireUser({ write: true });
  if (!auth.user) return respond(auth.response);

  const body = await readJsonBody(request);
  if (!body.valid) return respond(body.response);

  const parsed = rescheduleRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return respond(
      fail(
        400,
        'INVALID_REQUEST',
        `重排参数不合法：${issue?.path.join('.') || 'body'} ${issue?.message ?? ''}`.trim(),
      ),
      { userId: auth.user.id },
    );
  }

  const { date, dayStart, dayEnd } = parsed.data;
  /** 事务失败时用于日志的尝试数量（不记录任务标题等敏感内容） */
  let movedCount = 0;
  let overflowCount = 0;

  try {
    // 能量优先级：body 显式传入 > 当天最近一条 MoodLog > 用户偏好 > 75
    let energy: number;
    let energySource: EnergySource;
    if (parsed.data.energy !== undefined) {
      energy = parsed.data.energy;
      energySource = 'body';
    } else {
      // MoodLog.createdAt 存 UTC，这里按服务端本地时区圈定 date 当天（与项目其他日期语义一致）
      const dayStartAt = new Date(`${date}T00:00:00`);
      const dayEndAt = new Date(`${shiftDateKey(date, 1)}T00:00:00`);
      const moodLog = await prisma.moodLog.findFirst({
        where: {
          userId: auth.user.id,
          createdAt: { gte: dayStartAt, lt: dayEndAt },
        },
        orderBy: { createdAt: 'desc' },
        select: { energy: true },
      });

      if (moodLog) {
        energy = moodLog.energy;
        energySource = 'mood';
      } else {
        const preference = await prisma.preference.findUnique({
          where: { userId: auth.user.id },
          select: { energy: true },
        });
        if (typeof preference?.energy === 'number') {
          energy = preference.energy;
          energySource = 'preference';
        } else {
          energy = DEFAULT_ENERGY;
          energySource = 'default';
        }
      }
    }

    const tasks = await prisma.task.findMany({
      where: { userId: auth.user.id, date },
      select: {
        id: true,
        title: true,
        time: true,
        estimatedMinutes: true,
        priority: true,
        completed: true,
        fixed: true,
      },
    });

    // 引擎是纯函数：completed / fixed 由它过滤，这里只负责把库里的字段映射成它的入参
    const output = rescheduleDay({
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        time: task.time,
        estimatedMinutes: task.estimatedMinutes ?? undefined,
        priority: normalizePriority(task.priority),
        completed: task.completed,
        fixed: task.fixed,
      })),
      now: toTimeKey(new Date()),
      energy,
      dayStart,
      dayEnd,
    });

    const titleById = new Map(tasks.map((task) => [task.id, task.title]));
    const timeById = new Map(tasks.map((task) => [task.id, task.time]));

    // 时间没变的条目不需要写库，也不算「被移动」
    const moved = output.updates
      .filter((update) => update.time !== timeById.get(update.id))
      .map((update) => ({
        id: update.id,
        title: titleById.get(update.id) ?? '',
        from: timeById.get(update.id) ?? '',
        to: update.time,
      }));

    const toDate = shiftDateKey(date, 1);
    const overflow = output.overflow.map((id) => ({
      id,
      title: titleById.get(id) ?? '',
      toDate,
    }));

    movedCount = moved.length;
    overflowCount = overflow.length;

    // where 再带 date / completed / fixed（移动时间还带原 time）作为双保险：
    // 即使查询与写入之间任务被并发完成或改期，也不会把它挪走
    const operations = [
      ...moved.map((item) =>
        prisma.task.updateMany({
          where: {
            id: item.id,
            userId: auth.user.id,
            date,
            time: item.from,
            completed: false,
            fixed: false,
          },
          data: { time: item.to },
        }),
      ),
      ...overflow.map((item) =>
        prisma.task.updateMany({
          where: {
            id: item.id,
            userId: auth.user.id,
            date,
            completed: false,
            fixed: false,
          },
          // 溢出任务整条顺延到次日，时间保持原值，不与次日任务做合并/覆盖
          data: { date: item.toDate },
        }),
      ),
    ];

    if (operations.length > 0) {
      await prisma.$transaction(operations);
    }

    // 低能量时补一条更具体的解释；条数算不出来就保留引擎自带的文案
    const pushedHeavy =
      energy < LOW_ENERGY_THRESHOLD ? countPushedHeavyTasks(tasks, output.updates) : null;

    // 「按…能量安排」放在最前，解释这次重排的依据
    const reasons: string[] = [];
    const energyNote = tasks.length > 0 ? energyReason(energySource, energy) : null;
    if (energyNote) reasons.push(energyNote);
    for (const reason of output.reasons) {
      // 引擎的固定文案与下面更具体的说法重复，能算出条数时跳过它
      if (pushedHeavy !== null && pushedHeavy > 0 && reason.startsWith(ENGINE_HEAVY_REASON_PREFIX)) {
        continue;
      }
      reasons.push(reason);
    }
    if (pushedHeavy !== null && pushedHeavy > 0) {
      reasons.push(`能量偏低，把 ${pushedHeavy} 条重任务排到了后面`);
    }
    // 引擎没给任何解释、也确实没动过任务时补一句人话，避免前端只看到能量依据
    if (output.reasons.length === 0 && moved.length === 0 && overflow.length === 0) {
      reasons.push(tasks.length === 0 ? '今天没有任务需要安排' : '当前安排无需调整');
    }

    const result: RescheduleResult = { moved, overflow, reasons };

    return respond(ok(result), {
      userId: auth.user.id,
      date,
      moved: moved.length,
      overflow: overflow.length,
    });
  } catch {
    // 事务失败整体回滚；只记 userId / date / 数量，不落任务标题
    logApi('api/tasks/reschedule', 'error', 'reschedule_failed', {
      userId: auth.user.id,
      date,
      moved: movedCount,
      overflow: overflowCount,
    });
    return respond(fail(500, 'RESCHEDULE_FAILED', '重新安排失败，已回滚到原来的时间'), {
      userId: auth.user.id,
      date,
    });
  }
}
