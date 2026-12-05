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

  setActiveView: (activeView) => set({ activeView }),
  selectTask: (selectedTaskId) => set({ selectedTaskId }),
  setSending: (sending) => set({ sending }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
});
