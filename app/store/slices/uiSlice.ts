// app/store/slices/uiSlice.ts
import type { StateCreator } from 'zustand';
import type { AppState, UiSlice } from '../types';

export const createUiSlice: StateCreator<AppState, [], [], UiSlice> = (set) => ({
  ready: false,
  loadError: null,
  activeView: 'today',
  selectedTaskId: null,
  sending: false,
  commandOpen: false,
  journalTargetDate: null,

  setActiveView: (activeView) => set({ activeView }),
  selectTask: (selectedTaskId) => set({ selectedTaskId }),
  setSending: (sending) => set({ sending }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  // 视图与目标日期一次写入：日记视图挂载时就能直接读到要打开的那一天
  openJournalDate: (journalTargetDate) => set({ activeView: 'journal', journalTargetDate }),
  clearJournalTargetDate: () => set({ journalTargetDate: null }),
});
