// app/store/types.ts
import type {
  Account,
  ChatMessage,
  FocusSession,
  Mood,
  NotificationData,
  Preferences,
  TaskData,
  TaskDraft,
  ViewType,
  WeatherSummary,
} from '../types';

/** 任务编辑弹窗的开关状态与预填信息 */
export interface TaskEditorState {
  open: boolean;
  taskId: string | null;
  defaultDate: string | null;
}

/** 纯 UI 状态：视图、选中任务、发送中、加载态、命令面板 */
export interface UiSlice {
  ready: boolean;
  loadError: string | null;
  activeView: ViewType;
  selectedTaskId: string | null;
  sending: boolean;
  /** 全局命令面板是否打开（Ctrl/Cmd+K） */
  commandOpen: boolean;
  /** 请求日记视图打开的日期（命令面板搜索跳转用）；日记视图消费后清空 */
  journalTargetDate: string | null;
  setActiveView: (view: ViewType) => void;
  selectTask: (id: string | null) => void;
  setSending: (sending: boolean) => void;
  setCommandOpen: (open: boolean) => void;
  /** 切到日记视图并定位到某一天 */
  openJournalDate: (date: string) => void;
  clearJournalTargetDate: () => void;
}

/** 登录态与整份快照的加载/登出 */
export interface AuthSlice {
  account: Account | null;
  bootstrap: () => Promise<void>;
  logout: () => Promise<void>;
  setAccount: (account: Account | null) => void;
}

/** 任务列表与乐观更新、子任务、计划应用 */
export interface TaskSlice {
  tasks: TaskData[];
  toggleTask: (id: string) => Promise<void>;
  addTask: (draft: TaskDraft) => Promise<void>;
  updateTask: (id: string, patch: Partial<TaskDraft>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  addSubtask: (taskId: string, title: string) => Promise<void>;
  toggleSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  deleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
  applyPlan: (tasks: TaskData[]) => void;
}

/** 灵动岛通知 */
export interface NotificationSlice {
  notifications: NotificationData[];
  dismissNotification: (id: string) => Promise<void>;
}

/** AI 对话历史 */
export interface ChatSlice {
  chatHistory: ChatMessage[];
  addMessage: (message: ChatMessage) => void;
  replaceLastMessage: (content: string, showTasks?: boolean) => void;
}

/** 偏好、能量、心情（写入服务端做防抖） */
export interface PreferenceSlice {
  preferences: Preferences;
  energy: number;
  mood: Mood;
  updatePreferences: (patch: Partial<Preferences>) => void;
  setEnergy: (energy: number) => void;
  applyMeta: (meta: { mood: Mood; energy: number }) => void;
}

/** 番茄专注（仅内存态） */
export interface FocusSlice {
  focus: FocusSession | null;
  startFocus: (task: { id: string; title: string }, minutes?: number) => void;
  stopFocus: () => void;
}

/** 任务编辑弹窗 */
export interface EditorSlice {
  editor: TaskEditorState;
  openTaskEditor: (options?: { taskId?: string; defaultDate?: string }) => void;
  closeTaskEditor: () => void;
}

/** 天气：全应用共用一份，按城市或坐标区分 */
export interface WeatherSlice {
  /** 最近一次成功拉取的天气；尚未拉到时为 null */
  weather: {
    /** 对应的定位标识，城市或坐标变化后旧数据不再匹配 */
    key: string;
    summary: WeatherSummary;
    loadedAt: number;
  } | null;
  /** 上次拉取失败后的退避截止时间戳；0 表示没有等待重试的失败 */
  weatherRetryAt: number;
  /** 拉取天气；数据仍然新鲜时直接返回，不重复请求 */
  loadWeather: () => Promise<void>;
}

/** 全局 store 的组合类型；每个 slice 的 StateCreator 都以此为根泛型 */
export type AppState = UiSlice &
  AuthSlice &
  TaskSlice &
  NotificationSlice &
  ChatSlice &
  PreferenceSlice &
  FocusSlice &
  EditorSlice &
  WeatherSlice;
