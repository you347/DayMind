// app/store/slices/authSlice.ts
import type { StateCreator } from 'zustand';
import { ApiError, logoutAccount, requestState } from '../../../lib/api';
import type { AppState, AuthSlice } from '../types';
import { GREETING } from './chatSlice';

export const createAuthSlice: StateCreator<AppState, [], [], AuthSlice> = (set) => ({
  account: null,

  bootstrap: async () => {
    try {
      const snapshot = await requestState();
      set({
        ready: true,
        loadError: null,
        tasks: snapshot.tasks,
        notifications: snapshot.notifications ?? [],
        chatHistory: snapshot.chatHistory.length > 0 ? snapshot.chatHistory : [GREETING],
        preferences: snapshot.preferences,
        energy: snapshot.energy,
        mood: snapshot.mood,
        account: snapshot.account,
      });
    } catch (error) {
      set({
        ready: true,
        loadError: error instanceof Error ? error.message : '加载数据失败',
        // 会话失效时同步清掉账号：灵动岛悬浮窗不会跳转登录页，靠 account 是否为空切换「未登录」提示
        ...(error instanceof ApiError && error.status === 401 ? { account: null } : {}),
      });
    }
  },

  logout: async () => {
    try {
      await logoutAccount();
    } catch (error) {
      console.error('[auth] logout failed', error);
    } finally {
      // 无论服务端是否成功，都整页跳回登录页并清空本地状态
      window.location.assign('/login');
    }
  },

  setAccount: (account) => set({ account }),
});
