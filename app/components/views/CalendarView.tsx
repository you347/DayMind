'use client';
import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Info, Plus } from 'lucide-react';
import { TaskData } from '../../types';
import { dateKeyOf, todayKey } from '../../../lib/date';
import { useAppStore } from '../../store/useAppStore';

interface CalendarViewProps {
  tasks?: TaskData[];
  onToggleTask?: (id: string) => void;
}

const DAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export default function CalendarView({ tasks = [], onToggleTask }: CalendarViewProps) {
  const [monthOffset, setMonthOffset] = useState(0);
  const openTaskEditor = useAppStore((state) => state.openTaskEditor);

  const now = useMemo(() => new Date(), []);
  const today = todayKey();
  const todayDate = now.getDate();

  const viewDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const year = viewDate.getFullYear();
  const monthIndex = viewDate.getMonth();
  const monthLabel = `${year} 年 ${monthIndex + 1} 月`;

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  // 当月 1 号是周几，决定日历首行的留白
  const leadingBlanks = new Date(year, monthIndex, 1).getDay();

  // 按任务日期分组；旧数据没有 date 时归入今天
  const tasksByDate = useMemo(() => {
    const fallback = todayKey();
    const grouped: Record<string, TaskData[]> = {};
    for (const task of tasks) {
      const key = task.date || fallback;
      (grouped[key] ??= []).push(task);
    }
    return grouped;
  }, [tasks]);

  const todayTasks = tasksByDate[today] ?? [];

  return (
    <div className="flex h-full animate-in fade-in slide-in-from-right-4 duration-700">
      <div className="flex-1 p-8 overflow-y-auto scrollbar-hide">
        <header className="flex justify-between items-center mb-10">
          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label="上个月"
              onClick={() => setMonthOffset((offset) => offset - 1)}
              className="p-2 rounded-xl bg-white/70 border border-white text-slate-400 hover:text-blue-500 transition-colors"
            >
              <ChevronLeft size={18} />
            </button>
            <div>
              <h2 className="text-3xl font-extrabold text-slate-800">{monthLabel}</h2>
              <p className="text-slate-500 text-sm mt-1 font-medium">
                按日期查看你已生成的所有计划
              </p>
            </div>
            <button
              type="button"
              aria-label="下个月"
              onClick={() => setMonthOffset((offset) => offset + 1)}
              className="p-2 rounded-xl bg-white/70 border border-white text-slate-400 hover:text-blue-500 transition-colors"
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="flex bg-slate-100/80 backdrop-blur-md p-1 rounded-xl border border-white">
            <button type="button" className="px-4 py-1.5 text-xs font-bold text-slate-400">
              周
            </button>
            <button
              type="button"
              className="px-4 py-1.5 text-xs font-bold bg-white shadow-sm rounded-lg text-blue-600"
            >
              月
            </button>
          </div>
        </header>

        <div className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[40px] p-8 shadow-sm">
          <div className="grid grid-cols-7 gap-4 mb-4">
            {DAY_LABELS.map((label) => (
              <div
                key={label}
                className="text-center text-[10px] font-black text-slate-400 tracking-widest"
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 auto-rows-[120px] gap-2">
            {Array.from({ length: leadingBlanks }, (_, index) => (
              <div key={`blank-${index}`} aria-hidden="true" />
            ))}

            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const key = dateKeyOf(year, monthIndex, day);
              const isToday = key === today;
              const dayTasks = tasksByDate[key] ?? [];

              return (
                <div
                  key={key}
                  className={`relative p-3 rounded-[24px] border border-transparent hover:border-blue-200 transition-all cursor-pointer group overflow-hidden ${
                    isToday ? 'bg-white shadow-md ring-1 ring-blue-500/10' : ''
                  }`}
                >
                  <span
                    className={`text-sm font-bold ${
                      isToday ? 'text-blue-600' : 'text-slate-400'
                    }`}
                  >
                    {day}
                  </span>

                  <div className="mt-2 space-y-1">
                    {dayTasks.slice(0, 3).map((task) => (
                      <button
                        type="button"
                        key={task.id}
                        title={`编辑：${task.title}`}
                        onClick={() => openTaskEditor({ taskId: task.id })}
                        className={`block w-full text-left text-[9px] font-bold p-1 px-2 rounded-lg truncate transition-opacity hover:opacity-80 ${
                          task.completed
                            ? 'bg-green-50 text-green-500 opacity-60'
                            : 'bg-blue-50 text-blue-500'
                        }`}
                      >
                        {task.title}
                      </button>
                    ))}
                    {dayTasks.length > 3 && (
                      <div className="text-[9px] font-bold text-slate-400 pl-1">
                        +{dayTasks.length - 3} more
                      </div>
                    )}
                  </div>

                  {isToday && (
                    <div className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-1 bg-blue-500 rounded-b-full" />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => openTaskEditor({ defaultDate: today })}
          className="mt-8 bg-blue-500 hover:bg-blue-600 text-white font-bold py-3 px-8 rounded-2xl flex items-center gap-2 transition-all shadow-lg shadow-blue-200"
        >
          <Plus size={18} />
          <span>New Event</span>
        </button>
      </div>

      <aside className="hidden xl:flex w-[320px] bg-slate-50/50 backdrop-blur-xl border-l border-white/50 p-6 flex-col gap-6 overflow-y-auto scrollbar-hide">
        <div>
          <h3 className="text-xl font-black text-slate-800">
            {todayDate} 日 · 今天
          </h3>
          <p className="text-xs text-slate-400 font-bold uppercase mt-1">
            {todayTasks.length} events today
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-blue-50 shadow-sm relative overflow-hidden group">
          <div className="flex gap-3 relative z-10">
            <div className="shrink-0 w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center text-white">
              <Info size={16} />
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed italic">
              {todayTasks.length > 0
                ? 'Your AI plan is ready. Focus on one task at a time and remember to take breaks.'
                : 'No tasks for today yet. Try chatting with DayMind to generate a smart schedule.'}
            </p>
          </div>
          <div className="absolute top-0 right-0 w-24 h-24 bg-blue-50 rounded-full -mr-10 -mt-10 group-hover:scale-110 transition-transform" />
        </div>

        <div className="space-y-0">
          {todayTasks.length > 0 ? (
            todayTasks.map((task, index) => (
              <div key={task.id} className="flex gap-4">
                <div className="flex flex-col items-center">
                  <div
                    className={`w-2 h-2 rounded-full ${
                      task.completed ? 'bg-green-500' : 'bg-blue-500'
                    }`}
                  />
                  {index !== todayTasks.length - 1 && (
                    <div className="w-[2px] h-full bg-slate-100 min-h-[40px]" />
                  )}
                </div>
                <div className="pb-4 w-full">
                  <p
                    className={`text-[10px] font-black uppercase tracking-tighter ${
                      task.completed ? 'text-green-500' : 'text-blue-500'
                    }`}
                  >
                    {task.time} {task.duration && `(${task.duration})`}
                  </p>
                  <div
                    className={`mt-2 p-4 bg-white rounded-2xl border shadow-sm transition-all ${
                      task.completed ? 'border-green-100 opacity-60' : 'border-slate-100'
                    }`}
                  >
                    <p
                      className={`text-sm font-bold ${
                        task.completed ? 'text-slate-400 line-through' : 'text-slate-700'
                      }`}
                    >
                      {task.title}
                    </p>
                    <p className="text-[10px] text-slate-400 mt-1">{task.desc}</p>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="text-center py-8 text-slate-400 text-sm">No schedule for today.</div>
          )}
        </div>

        <div className="mt-auto bg-white/40 rounded-[32px] p-6 border border-white">
          <div className="flex justify-between items-center mb-4">
            <h4 className="font-bold text-slate-700 text-sm">To-Do Today</h4>
            <button
              type="button"
              aria-label="新建今日任务"
              onClick={() => openTaskEditor({ defaultDate: today })}
              className="p-1 rounded-lg text-blue-500 hover:bg-blue-50 transition-colors"
            >
              <Plus size={14} />
            </button>
          </div>
          <ul className="space-y-3">
            {todayTasks.length > 0 ? (
              todayTasks.map((task) => (
                <TodoItem
                  key={task.id}
                  label={task.title}
                  checked={task.completed}
                  onToggle={onToggleTask ? () => onToggleTask(task.id) : undefined}
                />
              ))
            ) : (
              <li className="text-xs text-slate-400">Empty list</li>
            )}
          </ul>
        </div>
      </aside>
    </div>
  );
}

function TodoItem({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle?: () => void;
}) {
  const content = (
    <>
      <div
        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all shrink-0 ${
          checked
            ? 'bg-blue-500 border-blue-500 text-white'
            : 'border-slate-200 group-hover:border-blue-300'
        }`}
      >
        {checked && <CheckCircle2 size={12} />}
      </div>
      <span
        className={`text-xs font-medium truncate ${
          checked ? 'text-slate-400 line-through' : 'text-slate-600'
        }`}
      >
        {label}
      </span>
    </>
  );

  if (!onToggle) {
    return <li className="flex items-center gap-3">{content}</li>;
  }

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center gap-3 group text-left cursor-pointer"
      >
        {content}
      </button>
    </li>
  );
}
