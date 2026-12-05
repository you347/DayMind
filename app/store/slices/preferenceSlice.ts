// app/store/slices/preferenceSlice.ts
import type { StateCreator } from 'zustand';
import { patchPreferences } from '../../../lib/api';
import type { Mood, Preferences } from '../../types';
import type { AppState, PreferenceSlice } from '../types';

const DEFAULT_PREFERENCES: Preferences = {
  displayName: 'DayMind 用户',
  tone: 35,
  detailed: false,
  reminderSound: true,
  city: '',
  latitude: null,
  longitude: null,
  confirmBeforeApply: true,
};

/** 偏好与能量的写入做轻量防抖，避免滑杆拖动产生大量请求 */
let preferenceTimer: ReturnType<typeof setTimeout> | null = null;

function queuePreferenceSync(patch: Partial<Preferences> & { energy?: number; mood?: Mood }): void {
  const payload = { ...patch };
  // 昵称清空时服务端会按 min(1) 拒绝，避免把一次静默 400 发出去
  if (typeof payload.displayName === 'string') {
    const trimmed = payload.displayName.trim();
    if (!trimmed) delete payload.displayName;
    else payload.displayName = trimmed;
  }
  if (Object.keys(payload).length === 0) return;

  if (preferenceTimer) clearTimeout(preferenceTimer);
  preferenceTimer = setTimeout(() => {
    void patchPreferences(payload).catch((error) => {
      console.error('[preferences] sync failed', error);
    });
  }, 400);
}

export const createPreferenceSlice: StateCreator<AppState, [], [], PreferenceSlice> = (set) => ({
  preferences: DEFAULT_PREFERENCES,
  energy: 75,
  mood: 'peaceful',

  updatePreferences: (patch) => {
    set((state) => ({ preferences: { ...state.preferences, ...patch } }));
    queuePreferenceSync(patch);
  },

  applyMeta: ({ mood, energy }) => {
    set({ mood, energy });
    queuePreferenceSync({ mood, energy });
  },

  setEnergy: (energy) => {
    set({ energy });
    queuePreferenceSync({ energy });
  },
});
