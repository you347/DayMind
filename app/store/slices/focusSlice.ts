// app/store/slices/focusSlice.ts
import type { StateCreator } from 'zustand';
import type { AppState, FocusSlice } from '../types';

export const createFocusSlice: StateCreator<AppState, [], [], FocusSlice> = (set) => ({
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
});
