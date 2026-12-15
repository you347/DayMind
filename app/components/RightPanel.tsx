'use client';
import React, { ReactNode } from 'react';
import { CheckCircle2, Pencil, Timer, Trash2, X } from 'lucide-react';
import { isTaskOnDate, useAppStore } from '../store/useAppStore';
import { todayKey } from '../../lib/date';
import { REPEAT_LABEL } from '../../lib/repeat';

const RING_RADIUS = 52;
const RING_CIRC = 2 * Math.PI * RING_RADIUS;

/** 右栏常驻所需的最小窗口宽度（与下方 aside 的 2xl 断点一致）；点击任务的行为随它切换 */
export const DETAIL_RAIL_MIN_WIDTH = 1536;

function WidgetCard({ children }: { children: ReactNode }) {
  return (
    <div className="bg-white/50 backdrop-blur-xl border border-white/60 shadow-sm rounded-[32px] p-6 mb-6">
      {children}
    </div>
  );
}

export default function RightPanel() {
  const energy = useAppStore((state) => state.energy);
  const setEnergy = useAppStore((state) => state.setEnergy);
  const mood = useAppStore((state) => state.mood);
  const tasks = useAppStore((state) => state.tasks);
  const selectedTaskId = useAppStore((state) => state.selectedTaskId);
  const selectTask = useAppStore((state) => state.selectTask);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const openTaskEditor = useAppStore((state) => state.openTaskEditor);
  const deleteTask = useAppStore((state) => state.deleteTask);
  const startFocus = useAppStore((state) => state.startFocus);

  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? null;
  const todayTasks = tasks.filter((task) => isTaskOnDate(task, todayKey()));
  const doneCount = todayTasks.filter((task) => task.completed).length;

  return (
    // 右栏只在窗口足够宽（≥1536px）时常驻；更窄的窗口里由今日视图顶部的概览条承接能量与进度
    <aside className="hidden 2xl:block relative w-[320px] h-full shrink-0 z-20 overflow-hidden">
      <div
        inert={!!selectedTask}
        className={`absolute inset-0 transition-all duration-500 ${
          selectedTask ? 'translate-x-[120%] opacity-0' : 'translate-x-0'
        }`}
      >
        <WidgetCard>
          <h3 className="font-bold text-slate-700 mb-4">能量与情绪</h3>
          <div className="flex items-center justify-between gap-4">
            <div className="relative w-24 h-24 shrink-0">
              <svg viewBox="0 0 120 120" className="w-24 h-24 -rotate-90" aria-hidden="true">
                <circle cx="60" cy="60" r={RING_RADIUS} fill="none" stroke="var(--line)" strokeWidth="10" />
                <circle
                  cx="60"
                  cy="60"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRC}
                  strokeDashoffset={RING_CIRC * (1 - energy / 100)}
                  className="transition-[stroke-dashoffset] duration-700 ease-out"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xl font-extrabold text-[var(--ink-strong)]">
                  {energy}
                  <span className="text-xs font-bold text-slate-400">%</span>
                </span>
              </div>
            </div>
            <span className="text-xs font-bold text-slate-400 uppercase text-right">{mood}</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={energy}
            onChange={(event) => setEnergy(Number(event.target.value))}
            aria-label="能量值"
            className="w-full mt-4 cursor-pointer accent-blue-500"
          />
        </WidgetCard>

        <WidgetCard>
          <h3 className="font-bold text-slate-700 mb-4">今日进度</h3>
          <p className="text-sm text-slate-500">
            已完成 <span className="font-bold text-blue-600">{doneCount}</span> / {todayTasks.length}{' '}
            个任务
          </p>
          <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-all duration-500"
              style={{
                width: `${todayTasks.length ? (doneCount / todayTasks.length) * 100 : 0}%`,
              }}
            />
          </div>
        </WidgetCard>
      </div>

      <div
        inert={!selectedTask}
        className={`absolute inset-0 bg-white/90 backdrop-blur-2xl border border-white/60 rounded-[32px] p-6 transition-all duration-500 flex flex-col ${
          selectedTask ? 'translate-x-0' : 'translate-x-[120%]'
        }`}
      >
        <div className="flex justify-between items-center mb-8">
          <h3 className="font-bold text-slate-700">任务详情</h3>
          {selectedTask && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="编辑任务"
                onClick={() => openTaskEditor({ taskId: selectedTask.id })}
                className="p-2 bg-slate-100 rounded-full hover:bg-blue-50 hover:text-blue-600 transition-colors"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                aria-label="删除任务"
                onClick={() => {
                  if (!window.confirm(`确定删除「${selectedTask.title}」吗？`)) return;
                  void deleteTask(selectedTask.id).catch((error: unknown) => {
                    window.alert(error instanceof Error ? error.message : '删除失败');
                  });
                }}
                className="p-2 bg-slate-100 rounded-full text-rose-500 hover:bg-rose-50 transition-colors"
              >
                <Trash2 size={16} />
              </button>
              <button
                type="button"
                aria-label="关闭任务详情"
                onClick={() => selectTask(null)}
                className="p-2 bg-slate-100 rounded-full hover:bg-slate-200 transition-colors"
              >
                <X size={18} />
              </button>
            </div>
          )}
          {!selectedTask && (
            <button
              type="button"
              aria-label="关闭任务详情"
              onClick={() => selectTask(null)}
              className="p-2 bg-slate-100 rounded-full"
            >
              <X size={18} />
            </button>
          )}
        </div>
        {selectedTask && (
          <div className="space-y-6 overflow-y-auto scrollbar-hide">
            <div>
              <span className="text-xs font-bold text-blue-500">{selectedTask.time}</span>
              <h2 className="text-2xl font-bold text-[var(--ink-strong)] mt-1">{selectedTask.title}</h2>
              <p className="text-slate-500 mt-2">{selectedTask.desc}</p>
            </div>
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <dt className="text-slate-400">日期</dt>
                <dd className="font-semibold text-slate-700">{selectedTask.date || '今天'}</dd>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <dt className="text-slate-400">预计时长</dt>
                <dd className="font-semibold text-slate-700">
                  {selectedTask.estimatedMinutes
                    ? `${selectedTask.estimatedMinutes} 分钟`
                    : selectedTask.duration || '未设置'}
                </dd>
              </div>
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <dt className="text-slate-400">优先级</dt>
                <dd className="font-semibold text-slate-700">
                  {selectedTask.priority === 'high'
                    ? '重点'
                    : selectedTask.priority === 'low'
                      ? '轻松'
                      : '普通'}
                </dd>
              </div>
              {selectedTask.location && (
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-400">地点</dt>
                  <dd className="font-semibold text-slate-700">{selectedTask.location}</dd>
                </div>
              )}
              {selectedTask.repeatRule && selectedTask.repeatRule !== 'none' && (
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-400">重复</dt>
                  <dd className="font-semibold text-slate-700">
                    {REPEAT_LABEL[selectedTask.repeatRule]}（本条）
                  </dd>
                </div>
              )}
            </dl>
            <button
              type="button"
              onClick={() => startFocus({ id: selectedTask.id, title: selectedTask.title })}
              className="w-full bg-white border border-blue-100 text-blue-600 py-3.5 rounded-[20px] font-bold flex items-center justify-center gap-2 hover:bg-blue-50 transition-colors"
            >
              <Timer size={18} />
              专注 25 分钟
            </button>
            <button
              type="button"
              onClick={() => toggleTask(selectedTask.id)}
              className="w-full bg-blue-600 text-[var(--on-accent)] py-4 rounded-[20px] font-bold shadow-lg flex items-center justify-center gap-2"
            >
              <CheckCircle2 size={18} />
              {selectedTask.completed ? '标记为未完成' : '完成任务'}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
