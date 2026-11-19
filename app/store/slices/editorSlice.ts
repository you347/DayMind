// app/store/slices/editorSlice.ts
import type { StateCreator } from 'zustand';
import type { AppState, EditorSlice } from '../types';

export const createEditorSlice: StateCreator<AppState, [], [], EditorSlice> = (set) => ({
  editor: { open: false, taskId: null, defaultDate: null },

  openTaskEditor: (options) =>
    set({
      editor: {
        open: true,
        taskId: options?.taskId ?? null,
        defaultDate: options?.defaultDate ?? null,
      },
    }),

  closeTaskEditor: () => set({ editor: { open: false, taskId: null, defaultDate: null } }),
});
