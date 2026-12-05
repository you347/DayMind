import type {
  ChatMessage as DbChatMessage,
  Goal as DbGoal,
  Habit as DbHabit,
  HabitCheck as DbHabitCheck,
  Notification as DbNotification,
  Preference as DbPreference,
  Subtask as DbSubtask,
  Task as DbTask,
} from '@prisma/client';
import {
  AppSnapshot,
  ChatMessage,
  GoalData,
  GoalStatus,
  HabitColor,
  Mood,
  NotificationData,
  NotificationLevel,
  SubtaskData,
  TaskColor,
  TaskData,
  TaskPriority,
} from '@/app/types';

/** 数据库任务（含子任务）→ 前端任务模型 */
export function toTaskData(task: DbTask & { subtasks?: DbSubtask[] }): TaskData {
  return {
    id: task.id,
    createdAt: task.createdAt.toISOString(),
    date: task.date,
    time: task.time,
    title: task.title,
    desc: task.desc,
    color: task.color as TaskColor,
    icon: task.icon,
    duration: task.duration ?? undefined,
    location: task.location ?? undefined,
    completed: task.completed,
    priority: task.priority as TaskPriority,
    estimatedMinutes: task.estimatedMinutes ?? undefined,
    reminderAt: task.reminderAt,
    source: task.source as TaskData['source'],
    repeatRule: task.repeatRule as TaskData['repeatRule'],
    fixed: task.fixed,
    goalId: task.goalId,
    subtasks: task.subtasks?.map(toSubtaskData),
  };
}

/** 库里的 status 是自由字符串，未知值一律按 active 处理，避免前端渲染出无样式状态 */
function toGoalStatus(status: string): GoalStatus {
  return status === 'done' || status === 'archived' ? status : 'active';
}

/** 数据库目标 → 前端目标模型；taskCount / completedCount 由列表接口聚合后传入 */
export function toGoalData(
  goal: DbGoal & { taskCount?: number; completedCount?: number },
): GoalData {
  return {
    id: goal.id,
    title: goal.title,
    desc: goal.desc,
    color: goal.color as HabitColor,
    targetDate: goal.targetDate,
    status: toGoalStatus(goal.status),
    createdAt: goal.createdAt.toISOString(),
    taskCount: goal.taskCount,
    completedCount: goal.completedCount,
  };
}

export function toSubtaskData(subtask: DbSubtask): SubtaskData {
  return {
    id: subtask.id,
    taskId: subtask.taskId,
    title: subtask.title,
    completed: subtask.completed,
    position: subtask.position,
  };
}

/** 数据库习惯（含打卡记录）→ 前端习惯模型；checks 需按日期升序传入 */
export function toHabitData(habit: DbHabit & { checks: DbHabitCheck[] }) {
  return {
    id: habit.id,
    name: habit.name,
    icon: habit.icon,
    color: habit.color as HabitColor,
    createdAt: habit.createdAt.toISOString(),
    checks: habit.checks.map((check) => check.date),
  };
}

export function toChatMessage(message: DbChatMessage): ChatMessage {
  return {
    role: message.role === 'ai' ? 'ai' : 'user',
    content: message.content,
    showTasks: message.showTasks,
  };
}

export function toNotificationData(notification: DbNotification): NotificationData {
  const level: NotificationLevel =
    notification.level === 'success' || notification.level === 'warning' ? notification.level : 'info';
  return {
    id: notification.id,
    title: notification.title,
    body: notification.body,
    level,
    createdAt: notification.createdAt.toISOString(),
    expiresAt: notification.expiresAt?.toISOString() ?? null,
  };
}

export function toServerState(
  tasks: DbTask[],
  messages: DbChatMessage[],
  preference: DbPreference,
  account: { id: string; username: string; email: string; emailVerified: boolean },
  notifications: NotificationData[],
): AppSnapshot {
  return {
    tasks: tasks.map(toTaskData),
    notifications,
    chatHistory: messages.map(toChatMessage),
    preferences: {
      displayName: preference.displayName,
      tone: preference.tone,
      detailed: preference.detailed,
      reminderSound: preference.reminderSound,
      city: preference.city,
      latitude: preference.latitude,
      longitude: preference.longitude,
      confirmBeforeApply: preference.confirmBeforeApply,
    },
    energy: preference.energy,
    mood: preference.mood as Mood,
    account,
  };
}
