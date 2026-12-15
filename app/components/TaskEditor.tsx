'use client';
import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, Plus, Trash2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { todayKey } from '../../lib/date';
import { REPEAT_LABEL, REPEAT_RULES, RepeatRule } from '../../lib/repeat';
import { TaskData, TaskDraft, TaskPriority } from '../types';
import GoalPicker from './GoalPicker';

const inputClass =
  'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-base md:text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-colors';

export default function TaskEditor() {
  const editor = useAppStore((state) => state.editor);
  const tasks = useAppStore((state) => state.tasks);

  const task = editor.taskId ? tasks.find((item) => item.id === editor.taskId) : undefined;

  if (!editor.open) return null;

  return (
    <TaskEditorForm
      key={task ? task.id : `new-${editor.defaultDate ?? 'today'}`}
      task={task}
      defaultDate={editor.defaultDate ?? todayKey()}
    />
  );
}

function TaskEditorForm({ task, defaultDate }: { task?: TaskData; defaultDate: string }) {
  const addTask = useAppStore((state) => state.addTask);
  const updateTask = useAppStore((state) => state.updateTask);
  const deleteTask = useAppStore((state) => state.deleteTask);
  const closeTaskEditor = useAppStore((state) => state.closeTaskEditor);
  const addSubtask = useAppStore((state) => state.addSubtask);
  const toggleSubtask = useAppStore((state) => state.toggleSubtask);
  const deleteSubtask = useAppStore((state) => state.deleteSubtask);

  // 表单按任务 id 重新挂载，初始草稿在挂载期间不会变化，用状态保存即可
  const [initialDraft] = useState<TaskDraft>(() => {
    const initial: TaskDraft = task
      ? {
          title: task.title,
          date: task.date || defaultDate,
          time: task.time,
          desc: task.desc,
          priority: task.priority ?? 'medium',
          estimatedMinutes: task.estimatedMinutes,
          duration: task.duration,
          location: task.location,
          reminderAt: task.reminderAt ?? null,
          repeatRule: task.repeatRule ?? 'none',
          goalId: task.goalId ?? null,
        }
      : {
          title: '',
          date: defaultDate,
          time: '09:00',
          desc: '',
          priority: 'medium',
          estimatedMinutes: 30,
          duration: '',
          location: '',
          reminderAt: null,
          repeatRule: 'none',
          goalId: null,
        };
    return initial;
  });
  const [draft, setDraft] = useState<TaskDraft>(initialDraft);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [subInput, setSubInput] = useState('');
  const [subBusy, setSubBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const subtasks = task?.subtasks ?? [];
  const subDoneCount = subtasks.filter((item) => item.completed).length;

  // 打开期间锁死底层页面滚动，关闭/卸载时恢复原始 inline 值
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const isDirty = () =>
    (Object.keys(initialDraft) as (keyof TaskDraft)[]).some(
      (key) => initialDraft[key] !== draft[key],
    );

  const requestClose = () => {
    if (isDirty() && !window.confirm('有未保存的修改，确定关闭吗？')) return;
    closeTaskEditor();
  };

  const handleAddSubtask = async () => {
    const title = subInput.trim();
    if (!title || !task) return;
    setSubBusy(true);
    try {
      await addSubtask(task.id, title);
      setSubInput('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '添加子任务失败，请稍后重试');
    } finally {
      setSubBusy(false);
    }
  };

  const handleToggleSubtask = async (subtaskId: string) => {
    if (!task) return;
    setError(null);
    try {
      await toggleSubtask(task.id, subtaskId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '更新子任务失败，请稍后重试');
    }
  };

  const handleDeleteSubtask = async (subtaskId: string) => {
    if (!task) return;
    setError(null);
    try {
      await deleteSubtask(task.id, subtaskId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除子任务失败，请稍后重试');
    }
  };

  // 打开时记住来源元素，关闭后把焦点还回去，避免键盘用户丢失位置
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => previous?.focus();
  }, []);

  // Escape 关闭；Tab 在对话框内循环，避免焦点跑到背后的页面上
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeTaskEditor();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeTaskEditor]);

  const patch = (changes: Partial<TaskDraft>) =>
    setDraft((current) => ({ ...current, ...changes }));

  const handleSave = async () => {
    if (!draft.title.trim()) {
      setError('请填写任务名称');
      return;
    }
    if (!draft.date || !draft.time) {
      setError('请填写日期与时间');
      return;
    }

    const cleaned: TaskDraft = {
      ...draft,
      title: draft.title.trim(),
      desc: draft.desc.trim(),
      reminderAt: draft.reminderAt || null,
    };

    setError(null);
    setSaving(true);
    try {
      if (task) await updateTask(task.id, cleaned);
      else await addTask(cleaned);
      closeTaskEditor();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!task) return;
    if (!window.confirm(`确定删除「${task.title}」吗？`)) return;

    setError(null);
    setSaving(true);
    try {
      await deleteTask(task.id);
      closeTaskEditor();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const priorityOptions: { value: TaskPriority; label: string }[] = [
    { value: 'low', label: '轻松' },
    { value: 'medium', label: '普通' },
    { value: 'high', label: '重点' },
  ];

  const renderHeader = (titleId: string) => (
    <div className="flex items-center justify-between mb-6">
      <h3 id={titleId} className="text-lg font-bold text-[var(--ink-strong)]">
        {task ? '编辑任务' : '新建任务'}
      </h3>
      <button
        type="button"
        aria-label="关闭"
        onClick={closeTaskEditor}
        className="flex items-center justify-center min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-2 bg-slate-100 rounded-full hover:bg-slate-200 transition-colors"
      >
        <X size={18} />
      </button>
    </div>
  );

  const fields = (
    <div className="space-y-4">
      <label className="block">
        <span className="text-xs font-bold text-slate-500">任务名称</span>
        <input
          autoFocus
          value={draft.title}
          onChange={(event) => patch({ title: event.target.value })}
          onFocus={(event) => {
            const el = event.currentTarget;
            window.setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250);
          }}
          maxLength={80}
          placeholder="例如：整理周报"
          className={`${inputClass} mt-1.5`}
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs font-bold text-slate-500">日期</span>
          <input
            type="date"
            value={draft.date}
            onChange={(event) => patch({ date: event.target.value })}
            className={`${inputClass} mt-1.5`}
          />
        </label>
        <label className="block">
          <span className="text-xs font-bold text-slate-500">开始时间</span>
          <input
            type="time"
            value={draft.time}
            onChange={(event) => patch({ time: event.target.value })}
            className={`${inputClass} mt-1.5`}
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs font-bold text-slate-500">优先级</span>
          <select
            value={draft.priority}
            onChange={(event) => patch({ priority: event.target.value as TaskPriority })}
            className={`${inputClass} mt-1.5`}
          >
            {priorityOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-bold text-slate-500">预计时长（分钟）</span>
          <input
            type="number"
            min={5}
            max={720}
            value={draft.estimatedMinutes ?? ''}
            onChange={(event) =>
              patch({
                estimatedMinutes: event.target.value ? Number(event.target.value) : undefined,
              })
            }
            className={`${inputClass} mt-1.5`}
          />
        </label>
      </div>

      <div>
        <span className="text-xs font-bold text-slate-500">归属目标（可选）</span>
        <div className="mt-1.5">
          <GoalPicker
            value={draft.goalId ?? null}
            onChange={(goalId) => patch({ goalId })}
            disabled={saving}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs font-bold text-slate-500">地点（可选）</span>
          <input
            value={draft.location ?? ''}
            onChange={(event) => patch({ location: event.target.value })}
            maxLength={60}
            placeholder="例如：书房"
            className={`${inputClass} mt-1.5`}
          />
        </label>
        <label className="block">
          <span className="text-xs font-bold text-slate-500">时长描述（可选）</span>
          <input
            value={draft.duration ?? ''}
            onChange={(event) => patch({ duration: event.target.value })}
            maxLength={40}
            placeholder="例如：1 小时"
            className={`${inputClass} mt-1.5`}
          />
        </label>
      </div>

      <label className="block">
        <span className="text-xs font-bold text-slate-500">提醒时间（可选）</span>
        <input
          type="datetime-local"
          value={draft.reminderAt ?? ''}
          onChange={(event) => patch({ reminderAt: event.target.value || null })}
          className={`${inputClass} mt-1.5`}
        />
      </label>

      {task ? (
        <p className="text-[11px] text-slate-400 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2.5">
          {task.repeatRule && task.repeatRule !== 'none'
            ? `这条任务来自「${REPEAT_LABEL[task.repeatRule]}」重复，编辑只影响 ${task.date} 当天。`
            : '需要每天 / 工作日重复，可在新建任务时选择重复规则。'}
        </p>
      ) : (
        <label className="block">
          <span className="text-xs font-bold text-slate-500">重复</span>
          <select
            value={draft.repeatRule ?? 'none'}
            onChange={(event) => patch({ repeatRule: event.target.value as RepeatRule })}
            className={`${inputClass} mt-1.5`}
          >
            {REPEAT_RULES.map((rule) => (
              <option key={rule} value={rule}>
                {REPEAT_LABEL[rule]}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-400 mt-1">
            重复任务会为未来 30 天生成独立条目，可逐天完成与删除。
          </p>
        </label>
      )}

      <label className="block">
        <span className="text-xs font-bold text-slate-500">描述</span>
        <textarea
          value={draft.desc}
          onChange={(event) => patch({ desc: event.target.value })}
          maxLength={300}
          rows={3}
          placeholder="这个任务要做什么？"
          className={`${inputClass} mt-1.5 resize-none`}
        />
      </label>

      <div>
        <span className="text-xs font-bold text-slate-500">
          子任务{subtasks.length > 0 ? `（已完成 ${subDoneCount}/${subtasks.length}）` : ''}
        </span>
        {task ? (
          <div className="mt-2 space-y-1.5">
            {subtasks.map((subtask) => (
              <div
                key={subtask.id}
                className="flex items-center gap-2.5 bg-slate-50 rounded-xl px-3 py-2 group"
              >
                <button
                  type="button"
                  aria-label={subtask.completed ? `取消完成：${subtask.title}` : `完成：${subtask.title}`}
                  onClick={() => void handleToggleSubtask(subtask.id)}
                  className={`shrink-0 transition-colors ${
                    subtask.completed ? 'text-green-500' : 'text-slate-300 hover:text-blue-400'
                  }`}
                >
                  {subtask.completed ? (
                    <CheckCircle2 size={17} className="animate-in zoom-in duration-200" />
                  ) : (
                    <Circle size={17} />
                  )}
                </button>
                <span
                  className={`flex-1 text-sm truncate ${
                    subtask.completed ? 'line-through text-slate-400' : 'text-slate-700'
                  }`}
                >
                  {subtask.title}
                </span>
                <button
                  type="button"
                  aria-label={`删除子任务：${subtask.title}`}
                  onClick={() => void handleDeleteSubtask(subtask.id)}
                  className="shrink-0 p-1 rounded-lg text-slate-300 hover:text-rose-500 focus-visible:text-rose-500 transition-colors opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <input
                value={subInput}
                onChange={(event) => setSubInput(event.target.value)}
                onKeyDown={(event) =>
                  event.key === 'Enter' && !event.nativeEvent.isComposing && void handleAddSubtask()
                }
                maxLength={80}
                placeholder="添加子任务，回车确认"
                aria-label="新子任务名称"
                className={inputClass}
              />
              <button
                type="button"
                aria-label="添加子任务"
                onClick={() => void handleAddSubtask()}
                disabled={subBusy || !subInput.trim()}
                className="shrink-0 p-2.5 rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors disabled:opacity-40"
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-slate-400 mt-2">保存任务后，可以在这里添加子任务清单。</p>
        )}
      </div>

      {error && <p className="text-xs font-bold text-rose-500">{error}</p>}
    </div>
  );

  const actions = (
    <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-3 md:sticky md:bottom-0 md:-mx-6 md:-mb-6 md:px-6 md:py-4 md:bg-white/95 md:backdrop-blur md:rounded-b-[32px] md:border-t md:border-slate-100">
      {task ? (
        <button
          type="button"
          onClick={() => void handleDelete()}
          disabled={saving}
          className="flex items-center gap-1.5 min-h-[44px] md:min-h-0 text-xs font-bold text-rose-500 hover:text-rose-600 px-3 py-2 rounded-xl hover:bg-rose-50 transition-colors disabled:opacity-50"
        >
          <Trash2 size={14} /> 删除
        </button>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={closeTaskEditor}
          disabled={saving}
          className="min-h-[44px] md:min-h-0 px-5 py-2.5 rounded-xl text-sm font-bold text-slate-500 hover:bg-slate-50 transition-colors disabled:opacity-50"
        >
          取消
        </button>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="min-h-[44px] md:min-h-0 px-6 py-2.5 rounded-xl text-sm font-bold text-[var(--on-accent)] bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50"
        >
          {saving ? '保存中…' : '保存'}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* 移动端：底部抽屉（<768px） */}
      <div className="dm-sheet-backdrop md:hidden" onClick={requestClose} />
      <div
        className="dm-sheet flex flex-col md:hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-editor-sheet-title"
      >
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <span className="dm-sheet-grabber" />
        </div>
        <div className="px-6 shrink-0">{renderHeader('task-editor-sheet-title')}</div>
        <div className="overflow-y-auto px-6 pb-6 min-h-0">
          {fields}
          {actions}
        </div>
      </div>

      {/* 桌面端：居中对话框（≥768px，保持原状） */}
      <div
        className="hidden md:flex fixed inset-0 z-50 items-center justify-center p-4 bg-slate-900/30 backdrop-blur-sm animate-in fade-in duration-200"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) requestClose();
        }}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-editor-title"
          className="w-full max-w-lg max-h-[90vh] overflow-y-auto scrollbar-hide bg-white rounded-[32px] shadow-2xl p-6 animate-in zoom-in-95 duration-200"
        >
          {renderHeader('task-editor-title')}
          {fields}
          {actions}
        </div>
      </div>
    </>
  );
}
