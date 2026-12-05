'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  MoonStar,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import { isTaskOnDate, useAppStore } from '../../store/useAppStore';
import { dateKeyFromOffset, todayKey } from '../../../lib/date';
import { ApiError, applyChatPreview, requestChatStream } from '../../../lib/api';
import type { ChatPending } from '../../types';
import ChatPreviewCard from '../ChatPreviewCard';
import DailyRitualCard from '../DailyRitualCard';
import ScheduleCard from '../ScheduleCard';
import WeatherCard from '../WeatherCard';

type TaskFilter = 'today' | 'all' | 'done';

type ChatMode = 'plan' | 'review' | 'weekly-review';

const FILTERS: { key: TaskFilter; label: string }[] = [
  { key: 'today', label: '今天' },
  { key: 'all', label: '全部' },
  { key: 'done', label: '已完成' },
];

export default function ChatView() {
  const [inputValue, setInputValue] = useState('');
  const [failedPrompt, setFailedPrompt] = useState<{
    text: string;
    targetDate?: string;
    mode: ChatMode;
  } | null>(null);
  const [filter, setFilter] = useState<TaskFilter>('today');
  const [query, setQuery] = useState('');
  /** 流式回复进行中的已上屏文本（null = 尚未有增量，显示骨架屏） */
  const [streamText, setStreamText] = useState<string | null>(null);
  /** 待确认的 AI 改动；同一时间只保留一个（新预览直接覆盖旧的） */
  const [pending, setPending] = useState<ChatPending | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const chatHistory = useAppStore((state) => state.chatHistory);
  const tasks = useAppStore((state) => state.tasks);
  const sending = useAppStore((state) => state.sending);
  const selectedTaskId = useAppStore((state) => state.selectedTaskId);
  const selectTask = useAppStore((state) => state.selectTask);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const openTaskEditor = useAppStore((state) => state.openTaskEditor);
  const addMessage = useAppStore((state) => state.addMessage);
  const replaceLastMessage = useAppStore((state) => state.replaceLastMessage);
  const applyPlan = useAppStore((state) => state.applyPlan);
  const applyMeta = useAppStore((state) => state.applyMeta);
  const setSending = useAppStore((state) => state.setSending);

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 用户是否停留在底部附近；向上翻阅历史时不再强行拉回 */
  const pinnedToBottom = useRef(true);
  /** 流式文本缓冲：SSE 每个 delta 都 setState 会让整棵会话树重渲染 */
  const streamBuffer = useRef('');
  const streamTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const today = todayKey();
  const todayTasks = useMemo(
    () => tasks.filter((task) => isTaskOnDate(task, today)),
    [tasks, today],
  );
  const todayCompleted = useMemo(
    () => todayTasks.filter((task) => task.completed).length,
    [todayTasks],
  );

  // 快捷键 / 通过自定义事件把焦点送回聊天输入框
  useEffect(() => {
    const focusInput = () => inputRef.current?.focus();
    window.addEventListener('daymind:focus-chat', focusInput);
    return () => window.removeEventListener('daymind:focus-chat', focusInput);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredTasks = useMemo(() => {
    const visibleTasks =
      filter === 'all'
        ? tasks
        : filter === 'done'
          ? tasks.filter((task) => task.completed)
          : todayTasks;

    return visibleTasks
      .filter(
        (task) =>
          !normalizedQuery ||
          task.title.toLowerCase().includes(normalizedQuery) ||
          task.desc.toLowerCase().includes(normalizedQuery),
      )
      .sort((a, b) =>
        a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date),
      );
  }, [filter, normalizedQuery, tasks, todayTasks]);

  useEffect(() => {
    if (!pinnedToBottom.current) return;
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [chatHistory.length, sending, pending]);

  const send = async (rawText: string, targetDate?: string, mode: ChatMode = 'plan') => {
    const text = rawText.trim();
    if (!text || useAppStore.getState().sending) return;

    const history = useAppStore.getState().chatHistory;
    const apiMessages = [
      ...history.map(
        (message): { role: 'user' | 'assistant'; content: string } => ({
          role: message.role === 'ai' ? 'assistant' : 'user',
          content: message.content,
        }),
      ),
      { role: 'user' as const, content: text },
    ].slice(-10);

    setInputValue('');
    setFailedPrompt(null);
    // 新一轮请求开始即丢弃旧的预览卡，避免两次改动的上下文串在一起
    setPending(null);
    setApplyError(null);
    streamBuffer.current = '';
    setStreamText(null);
    pinnedToBottom.current = true;
    addMessage({ role: 'user', content: text, time: '刚刚' });
    addMessage({ role: 'ai', content: 'DayMind 正在思考…' });
    setSending(true);

    try {
      const preferences = useAppStore.getState().preferences;
      const data = await requestChatStream(
        apiMessages,
        todayKey(),
        {
          tone: preferences.tone,
          detailed: preferences.detailed,
        },
        targetDate,
        (text) => {
          streamBuffer.current = text;
          if (streamTimer.current) return;
          streamTimer.current = setTimeout(() => {
            streamTimer.current = null;
            setStreamText(streamBuffer.current);
          }, 50);
        },
        mode,
        preferences.confirmBeforeApply ? 'always' : 'auto',
      );
      // 有预览时数据还没落库：先展示确认卡，确认后再走同一条收尾逻辑
      if (data.pending) {
        setPending(data.pending);
        setApplyError(null);
        replaceLastMessage(data.reply, false);
        return;
      }
      if (data.meta) applyMeta(data.meta);
      if (data.plan && data.plan.length > 0) applyPlan(data.plan);
      // ops 直接改了服务端数据（完成/改期/删除/重复任务），拉一次快照让界面同步
      if (data.opsApplied && data.opsApplied.ok + data.opsApplied.failed > 0) {
        void useAppStore.getState().bootstrap();
      }
      replaceLastMessage(data.reply, data.planApplied);
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误';
      // 失败时不清空已有计划，只提示并允许重试
      replaceLastMessage(
        `连接 AI 失败了：${message}。当前计划保持不变，你可以点击重试。`,
        false,
      );
      setFailedPrompt({ text, targetDate, mode });
    } finally {
      if (streamTimer.current) {
        clearTimeout(streamTimer.current);
        streamTimer.current = null;
      }
      streamBuffer.current = '';
      setStreamText(null);
      setSending(false);
    }
  };

  const handleSend = () => void send(inputValue);

  /** 确认执行预览里的改动：服务端用 previewId 重放同一套落库逻辑 */
  const handleConfirmPending = async () => {
    if (!pending || applying) return;
    setApplying(true);
    setSending(true);
    setApplyError(null);

    try {
      const data = await applyChatPreview(pending.previewId);
      if (data.meta) applyMeta(data.meta);
      if (data.plan && data.plan.length > 0) applyPlan(data.plan);
      if (data.opsApplied && data.opsApplied.ok + data.opsApplied.failed > 0) {
        void useAppStore.getState().bootstrap();
      }
      replaceLastMessage(data.reply, data.planApplied);
      setPending(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误';
      if (
        error instanceof ApiError &&
        (error.code === 'PREVIEW_EXPIRED' || error.code === 'PREVIEW_NOT_FOUND')
      ) {
        // 预览已不可用：卡片没有重试价值，直接清掉并提示重新发起
        setPending(null);
        replaceLastMessage(`${message}。请重新发送一次请求。`, false);
      } else {
        setApplyError(message);
      }
    } finally {
      setApplying(false);
      setSending(false);
    }
  };

  const handleCancelPending = () => {
    if (applying) return;
    setPending(null);
    setApplyError(null);
    replaceLastMessage('已取消，没有做任何改动', false);
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    pinnedToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  return (
    <div className="flex-1 h-full relative overflow-hidden flex flex-col">
      <WeatherCard />
      <DailyRitualCard
        total={todayTasks.length}
        completed={todayCompleted}
        disabled={sending}
        onStart={(kind) =>
          void send(
            kind === 'morning' ? '帮我制定今天的学习与工作计划' : '帮我复盘一下今天',
            undefined,
            kind === 'morning' ? 'plan' : 'review',
          )
        }
      />
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        role="log"
        aria-label="与 DayMind 的对话"
        aria-busy={sending}
        className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-10 pt-4 sm:pt-6 pb-40 scrollbar-hide flex flex-col gap-6"
      >
        {chatHistory.map((message, index) => {
          const isLast = index === chatHistory.length - 1;
          return (
            <div
              key={index}
              className={`flex gap-4 ${
                isLast ? 'animate-in fade-in slide-in-from-bottom-1 duration-200' : ''
              } ${
                message.role === 'user' ? 'flex-row-reverse self-end max-w-[70%]' : 'max-w-[85%]'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 mt-1 shadow-md ${
                  message.role === 'ai' ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {message.role === 'ai' ? <Sparkles size={20} /> : <User size={20} />}
              </div>
              <div className="space-y-4 w-full min-w-0">
                <div
                  className={`p-5 rounded-[24px] text-[15px] shadow-sm leading-relaxed whitespace-pre-wrap ${
                    message.role === 'ai' ? 'bg-white text-slate-700' : 'bg-blue-600 text-white'
                  }`}
                >
                  {isLast && sending && message.role === 'ai' && streamText !== null ? (
                    <span>
                      {streamText}
                      <span
                        className="ml-0.5 inline-block animate-pulse text-blue-400"
                        aria-hidden="true"
                      >
                        ▍
                      </span>
                    </span>
                  ) : isLast && sending && message.role === 'ai' ? (
                    <span
                      className="flex items-center gap-1.5 py-1"
                      role="status"
                      aria-label="DayMind 正在思考"
                    >
                      {[0, 1, 2].map((dot) => (
                        <span
                          key={dot}
                          className="w-2 h-2 rounded-full bg-blue-300 animate-bounce"
                          style={{ animationDelay: `${dot * 150}ms` }}
                        />
                      ))}
                    </span>
                  ) : (
                    message.content
                  )}
                </div>

                {message.showTasks && (
                  <div className="space-y-3 pt-2">
                    {isLast && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {FILTERS.map((item) => (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => setFilter(item.key)}
                            className={`text-[11px] font-bold px-3 py-1.5 rounded-full active:scale-[0.97] transition-[background-color,color,box-shadow,transform] duration-200 ${
                              filter === item.key
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'bg-white/70 text-slate-400 hover:text-blue-500'
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                        <div className="relative ml-auto min-w-[130px]">
                          <Search
                            size={13}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-300 pointer-events-none"
                          />
                          <input
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="搜索任务…"
                            aria-label="搜索任务"
                            className="w-full bg-white/70 rounded-full pl-8 pr-3 py-1.5 text-[12px] outline-none focus:ring-2 ring-blue-100 transition-shadow"
                          />
                        </div>
                      </div>
                    )}
                    {filteredTasks.length === 0 ? (
                      <p className="text-xs text-slate-500 px-1 py-2">
                        {normalizedQuery || filter !== 'today' ? '没有匹配的任务' : '今天还没有安排，和 DayMind 聊聊吧'}
                      </p>
                    ) : (
                      filteredTasks.map((task, taskIndex) => (
                        <ScheduleCard
                          key={task.id}
                          task={task}
                          index={taskIndex}
                          active={selectedTaskId === task.id}
                          onClick={() => {
                            // 宽屏用右侧详情面板，窄屏直接打开编辑器
                            if (window.matchMedia('(min-width: 1280px)').matches) {
                              selectTask(task.id);
                            } else {
                              openTaskEditor({ taskId: task.id });
                            }
                          }}
                          onEdit={() => openTaskEditor({ taskId: task.id })}
                          onToggle={() => toggleTask(task.id)}
                        />
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {pending && (
          <ChatPreviewCard
            pending={pending}
            onConfirm={() => void handleConfirmPending()}
            onCancel={handleCancelPending}
            busy={applying}
            error={applyError}
          />
        )}

        {failedPrompt && (
          <button
            type="button"
            onClick={() => void send(failedPrompt.text, failedPrompt.targetDate, failedPrompt.mode)}
            disabled={sending}
            className="self-start ml-14 flex items-center gap-2 text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 px-4 py-2.5 rounded-full transition-colors"
          >
            <RefreshCw size={14} /> 重试上一次请求
          </button>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] sm:w-[85%] max-w-3xl bg-white/80 backdrop-blur-xl border border-white rounded-[32px] shadow-lg p-2 flex items-center gap-2 sm:gap-3 transition-[background-color,border-color,box-shadow] duration-200 focus-within:bg-white focus-within:border-blue-200 focus-within:shadow-xl">
        <button
          type="button"
          onClick={() => void send('帮我规划明天的安排', dateKeyFromOffset(1))}
          disabled={sending}
          className="hidden sm:flex items-center gap-1 text-[11px] font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 active:scale-[0.97] disabled:opacity-50 px-3 py-2 rounded-full transition-[background-color,transform] duration-200 shrink-0"
        >
          <CalendarDays size={14} /> 规划明天
        </button>
        <button
          type="button"
          onClick={() => void send('帮我复盘一下今天', undefined, 'review')}
          disabled={sending}
          className="hidden sm:flex items-center gap-1 text-[11px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 active:scale-[0.97] disabled:opacity-50 px-3 py-2 rounded-full transition-[background-color,transform] duration-200 shrink-0"
        >
          <MoonStar size={14} /> 复盘今天
        </button>
        <button
          type="button"
          onClick={() => void send('帮我看看这周的状态', undefined, 'weekly-review')}
          disabled={sending}
          className="hidden md:flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 hover:bg-emerald-100 active:scale-[0.97] disabled:opacity-50 px-3 py-2 rounded-full transition-[background-color,transform] duration-200 shrink-0"
        >
          <BarChart3 size={14} /> 每周洞察
        </button>
        <input
          ref={inputRef}
          value={inputValue}
          onChange={(event) => setInputValue(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && !event.nativeEvent.isComposing && handleSend()}
          placeholder="和 DayMind 聊聊今天的安排...（按 / 快速聚焦）"
          aria-label="聊天输入框"
          className="flex-1 min-w-0 bg-transparent outline-none text-slate-700 text-[15px]"
        />
        <button
          type="button"
          onClick={handleSend}
          disabled={sending || !inputValue.trim()}
          className="bg-blue-600 text-white px-6 py-3 rounded-[24px] text-sm font-semibold flex items-center gap-2 hover:bg-blue-700 hover:shadow-md active:scale-[0.98] transition-[background-color,box-shadow,transform] duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Send size={18} /> {sending ? '思考中' : '发送'}
        </button>
      </div>
    </div>
  );
}
