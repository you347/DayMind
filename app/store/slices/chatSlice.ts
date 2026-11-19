// app/store/slices/chatSlice.ts
import type { StateCreator } from 'zustand';
import type { ChatMessage } from '../../types';
import type { AppState, ChatSlice } from '../types';

export const GREETING: ChatMessage = {
  role: 'ai',
  content: '早安！我是 DayMind ✨ 告诉我你今天的安排或心情，我会帮你把节奏调得刚刚好。',
  showTasks: true,
};

export const createChatSlice: StateCreator<AppState, [], [], ChatSlice> = (set) => ({
  chatHistory: [GREETING],

  addMessage: (message) => set((state) => ({ chatHistory: [...state.chatHistory, message] })),

  replaceLastMessage: (content, showTasks) =>
    set((state) => {
      if (state.chatHistory.length === 0) {
        return { chatHistory: [{ role: 'ai', content, showTasks }] };
      }
      const chatHistory = [...state.chatHistory];
      const last = chatHistory[chatHistory.length - 1];
      chatHistory[chatHistory.length - 1] = {
        ...last,
        content,
        showTasks: showTasks ?? last.showTasks,
      };
      return { chatHistory };
    }),
});
