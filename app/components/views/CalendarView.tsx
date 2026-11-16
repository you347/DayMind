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
  /** 展开某一天的完整任务列表（每天只显示前 3 条，其余此前不可达） */
  const [openDay, setOpenDay] = useState<string | null>(null);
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
      <div className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8 overflow-y-auto scrollbar-hide">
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
          <span className="bg-slate-100/80 backdrop-blur-md px-4 py-1.5 rounded-xl border border-white text-xs font-bold text-blue-600">
            月视图
          </span>
        </header>

        <div className="min-w-0 bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] sm:rounded-[40px] p-3 sm:p-6 lg:p-8 shadow-sm">
          <div className="grid grid-cols-7 gap-1 sm:gap-4 mb-4">
            {DAY_LABELS.map((label) => (
              <div
                key={label}
                className="text-center text-[10px] font-black text-slate-400 tracking-widest"
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 auto-rows-[144px] gap-1 sm:gap-2">
            {Array.from({ length: leadingBlanks }, (_, index) => (
              <div key={`blank-${index}`} aria-hidden="true" />
            ))}

            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const key = dateKeyOf(year, monthIndex, day);
              const isToday = key === today;
              const dayTasks = tasksByDate[key] ?? [];
              const isRightEdge = (leadingBlanks + index) % 7 >= 5;
              const placeDetailsAbove = leadingBlanks + index >= 28;

              return (
                <div
                  key={key}
                  className={`relative min-w-0 p-2 sm:p-3 rounded-[24px] border border-transparent transition-all ${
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

                  <div className="mt-2 min-w-0 space-y-1">
                    {dayTasks.slice(0, 3).map((task) => (
                      <button
                        type="button"
                        key={task.id}
                        aria-label={`编辑任务：${task.title}，${task.time}`}
                        onClick={() => openTaskEditor({ taskId: task.id })}
                        className={`group/task relative flex h-5 w-full min-w-0 items-center rounded-md px-1.5 text-left text-[10px] font-bold leading-4 transition-colors hover:z-50 focus-visible:z-50 ${
                          task.completed
                            ? 'bg-green-50 text-green-600 hover:bg-green-100'
                            : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
                        }`}
                      >
                        <span
                          className={`min-w-0 flex-1 truncate ${
                            task.completed ? 'line-through' : ''
                          }`}
                        >
                          {task.title}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none invisible absolute ${
                            isRightEdge ? 'right-0' : 'left-0'
                          } ${
                            placeDetailsAbove
                              ? 'bottom-[calc(100%+6px)]'
                              : 'top-[calc(100%+6px)]'
                          } z-50 block w-56 rounded-2xl border border-slate-100 bg-white p-3 text-left font-medium normal-case shadow-xl shadow-slate-200/60 opacity-0 transition-opacity duration-150 group-hover/task:visible group-hover/task:opacity-100 group-focus-visible/task:visible group-focus-visible/task:opacity-100`}
                        >
                          <span className="block whitespace-normal break-words text-sm font-bold leading-5 text-slate-800">
                            {task.title}
                          </span>
                          <span className="mt-1 block text-[11px] font-bold text-blue-500 tabular-nums">
                            {task.time}
                            {task.duration ? ` · ${task.duration}` : ''}
                            {task.completed ? ' · 已完成' : ''}
                          </span>
                          {task.desc && (
                            <span className="mt-1.5 block whitespace-normal break-words text-xs font-normal leading-5 text-slate-500">
                              {task.desc}
                            </span>
                          )}
                          {task.location && (
                            <span className="mt-1 block whitespace-normal break-words text-[11px] font-normal text-slate-400">
                              地点：{task.location}
                            </span>
                          )}
                        </span>
                      </button>
                    ))}
                    {dayTasks.length > 3 && (
                      <button
                        type="button"
                        aria-expanded={openDay === key}
                        aria-label={`展开 ${day} 日其余 ${dayTasks.length - 3} 个任务`}
                        onClick={() => setOpenDay(openDay === key ? null : key)}
                        className="flex h-5 w-full items-center whitespace-nowrap rounded text-left pl-1 text-[10px] font-bold text-slate-500 hover:text-blue-600"
                      >
                        +{dayTasks.length - 3} 项
                      </button>
                    )}
                  </div>

                  {openDay === key && (
                    <div
                      className={`absolute ${isRightEdge ? 'right-2' : 'left-2'} ${
                        placeDetailsAbove ? 'bottom-full mb-1' : 'top-full -mt-1'
                      } z-40 w-64 max-w-[calc(100vw-2rem)] bg-white rounded-xl border border-slate-100 shadow-xl p-1.5 max-h-48 overflow-y-auto space-y-1`}
                    >
                      {dayTasks.map((task) => (
                        <button
                          type="button"
                          key={task.id}
                          title={`${task.time} ${task.title}${task.desc ? `\n${task.desc}` : ''}`}
                          onClick={() => {
                            setOpenDay(null);
                            openTaskEditor({ taskId: task.id });
                          }}
                          className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] font-bold transition-colors hover:bg-blue-50 ${
                            task.completed ? 'text-slate-400' : 'text-slate-600'
                          }`}
                        >
                          <span className="shrink-0 text-slate-400 tabular-nums">{task.time}</span>
                          <span className={`min-w-0 flex-1 truncate ${task.completed ? 'line-through' : ''}`}>
                            {task.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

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
          <span>新建任务</span>
        </button>
      </div>

      <aside className="hidden xl:flex w-[320px] bg-slate-50/50 backdrop-blur-xl border-l border-white/50 p-6 flex-col gap-6 overflow-y-auto scrollbar-hide">
        <div>
          <h3 className="text-xl font-black text-slate-800">
            {todayDate} 日 · 今天
          </h3>
          <p className="text-xs text-slate-500 font-bold uppercase mt-1">
            今天 {todayTasks.length} 个任务
          </p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-blue-50 shadow-sm relative overflow-hidden group">
          <div className="flex gap-3 relative z-10">
            <div className="shrink-0 w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center text-white">
              <Info size={16} />
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed italic">
              {todayTasks.length > 0
                ? '今日计划已就绪，一次只专注一件事，别忘了中途休息。'
                : '今天还没有安排，可以和 DayMind 聊聊，让它帮你排一份计划。'}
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
            <div className="text-center py-8 text-slate-500 text-sm">今天还没有安排。</div>
          )}
        </div>

        <div className="mt-auto bg-white/40 rounded-[32px] p-6 border border-white">
          <div className="flex justify-between items-center mb-4">
            <h4 className="font-bold text-slate-700 text-sm">今日待办</h4>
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
              <li className="text-xs text-slate-500">暂无可勾选任务</li>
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
