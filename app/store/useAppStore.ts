// app/store/useAppStore.ts
import { create } from 'zustand';

interface AppState {
  energy: number;
  mood: string;
  updateStats: (energy: number, mood: string) => void;
}

export const useAppStore = create<AppState>((set) => ({
  energy: 80, // 初始默认能量值
  mood: 'peaceful', // 初始默认心情
  updateStats: (energy, mood) => set({ energy, mood }),
}));