// app/store/useAppStore.ts
import { create } from 'zustand';
import type { TaskData } from '../types';
import type { AppState } from './types';
import { createUiSlice } from './slices/uiSlice';
import { createAuthSlice } from './slices/authSlice';
import { createTaskSlice } from './slices/taskSlice';
import { createNotificationSlice } from './slices/notificationSlice';
import { createChatSlice } from './slices/chatSlice';
import { createPreferenceSlice } from './slices/preferenceSlice';
import { createFocusSlice } from './slices/focusSlice';
import { createEditorSlice } from './slices/editorSlice';
import { createWeatherSlice } from './slices/weatherSlice';

// 关键常量继续从原路径导出，app/ 下现有 import 无需改动
export { GREETING } from './slices/chatSlice';

export const useAppStore = create<AppState>()((set, get, store) => ({
  ...createUiSlice(set, get, store),
  ...createAuthSlice(set, get, store),
  ...createTaskSlice(set, get, store),
  ...createNotificationSlice(set, get, store),
  ...createChatSlice(set, get, store),
  ...createPreferenceSlice(set, get, store),
  ...createFocusSlice(set, get, store),
  ...createEditorSlice(set, get, store),
  ...createWeatherSlice(set, get, store),
}));

/** 某一天的任务 */
export function isTaskOnDate(task: TaskData, dateKey: string): boolean {
  return task.date === dateKey;
}
