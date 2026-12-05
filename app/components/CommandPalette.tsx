'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, MoonStar, Plus, Search } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { NAV_ITEMS } from './Sidebar';
import { requestChatStream } from '../../lib/api';
import { todayKey } from '../../lib/date';

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  group: '任务' | '跳转' | '操作';
  run: () => void;
}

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
  const setActiveView = useAppStore((state) => state.setActiveView);
  const openTaskEditor = useAppStore((state) => state.openTaskEditor);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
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

  const close = useCallback(() => setCommandOpen(false), [setCommandOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const normalized = query.trim().toLowerCase();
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
      {
        id: 'action-review',
        label: '今日复盘',
        hint: '让 DayMind 帮你回顾今天',
        icon: <MoonStar size={16} />,
        group: '操作',
        run: () => {
          close();
          void runTodayReview();
        },
      },
    ];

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

    const taskItems: CommandItem[] = tasks
      .filter((task) => {
        if (!normalized) return false;
        return (
          task.title.toLowerCase().includes(normalized) ||
          task.desc.toLowerCase().includes(normalized) ||
          task.date.includes(normalized)
        );
      })
      .slice(0, 8)
      .map((task) => ({
        id: `task-${task.id}`,
        label: task.title,
        hint: `${task.date} ${task.time}${task.completed ? ' · 已完成' : ''}`,
        icon: <Search size={16} />,
        group: '任务',
        run: () => {
          close();
          openTaskEditor({ taskId: task.id });
        },
      }));

    const filterByQuery = (list: CommandItem[]) =>
      normalized ? list.filter((item) => item.label.toLowerCase().includes(normalized)) : list;

    return [...taskItems, ...filterByQuery(actions), ...filterByQuery(views)];
  }, [query, tasks, setActiveView, openTaskEditor, close]);

  // 打开瞬间复位查询与选中项：渲染期调整，避免在 effect 里同步 setState 触发级联渲染
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQuery('');
      setSelected(0);
    }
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
      className="fixed inset-0 z-[100] flex items-start justify-center bg-slate-950/30 px-4 pt-[12vh] backdrop-blur-sm"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-[24px] border border-[var(--line)] bg-[var(--surface-strong)] shadow-2xl"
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
            placeholder="搜索任务或输入命令…"
            aria-label="搜索任务或命令"
            className="flex-1 min-w-0 bg-transparent text-[15px] text-[var(--ink-body)] outline-none placeholder:text-[var(--ink-muted)]"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-md border border-[var(--line)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
            Esc
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[55vh] overflow-y-auto scrollbar-hide p-2">
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--ink-muted)]">没有匹配的结果</p>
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

        <div className="flex items-center justify-between border-t border-[var(--line)] px-4 py-2 text-[10px] text-[var(--ink-muted)]">
          <span>↑↓ 选择 · Enter 执行 · Esc 关闭</span>
          <span>DayMind 命令面板</span>
        </div>
      </div>
    </div>
  );
}