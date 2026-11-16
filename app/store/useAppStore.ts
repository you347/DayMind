// app/store/useAppStore.ts
import { create } from 'zustand';
import {
  ChatMessage,
  FocusSession,
  Mood,
  Preferences,
  TaskData,
  TaskDraft,
  ViewType,
} from '../types';
import {
  createSubtask as createSubtaskApi,
  createTask as createTaskApi,
  deleteSubtask as deleteSubtaskApi,
  deleteTask as deleteTaskApi,
  patchPreferences,
  patchSubtask as patchSubtaskApi,
  patchTask,
  requestState,
} from '../../lib/api';

export const GREETING: ChatMessage = {
  role: 'ai',
  content: '早安！我是 DayMind ✨ 告诉我你今天的安排或心情，我会帮你把节奏调得刚刚好。',
  showTasks: true,
};

const DEFAULT_PREFERENCES: Preferences = {
  displayName: 'DayMind 用户',
  tone: 35,
  detailed: false,
  reminderSound: true,
  city: '',
};

interface TaskEditorState {
  open: boolean;
  taskId: string | null;
  defaultDate: string | null;
}

interface AppState {
  ready: boolean;
  loadError: string | null;
  activeView: ViewType;
  tasks: TaskData[];
  chatHistory: ChatMessage[];
  energy: number;
  mood: Mood;
  selectedTaskId: string | null;
  sending: boolean;
  preferences: Preferences;
  editor: TaskEditorState;
  focus: FocusSession | null;

  startFocus: (task: { id: string; title: string }, minutes?: number) => void;
  stopFocus: () => void;
  bootstrap: () => Promise<void>;
  setActiveView: (view: ViewType) => void;
  selectTask: (id: string | null) => void;
  toggleTask: (id: string) => Promise<void>;
  addTask: (draft: TaskDraft) => Promise<void>;
  updateTask: (id: string, patch: Partial<TaskDraft>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  addSubtask: (taskId: string, title: string) => Promise<void>;
  toggleSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  deleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  updatePreferences: (patch: Partial<Preferences>) => void;
  openTaskEditor: (options?: { taskId?: string; defaultDate?: string }) => void;
  closeTaskEditor: () => void;
  applyPlan: (tasks: TaskData[]) => void;
  applyMeta: (meta: { mood: Mood; energy: number }) => void;
  setEnergy: (energy: number) => void;
  addMessage: (message: ChatMessage) => void;
  replaceLastMessage: (content: string, showTasks?: boolean) => void;
  setSending: (sending: boolean) => void;
}

/** 偏好与能量的写入做轻量防抖，避免滑杆拖动产生大量请求 */
let preferenceTimer: ReturnType<typeof setTimeout> | null = null;

function queuePreferenceSync(patch: Partial<Preferences> & { energy?: number; mood?: Mood }): void {
  if (preferenceTimer) clearTimeout(preferenceTimer);
  preferenceTimer = setTimeout(() => {
    void patchPreferences(patch).catch((error) => {
      console.error('[preferences] sync failed', error);
    });
  }, 400);
}

export const useAppStore = create<AppState>()((set, get) => ({
  ready: false,
  loadError: null,
  activeView: 'today',
  tasks: [],
  chatHistory: [GREETING],
  energy: 75,
  mood: 'peaceful',
  selectedTaskId: null,
  sending: false,
  preferences: DEFAULT_PREFERENCES,
  editor: { open: false, taskId: null, defaultDate: null },
  focus: null,

  startFocus: (task, minutes = 25) =>
    set({
      focus: {
        taskId: task.id,
        title: task.title,
        endsAt: Date.now() + minutes * 60_000,
        durationMs: minutes * 60_000,
      },
    }),

  stopFocus: () => set({ focus: null }),

  bootstrap: async () => {
    try {
      const snapshot = await requestState();
      set({
        ready: true,
        loadError: null,
        tasks: snapshot.tasks,
        chatHistory: snapshot.chatHistory.length > 0 ? snapshot.chatHistory : [GREETING],
        preferences: snapshot.preferences,
        energy: snapshot.energy,
        mood: snapshot.mood,
      });
    } catch (error) {
      set({
        ready: true,
        loadError: error instanceof Error ? error.message : '加载数据失败',
      });
    }
  },

  setActiveView: (activeView) => set({ activeView }),
  selectTask: (selectedTaskId) => set({ selectedTaskId }),

  toggleTask: async (id) => {
    const previous = get().tasks;
    const target = previous.find((task) => task.id === id);
    if (!target) return;

    const nextCompleted = !target.completed;
    set({
      tasks: previous.map((task) =>
        task.id === id ? { ...task, completed: nextCompleted } : task,
      ),
    });

    try {
      const updated = await patchTask(id, { completed: nextCompleted });
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === id ? updated : task)),
      }));
    } catch (error) {
      set({ tasks: previous });
      console.error('[tasks] toggle failed', error);
    }
  },

  addTask: async (draft) => {
    const created = await createTaskApi(draft);
    set((state) => ({ tasks: [...state.tasks, ...created] }));
  },

  updateTask: async (id, patch) => {
    const previous = get().tasks;
    set((state) => ({
      tasks: state.tasks.map((task) => (task.id === id ? { ...task, ...patch } : task)),
    }));

    try {
      const updated = await patchTask(id, patch);
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === id ? updated : task)),
      }));
    } catch (error) {
      set({ tasks: previous });
      throw error;
    }
  },

  deleteTask: async (id) => {
    const previous = get().tasks;
    set((state) => ({
      tasks: state.tasks.filter((task) => task.id !== id),
      selectedTaskId: state.selectedTaskId === id ? null : state.selectedTaskId,
    }));

    try {
      await deleteTaskApi(id);
    } catch (error) {
      set({ tasks: previous });
      throw error;
    }
  },

  addSubtask: async (taskId, title) => {
    const updated = await createSubtaskApi(taskId, title);
    set((state) => ({
      tasks: state.tasks.map((task) => (task.id === updated.id ? updated : task)),
    }));
  },

  toggleSubtask: async (taskId, subtaskId) => {
    const previous = get().tasks;
    const target = previous.find((task) => task.id === taskId);
    const subtask = target?.subtasks?.find((item) => item.id === subtaskId);
    if (!target || !subtask) return;

    const nextCompleted = !subtask.completed;
    set({
      tasks: previous.map((task) =>
        task.id === taskId
          ? {
              ...task,
              subtasks: task.subtasks?.map((item) =>
                item.id === subtaskId ? { ...item, completed: nextCompleted } : item,
              ),
            }
          : task,
      ),
    });

    try {
      const updated = await patchSubtaskApi(subtaskId, { completed: nextCompleted });
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === updated.id ? updated : task)),
      }));
    } catch (error) {
      set({ tasks: previous });
      throw error;
    }
  },

  deleteSubtask: async (taskId, subtaskId) => {
    const previous = get().tasks;
    set({
      tasks: previous.map((task) =>
        task.id === taskId
          ? { ...task, subtasks: task.subtasks?.filter((item) => item.id !== subtaskId) }
          : task,
      ),
    });

    try {
      const updated = await deleteSubtaskApi(subtaskId);
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === updated.id ? updated : task)),
      }));
    } catch (error) {
      set({ tasks: previous });
      throw error;
    }
  },

  updatePreferences: (patch) => {
    set((state) => ({ preferences: { ...state.preferences, ...patch } }));
    queuePreferenceSync(patch);
  },

  openTaskEditor: (options) =>
    set({
      editor: {
        open: true,
        taskId: options?.taskId ?? null,
        defaultDate: options?.defaultDate ?? null,
      },
    }),
  closeTaskEditor: () => set({ editor: { open: false, taskId: null, defaultDate: null } }),

  // 服务端已经按目标日期替换任务，这里同步本地状态
  applyPlan: (plan) =>
    set((state) => {
      const planDates = new Set(plan.map((task) => task.date));
      const untouched = state.tasks.filter((task) => !planDates.has(task.date));
      return { tasks: [...plan, ...untouched] };
    }),

  applyMeta: ({ mood, energy }) => {
    set({ mood, energy });
    queuePreferenceSync({ mood, energy });
  },

  setEnergy: (energy) => {
    set({ energy });
    queuePreferenceSync({ energy });
  },

  addMessage: (message) => set((state) => ({ chatHistory: [...state.chatHistory, message] })),

  replaceLastMessage: (content, showTasks) =>
    set((state) => {
      if (state.chatHistory.length === 0) {
        return { chatHistory: [{ role: 'ai', content, showTasks }] };
      }
      const chatHistory = [...state.chatHistory];
      const last = chatHistory[chatHistory.length - 1];
      chatHistory[chatHistory.length - 1] = {
        ...last,
        content,
        showTasks: showTasks ?? last.showTasks,
      };
      return { chatHistory };
    }),

  setSending: (sending) => set({ sending }),
}));

/** 某一天的任务 */
export function isTaskOnDate(task: TaskData, dateKey: string): boolean {
  return task.date === dateKey;
}
