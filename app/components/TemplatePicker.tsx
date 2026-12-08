'use client';
import React, { useState } from 'react';
import { CalendarDays, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { applyTemplate } from '../../lib/api';
import { todayKey } from '../../lib/date';
import { expandOccurrenceDates } from '../../lib/repeat';
import { TEMPLATES, type TaskTemplate } from '../../lib/templates';

export interface TemplateApplyResult {
  createdTasks: number;
  createdHabits: number;
  skipped: number;
}

interface TemplatePickerProps {
  onApplied?: (result: TemplateApplyResult) => void;
}

const MAX_EXPANDED_DAYS = 14;

/** 与后端一致：按重复规则展开后最多取前 14 天，作为确认文案里的任务数 */
function expandedTaskCount(template: TaskTemplate): number {
  const start = todayKey();
  return template.tasks.reduce((total, task) => {
    const dates = expandOccurrenceDates(start, task.repeatRule ?? 'none').slice(
      0,
      MAX_EXPANDED_DAYS,
    );
    return total + dates.length;
  }, 0);
}

/**
 * 场景模板选择器：三张卡片一键把任务与习惯铺进日历。
 * 目前只导出组件，挂载位置由页面编排决定。
 */
export default function TemplatePicker({ onApplied }: TemplatePickerProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<TemplateApplyResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleToggle = (id: string) => {
    if (applying) return;
    setExpandedId((current) => (current === id ? null : id));
    setResult(null);
    setError(null);
  };

  const handleApply = async (template: TaskTemplate) => {
    if (applying) return;
    setApplying(true);
    setError(null);
    setResult(null);
    try {
      const applied = await applyTemplate(template.id);
      setResult(applied);
      setExpandedId(null);
      onApplied?.(applied);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '应用模板失败，请稍后重试');
    } finally {
      setApplying(false);
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
          <Sparkles size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-700">场景模板</h3>
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
            不知道从哪开始？选一套模板，一次把任务和习惯铺进日历，之后随时可以调整。
          </p>
        </div>
      </div>

      <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
        {TEMPLATES.map((template) => {
          const expanded = expandedId === template.id;
          // 只在展开后计算，避免 SSR 与客户端跨时区/跨天导致水合不一致
          const taskCount = expanded ? expandedTaskCount(template) : 0;
          return (
            <div key={template.id} className="flex flex-col gap-2">
              <button
                type="button"
                aria-label={`应用模板：${template.name}`}
                aria-expanded={expanded}
                onClick={() => handleToggle(template.id)}
                className={`text-left h-full bg-white/70 backdrop-blur-xl border rounded-[24px] p-5 shadow-sm transition-all hover:shadow-md ${
                  expanded ? 'border-blue-300 ring-2 ring-blue-50' : 'border-white'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <CalendarDays size={17} />
                  </span>
                  <h4 className="text-[15px] font-bold text-slate-700">{template.name}</h4>
                </div>
                <p className="text-xs text-slate-400 mt-3 leading-relaxed line-clamp-3">
                  {template.desc}
                </p>
                <p className="text-[11px] font-semibold text-slate-500 mt-3">
                  {template.tasks.length} 项任务 · {template.habits.length} 个习惯
                </p>
              </button>

              {expanded && (
                <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 flex flex-col gap-2">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    将以今天为起点创建 {taskCount} 条任务与 {template.habits.length} 个习惯，
                    已存在的内容会自动跳过。
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleApply(template)}
                      disabled={applying}
                      className="flex items-center justify-center gap-1.5 text-xs font-bold text-[var(--on-accent)] bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2 rounded-xl transition-colors"
                    >
                      {applying ? (
                        <>
                          <Loader2 size={13} className="animate-spin" /> 创建中…
                        </>
                      ) : (
                        '确认应用'
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggle(template.id)}
                      disabled={applying}
                      className="text-xs font-bold text-slate-500 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 px-4 py-2 rounded-xl transition-colors"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {result && (
        <p
          role="status"
          className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 px-3 py-2 rounded-xl"
        >
          <CheckCircle2 size={14} />
          已创建 {result.createdTasks} 条任务、{result.createdHabits} 个习惯；跳过 {result.skipped}{' '}
          条已存在的
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs font-bold text-rose-500">
          {error}
        </p>
      )}
    </section>
  );
}
