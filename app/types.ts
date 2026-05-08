// app/types.ts
import { ReactNode } from 'react';

export type ViewType = 'today' | 'calendar' | 'insights' | 'settings';

export interface TaskData {
  id: string;
  time: string;
  title: string;
  desc: string;
  color: 'blue' | 'purple' | 'slate';
  duration: string;
  location: string;
  completed: boolean;
  icon: string;
}

export interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
  time?: string;
  showTasks?: boolean;
}