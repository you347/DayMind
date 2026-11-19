import type {
  ChatMessage as DbChatMessage,
  Habit as DbHabit,
  HabitCheck as DbHabitCheck,
  Preference as DbPreference,
  Subtask as DbSubtask,
  Task as DbTask,
} from '@prisma/client';
import {
  AppSnapshot,
  ChatMessage,
  HabitColor,
  Mood,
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
    subtasks: task.subtasks?.map(toSubtaskData),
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

export function toServerState(
  tasks: DbTask[],
  messages: DbChatMessage[],
  preference: DbPreference,
  account: { id: string; username: string; email: string; emailVerified: boolean },
): AppSnapshot {
  return {
    tasks: tasks.map(toTaskData),
    chatHistory: messages.map(toChatMessage),
    preferences: {
      displayName: preference.displayName,
      tone: preference.tone,
      detailed: preference.detailed,
      reminderSound: preference.reminderSound,
      city: preference.city,
    },
    energy: preference.energy,
    mood: preference.mood as Mood,
    account,
  };
}
