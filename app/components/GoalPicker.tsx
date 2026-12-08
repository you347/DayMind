'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { createGoal, fetchGoals } from '../../lib/api';
import { GoalData } from '../types';

const fieldClass =
  'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-colors disabled:opacity-50';

interface GoalPickerProps {
  value?: string | null;
  onChange: (goalId: string | null) => void;
  disabled?: boolean;
}

/** 目标选择器：下拉选择归属目标，右侧可内联新建一个目标并自动选中 */
export default function GoalPicker({ value, onChange, disabled }: GoalPickerProps) {
  const [goals, setGoals] = useState<GoalData[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchGoals()
      .then(({ goals: rows }) => {
        if (alive) setGoals(rows);
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : '读取目标失败，请稍后重试');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const grouped = useMemo(
    () => ({
      active: goals.filter((goal) => goal.status === 'active'),
      inactive: goals.filter((goal) => goal.status !== 'active'),
    }),
    [goals],
  );

  const busy = Boolean(disabled) || saving;
  // 目标可能已被删除（任务仍带着旧 id），落不到选项里时回落到「不归属目标」，避免下拉显示空白
  const selectedId = value && goals.some((goal) => goal.id === value) ? value : '';

  const closeAdding = () => {
    setAdding(false);
    setTitle('');
  };

  const handleCreate = async () => {
    const name = title.trim();
    if (!name || saving) return;

    setSaving(true);
    setError(null);
    try {
      const { goal } = await createGoal({ title: name });
      setGoals((current) => [goal, ...current]);
      onChange(goal.id);
      closeAdding();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '新建目标失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <select
          aria-label="归属目标"
          value={selectedId}
          onChange={(event) => onChange(event.target.value || null)}
          disabled={busy || loading}
          className={fieldClass}
        >
          <option value="">不归属目标</option>
          {grouped.active.length > 0 && (
            <optgroup label="进行中">
              {grouped.active.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.title}
                </option>
              ))}
            </optgroup>
          )}
          {grouped.inactive.length > 0 && (
            <optgroup label="已完成 / 已归档">
              {grouped.inactive.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.title}（{goal.status === 'done' ? '已完成' : '已归档'}）
                </option>
              ))}
            </optgroup>
          )}
        </select>

        {!adding && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAdding(true);
            }}
            disabled={busy}
            className="shrink-0 flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 transition-colors disabled:opacity-40"
          >
            <Plus size={14} /> 新建
          </button>
        )}
      </div>

      {adding && (
        <div className="flex items-center gap-2">
          <input
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              // 输入法组字中的回车不算确认
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void handleCreate();
              }
            }}
            maxLength={60}
            placeholder="新目标名称，回车确认"
            aria-label="新目标名称"
            disabled={saving}
            className={fieldClass}
          />
          <button
            type="button"
            onClick={() => void handleCreate()}
            disabled={saving || !title.trim()}
            aria-label="确认新建目标"
            className="shrink-0 p-2.5 rounded-xl bg-blue-600 text-[var(--on-accent)] hover:bg-blue-700 transition-colors disabled:opacity-40"
          >
            <Check size={16} />
          </button>
          <button
            type="button"
            onClick={closeAdding}
            disabled={saving}
            aria-label="取消新建目标"
            className="shrink-0 p-2.5 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {loading && <p className="text-[11px] text-slate-400">目标加载中…</p>}
      {error && <p className="text-xs font-bold text-rose-500">{error}</p>}
    </div>
  );
}
