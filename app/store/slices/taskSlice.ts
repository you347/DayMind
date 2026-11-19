// app/store/slices/taskSlice.ts
import type { StateCreator } from 'zustand';
import {
  createSubtask as createSubtaskApi,
  createTask as createTaskApi,
  deleteSubtask as deleteSubtaskApi,
  deleteTask as deleteTaskApi,
  patchSubtask as patchSubtaskApi,
  patchTask,
} from '../../../lib/api';
import type { AppState, TaskSlice } from '../types';

export const createTaskSlice: StateCreator<AppState, [], [], TaskSlice> = (set, get) => ({
  tasks: [],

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

  // 服务端只替换该日期的普通任务，重复任务的单次条目会保留；
  // 这里必须用同样的规则合并，否则生成计划后当天的重复任务会从列表里消失。
  applyPlan: (plan) =>
    set((state) => {
      const planDates = new Set(plan.map((task) => task.date));
      const planIds = new Set(plan.map((task) => task.id));
      const untouched = state.tasks.filter((task) => {
        if (planIds.has(task.id)) return false;
        if (!planDates.has(task.date)) return true;
        return Boolean(task.repeatRule && task.repeatRule !== 'none');
      });
      return { tasks: [...plan, ...untouched] };
    }),
});
