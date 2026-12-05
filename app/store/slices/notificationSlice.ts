import type { StateCreator } from 'zustand';
import {
  dismissNotification as dismissNotificationRequest,
  markAllNotificationsRead,
} from '../../../lib/api';
import type { AppState, NotificationSlice } from '../types';

declare module '../types' {
  interface NotificationSlice {
    /** 全部通知标记已读；本地先清空未读列表，失败时回滚 */
    markAllRead: () => Promise<void>;
  }
}

export const createNotificationSlice: StateCreator<AppState, [], [], NotificationSlice> = (
  set,
  get,
) => ({
  notifications: [],

  dismissNotification: async (id) => {
    const previous = get().notifications;
    set({ notifications: previous.filter((item) => item.id !== id) });
    try {
      await dismissNotificationRequest(id);
    } catch (error) {
      set({ notifications: previous });
      throw error;
    }
  },

  markAllRead: async () => {
    const previous = get().notifications;
    set({ notifications: [] });
    try {
      await markAllNotificationsRead();
    } catch (error) {
      set({ notifications: previous });
      throw error;
    }
  },
});
