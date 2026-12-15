'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CornerDownLeft, Flame, MoonStar, Plus, Search, Square, Target, Timer } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { NAV_ITEMS } from './Sidebar';
import { requestChatStream, searchAll } from '../../lib/api';
import { todayKey } from '../../lib/date';
import { pickFocusTarget } from '../../lib/focusTarget';
import type { SearchResult } from '../types';

type CommandGroup = '任务' | '习惯' | '日记' | '目标' | '操作' | '跳转';

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  group: CommandGroup;
  run: () => void;
}

/** 输入停顿多久之后再请求搜索接口 */
const SEARCH_DEBOUNCE_MS = 200;

const GOAL_STATUS_LABEL = { active: '进行中', done: '已完成', archived: '已归档' } as const;

/** 复用既有对话链路发起今日复盘（命令面板不依赖聊天视图即可完成请求）。 */
async function runTodayReview(): Promise<void> {
  const state = useAppStore.getState();
  if (state.sending) return;
  const prompt = '帮我复盘一下今天';
  const apiMessages = [
    ...state.chatHistory.map((message) => ({
      role: (message.role === 'ai' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: message.content,
    })),
    { role: 'user' as const, content: prompt },
  ].slice(-10);

  state.setActiveView('today');
  state.addMessage({ role: 'user', content: prompt, time: '刚刚' });
  state.addMessage({ role: 'ai', content: 'DayMind 正在思考…' });
  state.setSending(true);

  try {
    const preferences = state.preferences;
    const data = await requestChatStream(
      apiMessages,
      todayKey(),
      { tone: preferences.tone, detailed: preferences.detailed },
      undefined,
      () => {},
      'review',
      'auto',
    );
    if (data.meta) state.applyMeta(data.meta);
    if (data.plan && data.plan.length > 0) state.applyPlan(data.plan);
    if (data.opsApplied && data.opsApplied.ok + data.opsApplied.failed > 0) {
      void useAppStore.getState().bootstrap();
    }
    state.replaceLastMessage(data.reply, data.planApplied);
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误';
    state.replaceLastMessage(`连接 AI 失败了：${message}。`, false);
  } finally {
    useAppStore.getState().setSending(false);
  }
}

export default function CommandPalette() {
  const open = useAppStore((state) => state.commandOpen);
  const setCommandOpen = useAppStore((state) => state.setCommandOpen);
  const tasks = useAppStore((state) => state.tasks);
  const focus = useAppStore((state) => state.focus);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const openTaskEditor = useAppStore((state) => state.openTaskEditor);
  const openJournalDate = useAppStore((state) => state.openJournalDate);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  /** 最近一次搜索成功的结果，连同当时的关键词；关键词对不上的结果不展示 */
  const [remote, setRemote] = useState<{ query: string; data: SearchResult } | null>(null);
  const [remoteError, setRemoteError] = useState<{ query: string; message: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 全局快捷键：Ctrl/Cmd+K 切换命令面板
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen(!useAppStore.getState().commandOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandOpen]);

  // 打开时聚焦输入框；状态复位走下面的渲染期调整
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  // 输入停顿后再请求搜索接口，避免每敲一个字都发一次请求；
  // 面板关闭或关键词变化时取消未发出的请求，并丢弃已经过期的响应
  useEffect(() => {
    const keyword = query.trim();
    if (!open || !keyword) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      searchAll(keyword)
        .then((data) => {
          if (alive) setRemote({ query: keyword, data });
        })
        .catch((error: unknown) => {
          if (!alive) return;
          setRemoteError({
            query: keyword,
            message: error instanceof Error ? error.message : '搜索失败，请稍后重试',
          });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  const close = useCallback(() => setCommandOpen(false), [setCommandOpen]);

  const keyword = query.trim();
  // 只有与当前关键词完全对应的搜索结果才可用，避免输入过程中闪出上一个关键词的结果
  const result = keyword && remote?.query === keyword ? remote.data : null;
  const searchError = keyword && remoteError?.query === keyword ? remoteError.message : null;
  const searching = Boolean(keyword) && !result && !searchError;

  const items = useMemo<CommandItem[]>(() => {
    const normalized = keyword.toLowerCase();
    const focusTarget = pickFocusTarget(tasks, todayKey());

    const actions: CommandItem[] = [
      {
        id: 'action-new-task',
        label: '新建任务',
        hint: '打开任务编辑器',
        icon: <Plus size={16} />,
        group: '操作',
        run: () => {
          close();
          openTaskEditor();
        },
      },
    ];

    // 没有可专注的任务时不出这一项，避免选了之后没有任何反应
    if (focus || focusTarget) {
      actions.push({
        id: 'action-focus',
        label: focus ? `停止专注：${focus.title}` : '开始专注 25 分钟',
        hint: focus ? '结束当前专注计时' : `专注「${focusTarget?.title ?? ''}」`,
        icon: focus ? <Square size={16} /> : <Timer size={16} />,
        group: '操作',
        run: () => {
          close();
          const state = useAppStore.getState();
          if (state.focus) state.stopFocus();
          else if (focusTarget) state.startFocus({ id: focusTarget.id, title: focusTarget.title }, 25);
        },
      });
    }

    actions.push({
      id: 'action-review',
      label: '今日复盘',
      hint: '让 DayMind 帮你回顾今天',
      icon: <MoonStar size={16} />,
      group: '操作',
      run: () => {
        close();
        void runTodayReview();
      },
    });

    const views: CommandItem[] = NAV_ITEMS.map((nav) => ({
      id: `view-${nav.view}`,
      label: nav.label,
      hint: '跳转视图',
      icon: nav.icon,
      group: '跳转',
      run: () => {
        close();
        setActiveView(nav.view);
      },
    }));

    // 不输入关键词时只列操作与跳转；输入后先列搜索结果，再列名称匹配的操作与跳转
    if (!keyword) return [...actions, ...views];

    const filterByQuery = (list: CommandItem[]) =>
      list.filter((item) => item.label.toLowerCase().includes(normalized));

    return [
      ...(result?.tasks ?? []).map<CommandItem>((task) => ({
        id: `task-${task.id}`,
        label: task.title,
        hint: `${task.date} ${task.time}${task.completed ? ' · 已完成' : ''}`,
        icon: <Search size={16} />,
        group: '任务',
        run: () => {
          close();
          openTaskEditor({ taskId: task.id });
        },
      })),
      ...(result?.habits ?? []).map<CommandItem>((habit) => ({
        id: `habit-${habit.id}`,
        label: habit.name,
        hint: '习惯 · 打卡',
        icon: <Flame size={16} />,
        group: '习惯',
        run: () => {
          close();
          setActiveView('habits');
        },
      })),
      ...(result?.journal ?? []).map<CommandItem>((entry) => ({
        id: `journal-${entry.date}`,
        label: entry.date,
        hint: entry.snippet,
        icon: <BookOpen size={16} />,
        group: '日记',
        run: () => {
          close();
          openJournalDate(entry.date);
        },
      })),
      ...(result?.goals ?? []).map<CommandItem>((goal) => ({
        id: `goal-${goal.id}`,
        label: goal.title,
        hint: `目标 · ${GOAL_STATUS_LABEL[goal.status]} · 在数据分析里查看进度`,
        icon: <Target size={16} />,
        group: '目标',
        run: () => {
          close();
          setActiveView('insights');
        },
      })),
      ...filterByQuery(actions),
      ...filterByQuery(views),
    ];
  }, [keyword, result, tasks, focus, setActiveView, openTaskEditor, openJournalDate, close]);

  // 打开瞬间复位查询与选中项：渲染期调整，避免在 effect 里同步 setState 触发级联渲染
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQuery('');
      setSelected(0);
    }
  }

  // 搜索结果到达或更换时列表内容会变：把选中项收回第一条，避免回车执行到与刚才不同的那一项
  const [resultSeen, setResultSeen] = useState(result);
  if (result !== resultSeen) {
    setResultSeen(result);
    setSelected(0);
  }

  // 结果变化时把选中项收敛到合法范围
  const [itemCount, setItemCount] = useState(items.length);
  if (items.length !== itemCount) {
    setItemCount(items.length);
    if (selected > Math.max(0, items.length - 1)) {
      setSelected(Math.max(0, items.length - 1));
    }
  }

  // 键盘选择滚动到可视区
  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [selected, open]);

  if (!open) return null;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      items[selected]?.run();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };

  let lastGroup: string | null = null;

  return (
    <div
      role="presentation"
      onClick={close}
      className="fixed inset-0 z-[100] flex items-start justify-center bg-slate-950/30 px-2 pt-[calc(var(--dm-safe-top)_+_0.75rem)] backdrop-blur-sm md:px-4 md:pt-[12vh]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-h-[80dvh] overflow-hidden rounded-[20px] border border-[var(--line)] bg-[var(--surface-strong)] shadow-2xl md:max-h-none md:max-w-xl md:rounded-[24px]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-5 py-4">
          <Search size={18} className="shrink-0 text-[var(--ink-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="搜索任务、习惯、日记，或输入命令…"
            aria-label="搜索任务或命令"
            className="flex-1 min-w-0 bg-transparent text-[15px] text-[var(--ink-body)] outline-none placeholder:text-[var(--ink-muted)]"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-md border border-[var(--line)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
            Esc
          </kbd>
        </div>

        <div
          ref={listRef}
          aria-busy={searching}
          className="max-h-[55vh] overflow-y-auto scrollbar-hide p-2"
        >
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
              {searching ? `正在搜索「${keyword}」…` : '没有匹配的结果'}
            </p>
          ) : (
            items.map((item, index) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const active = index === selected;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-widest text-[var(--ink-muted)]">
                      {item.group}
                    </p>
                  )}
                  <button
                    type="button"
                    data-index={index}
                    onMouseEnter={() => setSelected(index)}
                    onClick={() => item.run()}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--ink-body)] hover:bg-[var(--surface-soft)]'
                    }`}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-soft)]">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{item.label}</span>
                      {item.hint && (
                        <span className="block truncate text-[11px] text-[var(--ink-muted)]">
                          {item.hint}
                        </span>
                      )}
                    </span>
                    {active && <CornerDownLeft size={14} className="shrink-0 opacity-70" />}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] px-4 py-2 text-[10px] text-[var(--ink-muted)]">
          <span role="status" aria-live="polite" className="min-w-0 truncate">
            {searchError
              ? `搜索暂时不可用：${searchError}`
              : searching
                ? '正在搜索任务、习惯、日记与目标…'
                : '↑↓ 选择 · Enter 执行 · Esc 关闭'}
          </span>
          <span className="shrink-0">DayMind 命令面板</span>
        </div>
      </div>
    </div>
  );
}
