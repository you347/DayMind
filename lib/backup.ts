import { z } from 'zod';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/errors';

export const BACKUP_VERSION = 2;

export type BackupImportMode = 'merge' | 'replace';

export interface BackupImportResult {
  mode: BackupImportMode;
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

const recordSchema = z.record(z.string(), z.unknown());
const recordsSchema = z.array(recordSchema).max(20000).default([]);

/**
 * 备份文件校验：只覆盖导入真正读取的集合字段。
 * v1 旧备份没有 goals/journalEntries，缺省按空数组处理。
 */
export const backupPayloadSchema = z.object({
  app: z.literal('DayMind'),
  version: z.union([z.literal(1), z.literal(2)]),
  tasks: recordsSchema,
  habits: recordsSchema,
  focusSessions: recordsSchema,
  moodLogs: recordsSchema,
  chatMessages: recordsSchema,
  goals: recordsSchema,
  journalEntries: recordsSchema,
});

type BackupPayload = z.infer<typeof backupPayloadSchema>;
type BackupRecord = Record<string, unknown>;

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function asDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return undefined;
}

function asRecords(value: unknown): BackupRecord[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is BackupRecord => typeof entry === 'object' && entry !== null)
    : [];
}

/** 全量导出当前用户数据（v2，含 goals / journalEntries）。字段保持 Prisma 记录形状。 */
export async function buildBackup(userId: string): Promise<Record<string, unknown>> {
  const [user, tasks, habits, focusSessions, moodLogs, chatMessages, goals, journalEntries, preference] =
    await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
      prisma.task.findMany({
        where: { userId },
        include: { subtasks: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } },
        orderBy: [{ date: 'asc' }, { time: 'asc' }],
      }),
      prisma.habit.findMany({
        where: { userId },
        include: { checks: { orderBy: { date: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.focusSession.findMany({ where: { userId }, orderBy: { startedAt: 'asc' } }),
      prisma.moodLog.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      prisma.chatMessage.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      prisma.goal.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      prisma.journalEntry.findMany({ where: { userId }, orderBy: { date: 'asc' } }),
      prisma.preference.findUnique({ where: { userId } }),
    ]);

  return {
    app: 'DayMind',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    account: { id: userId, email: user?.email ?? '' },
    counts: {
      tasks: tasks.length,
      habits: habits.length,
      focusSessions: focusSessions.length,
      moodLogs: moodLogs.length,
      chatMessages: chatMessages.length,
      goals: goals.length,
      journalEntries: journalEntries.length,
    },
    tasks,
    habits,
    focusSessions,
    moodLogs,
    chatMessages,
    goals,
    journalEntries,
    preference,
  };
}

function emptyResult(mode: BackupImportMode): BackupImportResult {
  return {
    mode,
    imported: {
      tasks: 0,
      habits: 0,
      habitChecks: 0,
      focusSessions: 0,
      moodLogs: 0,
      chatMessages: 0,
      goals: 0,
      journalEntries: 0,
    },
    skipped: {
      tasks: 0,
      habits: 0,
      focusSessions: 0,
      moodLogs: 0,
      chatMessages: 0,
      goals: 0,
      journalEntries: 0,
    },
  };
}

/**
 * 导入备份到指定账户。
 * - 所有记录强制归当前 userId，忽略源 id，仅用源 id 建立 goal→task、task→subtask、habit→check 映射。
 * - merge 按业务键去重，命中计入 skipped；replace 在单事务内先删后插，失败整体回滚。
 */
export async function importBackup(
  userId: string,
  payload: unknown,
  mode: BackupImportMode,
): Promise<BackupImportResult> {
  const parsed = backupPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError('IMPORT_INVALID', undefined, '备份文件格式不合法');
  }
  const data: BackupPayload = parsed.data;
  const result = emptyResult(mode);

  await prisma.$transaction(
    async (tx) => {
      if (mode === 'replace') {
        await tx.task.deleteMany({ where: { userId } });
        await tx.habit.deleteMany({ where: { userId } });
        await tx.focusSession.deleteMany({ where: { userId } });
        await tx.moodLog.deleteMany({ where: { userId } });
        await tx.chatMessage.deleteMany({ where: { userId } });
        await tx.goal.deleteMany({ where: { userId } });
        await tx.journalEntry.deleteMany({ where: { userId } });
      }

      // ── 目标 ─────────────────────────────────────────────
      const goalTitleToId = new Map<string, string>();
      const sourceGoalIdToTitle = new Map<string, string>();

      if (mode === 'merge') {
        const existingGoals = await tx.goal.findMany({
          where: { userId },
          select: { id: true, title: true },
        });
        for (const goal of existingGoals) goalTitleToId.set(goal.title, goal.id);
      }

      for (const record of data.goals) {
        const title = asString(record.title).trim();
        if (!title) throw new AppError('IMPORT_INVALID', undefined, '备份文件格式不合法');
        const sourceId = asString(record.id);
        if (sourceId) sourceGoalIdToTitle.set(sourceId, title);

        if (goalTitleToId.has(title)) {
          result.skipped.goals += 1;
          continue;
        }

        const created = await tx.goal.create({
          data: {
            userId,
            title,
            desc: asString(record.desc),
            color: asString(record.color, 'blue'),
            targetDate: optionalString(record.targetDate),
            status: asString(record.status, 'active'),
            createdAt: asDate(record.createdAt),
          },
          select: { id: true },
        });
        goalTitleToId.set(title, created.id);
        result.imported.goals += 1;
      }

      // ── 任务（含子任务）──────────────────────────────────
      const taskKeys = new Set<string>();
      if (mode === 'merge') {
        const existingTasks = await tx.task.findMany({
          where: { userId },
          select: { date: true, time: true, title: true },
        });
        for (const task of existingTasks) taskKeys.add(`${task.date}|${task.time}|${task.title}`);
      }

      for (const record of data.tasks) {
        const date = asString(record.date);
        const time = asString(record.time);
        const title = asString(record.title);
        if (!date || !time || !title) {
          throw new AppError('IMPORT_INVALID', undefined, '备份文件格式不合法');
        }

        const key = `${date}|${time}|${title}`;
        if (taskKeys.has(key)) {
          result.skipped.tasks += 1;
          continue;
        }

        const sourceGoalId = asString(record.goalId);
        const goalTitle = sourceGoalId ? sourceGoalIdToTitle.get(sourceGoalId) : undefined;
        const goalId = goalTitle ? (goalTitleToId.get(goalTitle) ?? null) : null;

        const subtasks = asRecords(record.subtasks);

        await tx.task.create({
          data: {
            userId,
            date,
            time,
            title,
            desc: asString(record.desc),
            color: asString(record.color, 'blue'),
            icon: asString(record.icon, 'Activity'),
            duration: optionalString(record.duration),
            location: optionalString(record.location),
            completed: asBoolean(record.completed),
            priority: asString(record.priority, 'medium'),
            estimatedMinutes: asInt(record.estimatedMinutes),
            reminderAt: optionalString(record.reminderAt),
            source: asString(record.source, 'user'),
            repeatRule: asString(record.repeatRule, 'none'),
            fixed: asBoolean(record.fixed),
            goalId,
            createdAt: asDate(record.createdAt),
            subtasks: {
              create: subtasks.map((subtask, index) => ({
                title: asString(subtask.title),
                completed: asBoolean(subtask.completed),
                position: index,
              })),
            },
          },
        });
        taskKeys.add(key);
        result.imported.tasks += 1;
      }

      // ── 习惯（含打卡）────────────────────────────────────
      const habitNames = new Set<string>();
      if (mode === 'merge') {
        const existingHabits = await tx.habit.findMany({
          where: { userId },
          select: { name: true },
        });
        for (const habit of existingHabits) habitNames.add(habit.name);
      }

      for (const record of data.habits) {
        const name = asString(record.name).trim();
        if (!name) throw new AppError('IMPORT_INVALID', undefined, '备份文件格式不合法');

        if (habitNames.has(name)) {
          result.skipped.habits += 1;
          continue;
        }

        const seenDates = new Set<string>();
        const checks: { date: string }[] = [];
        for (const check of asRecords(record.checks)) {
          const checkDate = asString(check.date);
          if (!checkDate || seenDates.has(checkDate)) continue;
          seenDates.add(checkDate);
          checks.push({ date: checkDate });
        }

        await tx.habit.create({
          data: {
            userId,
            name,
            icon: asString(record.icon, 'Droplets'),
            color: asString(record.color, 'blue'),
            createdAt: asDate(record.createdAt),
            checks: { create: checks },
          },
        });
        habitNames.add(name);
        result.imported.habits += 1;
        result.imported.habitChecks += checks.length;
      }

      // ── 专注记录 ────────────────────────────────────────
      const focusKeys = new Set<string>();
      if (mode === 'merge') {
        const existingFocus = await tx.focusSession.findMany({
          where: { userId },
          select: { startedAt: true, durationMs: true },
        });
        for (const row of existingFocus) {
          focusKeys.add(`${row.startedAt.toISOString()}|${row.durationMs}`);
        }
      }

      for (const record of data.focusSessions) {
        const startedAt = asDate(record.startedAt);
        const durationMs = asInt(record.durationMs);
        if (!startedAt || durationMs === null) {
          throw new AppError('IMPORT_INVALID', undefined, '备份文件格式不合法');
        }

        const key = `${startedAt.toISOString()}|${durationMs}`;
        if (focusKeys.has(key)) {
          result.skipped.focusSessions += 1;
          continue;
        }

        await tx.focusSession.create({
          data: {
            userId,
            taskId: asString(record.taskId),
            startedAt,
            durationMs,
            completed: asBoolean(record.completed, true),
            createdAt: asDate(record.createdAt),
          },
        });
        focusKeys.add(key);
        result.imported.focusSessions += 1;
      }

      // ── 心情记录 ────────────────────────────────────────
      const moodKeys = new Set<string>();
      if (mode === 'merge') {
        const existingMoods = await tx.moodLog.findMany({
          where: { userId },
          select: { createdAt: true, mood: true },
        });
        for (const row of existingMoods) moodKeys.add(`${row.createdAt.toISOString()}|${row.mood}`);
      }

      for (const record of data.moodLogs) {
        const mood = asString(record.mood);
        if (!mood) throw new AppError('IMPORT_INVALID', undefined, '备份文件格式不合法');
        const createdAt = asDate(record.createdAt) ?? new Date();

        const key = `${createdAt.toISOString()}|${mood}`;
        if (moodKeys.has(key)) {
          result.skipped.moodLogs += 1;
          continue;
        }

        await tx.moodLog.create({
          data: {
            userId,
            mood,
            energy: asInt(record.energy) ?? 0,
            createdAt,
          },
        });
        moodKeys.add(key);
        result.imported.moodLogs += 1;
      }

      // ── 对话消息 ────────────────────────────────────────
      const chatKeys = new Set<string>();
      if (mode === 'merge') {
        const existingChats = await tx.chatMessage.findMany({
          where: { userId },
          select: { createdAt: true, role: true, content: true },
        });
        for (const row of existingChats) {
          chatKeys.add(`${row.createdAt.toISOString()}|${row.role}|${row.content}`);
        }
      }

      for (const record of data.chatMessages) {
        const role = asString(record.role) === 'ai' ? 'ai' : 'user';
        const content = asString(record.content);
        const createdAt = asDate(record.createdAt) ?? new Date();

        const key = `${createdAt.toISOString()}|${role}|${content}`;
        if (chatKeys.has(key)) {
          result.skipped.chatMessages += 1;
          continue;
        }

        await tx.chatMessage.create({
          data: {
            userId,
            role,
            content,
            showTasks: asBoolean(record.showTasks),
            createdAt,
          },
        });
        chatKeys.add(key);
        result.imported.chatMessages += 1;
      }

      // ── 日记（按日期唯一）───────────────────────────────
      const journalDates = new Set<string>();
      if (mode === 'merge') {
        const existingJournals = await tx.journalEntry.findMany({
          where: { userId },
          select: { date: true },
        });
        for (const row of existingJournals) journalDates.add(row.date);
      }

      for (const record of data.journalEntries) {
        const date = asString(record.date);
        if (!date) throw new AppError('IMPORT_INVALID', undefined, '备份文件格式不合法');

        if (journalDates.has(date)) {
          result.skipped.journalEntries += 1;
          continue;
        }

        await tx.journalEntry.create({
          data: {
            userId,
            date,
            content: asString(record.content),
            mood: optionalString(record.mood),
            energy: asInt(record.energy),
            createdAt: asDate(record.createdAt),
          },
        });
        journalDates.add(date);
        result.imported.journalEntries += 1;
      }
    },
    { maxWait: 10_000, timeout: 120_000 },
  );

  return result;
}