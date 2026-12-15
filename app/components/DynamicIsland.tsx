'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Unlock, UserRound } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAppStore } from '../store/useAppStore';
import { fetchHabits, toggleHabitCheck } from '../../lib/api';
import { shiftDateKey, toDateKey } from '../../lib/date';
import type { HabitData, WeatherSummary } from '../types';
import { NotificationBell } from '@/components/motion/notification-bell';
import { EASE_OUT } from '@/lib/ease';
import { cn } from '@/lib/utils';
import { WEATHER_TTL_MS, weatherRequestKey } from '../store/slices/weatherSlice';
import { IslandExpandedBody } from './island/IslandExpandedBody';
import { IslandHoverBody } from './island/IslandHoverBody';
import { IslandPanelBody, type IslandPanelActions } from './island/IslandPanelBody';
import { IslandSlot } from './island/IslandSlot';
import { IslandTopRow } from './island/IslandTopRow';
import {
  ISLAND_INK,
  ISLAND_RADIUS,
  ISLAND_SHELL_SPRING,
  islandShellShadow,
} from './island/islandTheme';
import {
  ISLAND_LADDER,
  ISLAND_STATES,
  activityFor,
  countPending,
  escapeTarget,
  findNextTask,
  formatCountdown,
  isDueSoon,
  isHabitChecked,
  minutesOfDay,
  msToNextMinute,
  nextSlotTime,
  recentKeys,
  taskProgress,
  timeToMinutes,
  todayTasksOf,
  weekCompletion,
  type IslandState,
} from './islandUtils';

const LOCK_KEY = 'daymind-island-lock';
const OFFSET_KEY = 'daymind-island-offset';
/** 习惯数据缓存 60s，避免每次展开都请求 */
const HABIT_TTL_MS = 60_000;
/** 拖拽偏移距视口边缘至少留出的距离 */
const DRAG_EDGE_MARGIN = 12;
/** 首次出现时从一个 iPhone 胶囊大小舒展开来 */
const BLOOM_WIDTH = 126;
/** 进入面板后，顶栏右端的铃铛与锁定晚于形变出现 */
const CONTROLS_DELAY_MS = 320;
/** 悬停期间每隔这么久向桌面壳核对一次光标位置（见「悬停时定期核对光标」） */
const HOVER_CURSOR_POLL_MS = 250;

/** Electron preload 暴露的门面；浏览器里为 undefined，组件退化为纯页面内的岛 */
interface IslandBridge {
  resize: (state: string) => Promise<{ width: number; height: number } | null>;
  passthrough: (enabled: boolean) => void;
  /** 开始拖动：按住点在窗口内的位置。之后窗口由主进程跟随系统光标，页面不再上报位移 */
  dragStart: (x: number, y: number) => void;
  /** 拖动中每收到一次指针移动就调用一次：请桌面壳立刻把窗口对齐到系统光标 */
  dragPulse: () => void;
  dragEnd: () => void;
  /** 系统光标此刻是否落在窗口内的这块区域上 */
  cursorOver: (rect: { x: number; y: number; width: number; height: number }) => Promise<boolean>;
  openApp: () => void;
  onStateChange: (cb: (state: string) => void) => () => void;
}

declare global {
  interface Window {
    island?: IslandBridge;
    /** 冒烟测试钩子：桌面壳用 executeJavaScript 切状态 */
    __daymindIslandGo?: (state: string) => void;
  }
}

function readLock(): boolean {
  try {
    return localStorage.getItem(LOCK_KEY) === '1';
  } catch {
    return false;
  }
}

function readOffset(): number {
  try {
    const raw = Number(localStorage.getItem(OFFSET_KEY));
    return Number.isFinite(raw) ? raw : 0;
  } catch {
    return 0;
  }
}

function clampOffset(value: number): number {
  const half = Math.max(0, window.innerWidth / 2 - ISLAND_STATES.idle.width / 2 - DRAG_EDGE_MARGIN);
  return Math.max(-half, Math.min(half, value));
}

/** 桌面壳里尚未登录时，整座岛只显示这一条：提示与「登录」入口 */
function LoggedOutBar({ onLogin }: { onLogin: () => void }) {
  return (
    <div className="flex h-full items-center gap-2.5 pl-4 pr-2.5">
      <span
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full"
        style={{ background: '#FFD60A', color: '#0b0b0f' }}
      >
        <UserRound size={14} strokeWidth={2.5} />
      </span>
      <span className="min-w-0 truncate text-[13px] font-medium text-white/90">未登录 DayMind</span>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onLogin();
        }}
        className="ml-auto shrink-0 rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-[#0b0b0f] transition-colors hover:bg-[#e4e4e7]"
      >
        登录
      </button>
    </div>
  );
}

/**
 * DayMind 灵动岛。
 *
 * 外观向 iPhone 的灵动岛看齐：纯黑不透明的壳体、固定不变的圆角、
 * 文字够大够重，颜色只留给正在进行的事项。四种状态共用同一条顶栏
 * （时钟 · 进行中的事项 · 天气），其余内容从顶栏下方展开，
 * 所以岛在状态之间形变时时钟和天气一直都在。
 *
 * 形变由一条弹簧驱动岛体自身的宽高。桌面悬浮窗的窗口必须比岛体大一点才能画下投影，
 * 而窗口又不能比岛体大太多（窗口范围内的点击不会落到下面的应用上），所以窗口这样跟随：
 * 岛要变大时窗口先一步变大，岛在窗口里舒展；岛要缩小时先收缩，收到位后窗口再贴合。
 *
 * 其余能力：Esc 逐级回退、点击外部收起、拖动并记忆位置（桌面壳里拖的是真实窗口）、状态锁定、
 * 专注倒计时联动、到点高亮、快捷添加与习惯打卡、通知列表。
 */
export default function DynamicIsland({ desktop = false }: { desktop?: boolean }) {
  const tasks = useAppStore((state) => state.tasks);
  const notifications = useAppStore((state) => state.notifications);
  const dismissNotification = useAppStore((state) => state.dismissNotification);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const addTask = useAppStore((state) => state.addTask);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const focus = useAppStore((state) => state.focus);
  const startFocus = useAppStore((state) => state.startFocus);
  const stopFocus = useAppStore((state) => state.stopFocus);
  const account = useAppStore((state) => state.account);
  const ready = useAppStore((state) => state.ready);
  const city = useAppStore((state) => state.preferences.city);
  const latitude = useAppStore((state) => state.preferences.latitude);
  const longitude = useAppStore((state) => state.preferences.longitude);
  const weather = useAppStore((state) => state.weather);
  const loadWeather = useAppStore((state) => state.loadWeather);

  const [state, setState] = useState<IslandState>('idle');
  const [locked, setLocked] = useState(false);
  const [offsetX, setOffsetX] = useState(0);
  const [now, setNow] = useState<Date | null>(null);
  const [dragging, setDragging] = useState(false);
  const [habits, setHabits] = useState<HabitData[]>([]);
  const [habitsLoadedAt, setHabitsLoadedAt] = useState(0);
  const [habitBusy, setHabitBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [centerOpen, setCenterOpen] = useState(false);
  const [focusQuickAdd, setFocusQuickAdd] = useState(false);
  /** 面板顶栏右端的铃铛与锁定：等岛舒展开之后再出现，免得一进面板就挤在小小的胶囊里 */
  const [controlsShown, setControlsShown] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const islandRef = useRef<HTMLElement | null>(null);
  const enterTimer = useRef<number | null>(null);
  const leaveTimer = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; baseOffset: number; moved: boolean } | null>(null);
  /** 记住上次打开到的层级：收起后再点，直接回到面板而不是重新从展开开始 */
  const lastOpenRef = useRef<IslandState>('expanded');
  /** 桌面壳的窗口当前停在阶梯上的哪一档（见下方窗口跟随的说明） */
  const windowStateRef = useRef<IslandState | null>(null);
  const centerOpenRef = useRef(false);
  const reduce = useReducedMotion();

  const meta = ISLAND_STATES[state];

  const clearEnterTimer = useCallback(() => {
    if (enterTimer.current) {
      window.clearTimeout(enterTimer.current);
      enterTimer.current = null;
    }
  }, []);

  // 客户端挂载后再读本地偏好：放到下一帧，避免 SSR 水合不一致与同步 setState
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setLocked(readLock());
      setOffsetX(readOffset());
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  /**
   * 时钟：专注进行中每秒刷新（倒计时要用），其余时间对齐到整分刷新，
   * 平时每分钟只渲染一次。首次取时放到宏任务里，不在 effect 体内同步 setState。
   */
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, focus ? 1000 : msToNextMinute(new Date()));
    };
    timer = window.setTimeout(tick, 0);
    return () => window.clearTimeout(timer);
  }, [focus]);

  // 锁定时窗口尺寸保持不变，仅切换图标状态
  const go = useCallback(
    (next: IslandState) => {
      if (next === 'expanded' || next === 'panel') lastOpenRef.current = next;
      setState((current) => {
        if (locked && next !== current) return current;
        return next;
      });
    },
    [locked],
  );

  // ── 桌面壳模式（Electron 悬浮窗）──────────────────────────────────
  /**
   * 向桌面壳核对：系统光标此刻是否真的停在岛体上。
   * 待机时窗口是鼠标穿透的，页面里的进入、离开事件不能反映指针的真实位置，只有这个核对结果可信；
   * 浏览器里没有桌面壳，返回 null 表示无法核对。
   */
  const cursorOnIsland = useCallback(async (): Promise<boolean | null> => {
    if (!desktop || !window.island) return null;
    const rect = islandRef.current?.getBoundingClientRect();
    if (!rect) return false;
    // 核对本身失败（例如窗口正在关闭）按「无法核对」处理，不留未处理的错误
    return window.island
      .cursorOver({ x: rect.left, y: rect.top, width: rect.width, height: rect.height })
      .catch(() => null);
  }, [desktop]);

  /** 延时一点再唤醒悬停；到时候先核对光标确实停在岛上，鼠标快速掠过时岛就不会闪一下 */
  const scheduleHover = useCallback(() => {
    clearEnterTimer();
    enterTimer.current = window.setTimeout(() => {
      enterTimer.current = null;
      void cursorOnIsland().then((over) => {
        if (over === false) return;
        // 核对是异步的：期间岛可能已经被别的事情打开，这时只做「待机 → 悬停」，不覆盖更新的状态
        setState((current) => (current === 'idle' && !locked ? 'hover' : current));
      });
    }, ISLAND_STATES.idle.enterDelay);
  }, [clearEnterTimer, cursorOnIsland, locked]);

  /**
   * 悬停时指针离开了岛体：延时一点再回落，到时候先核对光标确实已经离开。
   * 待机转悬停的那一瞬间页面可能收到一个并不可信的「离开」，不核对的话岛会刚展开就收起。
   */
  const scheduleCollapse = useCallback(() => {
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      leaveTimer.current = null;
      void cursorOnIsland().then((over) => {
        if (over !== true) go('idle');
      });
    }, ISLAND_STATES.hover.leaveDelay);
  }, [cursorOnIsland, go]);

  /**
   * 悬停时定期向桌面壳核对光标位置。鼠标一步就移出窗口时（快速甩开），系统偶尔不会通知页面
   * 「指针已经离开」，只靠离开事件的话岛会一直停在悬停。这里兜底：发现光标已经不在岛上，就按离开处理。
   */
  useEffect(() => {
    if (!desktop || state !== 'hover' || dragging || locked) return;
    const timer = window.setInterval(() => {
      void cursorOnIsland().then((over) => {
        // 已经有一个「离开」在等延时了就不再重新计时，免得越等越久
        if (over === false && !leaveTimer.current) scheduleCollapse();
      });
    }, HOVER_CURSOR_POLL_MS);
    return () => window.clearInterval(timer);
  }, [desktop, state, dragging, locked, cursorOnIsland, scheduleCollapse]);

  const authedForWindow = ready ? account !== null : null;
  /** 桌面壳里处于未登录状态：此时加密轮询，用户在主窗口登录后岛才能尽快自己恢复 */
  const waitingForLogin = desktop && authedForWindow === false;

  // 未登录时强制回到 idle，保证「登录」按钮始终可见可点（渲染期调整）
  if (desktop && authedForWindow === false && state !== 'idle') {
    setState('idle');
  }

  /**
   * 窗口跟随（只在桌面壳里生效）。首次挂载时窗口与渲染层对齐一次；
   * 之后岛要变大时窗口先一步到位，缩小时留给岛体收缩完成后再贴合。
   * idle 时鼠标穿透，点击落到岛下面的应用上。
   */
  useEffect(() => {
    if (!desktop) return;
    const synced = windowStateRef.current;
    if (synced === null || ISLAND_LADDER.indexOf(state) > ISLAND_LADDER.indexOf(synced)) {
      windowStateRef.current = state;
      void window.island?.resize(state);
    }
    window.island?.passthrough(state === 'idle' && authedForWindow !== false);
  }, [desktop, state, authedForWindow]);

  /** 岛体的形变结束后，让窗口贴合到岛体的实际大小 */
  const handleShellSettled = useCallback(() => {
    if (!desktop || windowStateRef.current === state) return;
    windowStateRef.current = state;
    void window.island?.resize(state);
  }, [desktop, state]);

  /**
   * 岛所在的页面没有 AppShell，快照要由岛自己拉取：
   * 桌面壳常驻，每 30 秒轮询一次，未登录时缩短为 5 秒；浏览器直接打开 /island 调试时挂载拉取一次即可。
   */
  useEffect(() => {
    const kick = window.setTimeout(() => void useAppStore.getState().bootstrap(), 0);
    const poll = desktop
      ? window.setInterval(() => void useAppStore.getState().bootstrap(), waitingForLogin ? 5_000 : 30_000)
      : null;
    return () => {
      window.clearTimeout(kick);
      if (poll !== null) window.clearInterval(poll);
    };
  }, [desktop, waitingForLogin]);

  /**
   * 天气：全应用共用 store 里的一份。挂载后拉取一次，之后与服务端缓存同频（10 分钟）刷新；
   * 城市或坐标变化时立即重拉。岛上不尝试浏览器定位——桌面壳与 CSP 都不允许。
   */
  const coords = latitude != null && longitude != null ? { latitude, longitude } : null;
  const weatherKey = weatherRequestKey(city, coords);
  const canLoadWeather = !desktop || account !== null;

  useEffect(() => {
    if (!canLoadWeather) return;
    const kick = window.setTimeout(() => void loadWeather(), 0);
    const interval = window.setInterval(() => void loadWeather(), WEATHER_TTL_MS);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(interval);
    };
  }, [canLoadWeather, loadWeather, weatherKey]);

  // 只采用与当前定位匹配的结果：切换城市后，旧地点的天气不会闪现
  const weatherSummary: WeatherSummary | null =
    weather?.key === weatherKey && weather.summary.available ? weather.summary : null;

  // 穿透态收不到 pointerenter，只能靠 forward 过来的 mousemove 唤醒悬停
  useEffect(() => {
    if (!desktop) return;
    const onMove = (event: MouseEvent) => {
      if (state !== 'idle' || locked) return;
      // 窗口比岛体大一圈，指针落在透明的留白里不算悬停在岛上
      const target = event.target as Node | null;
      if (!target || !islandRef.current?.contains(target)) {
        // 指针移到了窗口的透明留白里：不在岛上，取消唤醒
        clearEnterTimer();
        return;
      }
      if (!enterTimer.current) scheduleHover();
    };
    const onLeave = () => {
      if (state !== 'hover' || dragging) return;
      scheduleCollapse();
    };
    window.addEventListener('mousemove', onMove);
    document.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseleave', onLeave);
    };
  }, [desktop, state, locked, dragging, clearEnterTimer, scheduleHover, scheduleCollapse]);

  // 主进程在显示器/缩放变化时要求回到 idle
  useEffect(() => {
    if (!desktop) return;
    const off = window.island?.onStateChange((next) => {
      if (next === 'idle') go('idle');
    });
    return () => off?.();
  }, [desktop, go]);

  // 冒烟钩子：桌面壳用 executeJavaScript 切状态截图
  useEffect(() => {
    if (!desktop) return;
    window.__daymindIslandGo = (next) => {
      if (next === 'idle' || next === 'hover' || next === 'expanded' || next === 'panel') {
        go(next);
      }
    };
    return () => {
      delete window.__daymindIslandGo;
    };
  }, [desktop, go]);

  // 离开面板时收掉只属于面板的东西：通知列表、快速添加框的聚焦请求（渲染期调整，
  // 与上面「未登录回到 idle」的做法一致，不多渲染一轮）
  if (state !== 'panel') {
    if (centerOpen) setCenterOpen(false);
    if (focusQuickAdd) setFocusQuickAdd(false);
    if (controlsShown) setControlsShown(false);
  }

  useEffect(() => {
    if (state !== 'panel') return;
    const timer = window.setTimeout(() => setControlsShown(true), reduce ? 0 : CONTROLS_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [state, reduce]);

  useEffect(() => {
    centerOpenRef.current = centerOpen;
  }, [centerOpen]);

  const closeCenter = useCallback(() => setCenterOpen(false), []);

  const handlePointerEnter = () => {
    if (locked || dragging) return;
    if (leaveTimer.current) {
      window.clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    if (state !== 'idle') return;
    scheduleHover();
  };

  const handlePointerLeave = () => {
    if (locked || dragging) return;
    // 待机时桌面壳把鼠标事件转发给页面，转发来的「离开」并不可信：光标还停在岛上时也会一连串地收到。
    // 所以这时不取消唤醒，光标是否真的离开，等延时到了再向桌面壳核对（见 scheduleHover）。
    if (!(desktop && state === 'idle')) clearEnterTimer();
    // 只有 hover 随鼠标离开回落；expanded/panel 是用户主动点开的，
    // 必须由 Esc / 点击外部 / 「收起」结束——否则输入时鼠标一动就闪回收起态。
    if (state !== 'hover') return;
    scheduleCollapse();
  };

  // Esc 逐级回退；点击岛外收起
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || locked) return;
      // 通知列表展开时，Esc 只关掉通知列表（由通知中心自己处理），岛保持面板状态
      if (centerOpenRef.current) return;
      setState((current) => (current === 'idle' ? current : escapeTarget(current)));
    };
    const onPointerDown = (event: PointerEvent) => {
      if (locked) return;
      const target = event.target as Node | null;
      if (target && islandRef.current?.contains(target)) return;
      setState('idle');
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [locked]);

  // 窗口尺寸变化时把拖拽偏移拉回可视范围
  useEffect(() => {
    const onResize = () => setOffsetX((value) => clampOffset(value));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const loadHabits = useCallback(
    async (force = false) => {
      if (!force && Date.now() - habitsLoadedAt < HABIT_TTL_MS) return;
      try {
        const rows = await fetchHabits();
        setHabits(rows);
        setHabitsLoadedAt(Date.now());
      } catch {
        // 习惯是增强信息，拉取失败不打断岛的使用
      }
    },
    [habitsLoadedAt],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void loadHabits(), 0);
    return () => window.clearTimeout(timer);
  }, [loadHabits]);

  useEffect(() => {
    if (state !== 'expanded' && state !== 'panel') return;
    const timer = window.setTimeout(() => void loadHabits(), 0);
    return () => window.clearTimeout(timer);
  }, [state, loadHabits]);

  // 拖拽：页面内版本只动水平方向并记忆位置；桌面壳里拖的是真实窗口
  const handlePointerDown = (event: React.PointerEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea')) return;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      baseOffset: offsetX,
      moved: false,
    };
    setDragging(true);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (desktop) {
      if (drag.moved) {
        // 已经开始拖动：位置由桌面壳决定，这里只提醒它立刻对齐一次
        window.island?.dragPulse();
        return;
      }
      if (Math.abs(event.clientX - drag.startX) + Math.abs(event.clientY - drag.startY) <= 3) return;
      drag.moved = true;
      // 只把按住点告诉桌面壳，之后窗口由它跟着系统光标走。这里不上报逐次位移：
      // 页面里的指针坐标是相对窗口的，窗口一动坐标就跟着变，按它累加会让窗口来回拉扯、剧烈抖动。
      window.island?.dragStart(drag.startX, drag.startY);
      return;
    }
    const delta = event.clientX - drag.startX;
    if (Math.abs(delta) > 3) drag.moved = true;
    setOffsetX(clampOffset(drag.baseOffset + delta));
  };

  const openFromPill = () => {
    // 有未读提醒时直接进面板：那里有提醒的全文与「知道了」
    go(notifications.length > 0 ? 'panel' : lastOpenRef.current);
  };

  const handlePointerUp = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    if (!drag) return;

    if (!drag.moved) {
      // 未发生位移 → 视为点击：idle/hover 直接展开，避免依赖 click 命中目标。
      // 必须先取消待触发的 hover 定时器，否则它会在展开后把状态降回 hover。
      clearEnterTimer();
      if (leaveTimer.current) {
        window.clearTimeout(leaveTimer.current);
        leaveTimer.current = null;
      }
      if (state === 'idle' || state === 'hover') openFromPill();
      return;
    }

    if (desktop) {
      window.island?.dragEnd();
      return;
    }

    try {
      localStorage.setItem(
        OFFSET_KEY,
        String(clampOffset(drag.baseOffset + (event.clientX - drag.startX))),
      );
    } catch {
      // 存储失败只影响下次位置，不影响使用
    }
  };

  /** 没等到松开就失去了指针捕获（例如被别的窗口抢走）：按松开处理，免得桌面壳的窗口一直跟着光标 */
  const handleLostPointerCapture = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setDragging(false);
    if (drag.moved && desktop) window.island?.dragEnd();
  };

  const toggleLock = () => {
    const next = !locked;
    setLocked(next);
    try {
      localStorage.setItem(LOCK_KEY, next ? '1' : '0');
    } catch {
      // 忽略存储失败
    }
    if (!next) setState('idle');
  };

  /**
   * 「今天」跟着时钟走，而不是挂载时定死：桌面悬浮窗常驻数天，
   * 跨过零点后必须自动切到新的一天，否则会一直显示前一天的任务。
   * 首帧之前 now 为空，此时不计算任何日期相关的内容。
   */
  const today = now ? toDateKey(now) : '';
  const tomorrow = today ? shiftDateKey(today, 1) : '';
  const nowMinutes = now ? minutesOfDay(now) : 0;
  const todayTasks = useMemo(() => (today ? todayTasksOf(tasks, today) : []), [tasks, today]);
  const nextTask = useMemo(() => findNextTask(todayTasks, nowMinutes), [todayTasks, nowMinutes]);
  const progress = taskProgress(todayTasks);
  const pending = countPending(todayTasks);
  const dueTask = useMemo(
    () =>
      now
        ? (todayTasks.find((task) => !task.completed && isDueSoon(task.reminderAt, now)) ?? null)
        : null,
    [todayTasks, now],
  );
  const uncheckedHabits = habits.filter((habit) => !isHabitChecked(habit, today));
  const notification = notifications[0] ?? null;

  const focusRemaining = focus && now ? Math.max(0, focus.endsAt - now.getTime()) : 0;
  const focusClock = `${String(Math.floor(focusRemaining / 60_000)).padStart(2, '0')}:${String(
    Math.floor((focusRemaining % 60_000) / 1000),
  ).padStart(2, '0')}`;
  /** 专注剩余时间的比例，画成圆环 */
  const focusRatio = focus ? Math.min(1, Math.max(0, focusRemaining / Math.max(1, focus.durationMs))) : 0;

  const minutesUntilNext = nextTask ? timeToMinutes(nextTask.time) - nowMinutes : 0;
  /** 胶囊里空间有限：一小时以内显示倒计时，更远的直接显示开始时间 */
  const chipCountdown = nextTask
    ? minutesUntilNext > 0 && minutesUntilNext < 60
      ? formatCountdown(minutesUntilNext)
      : nextTask.time
    : '';
  /** 事项卡里空间更大，始终显示完整的倒计时 */
  const heroCountdown = nextTask ? formatCountdown(minutesUntilNext) : null;

  /** 此刻岛上最值得看的一件事：提醒 → 专注 → 到点 → 下一项 → 待完成 → 全部完成 → 还没有安排 */
  const activity = activityFor({
    notification,
    focus: focus ? { taskId: focus.taskId, title: focus.title, clock: focusClock } : null,
    dueTask,
    nextTask,
    countdown: chipCountdown,
    pending,
    progress,
  });
  const activityTask = activity.taskId ? (todayTasks.find((task) => task.id === activity.taskId) ?? null) : null;
  /** 「接下来」列表：事项卡里那一项之外，今天尚未完成的任务 */
  const upcoming = useMemo(
    () => todayTasks.filter((task) => !task.completed && task.id !== activityTask?.id),
    [todayTasks, activityTask],
  );
  const upcomingEmptyHint =
    todayTasks.length === 0
      ? '今天还没有任务'
      : activityTask && !activityTask.completed
        ? '这是今天最后一项待完成的任务'
        : '今天的任务都已完成';

  const todayWeather = weatherSummary?.days.find((day) => day.date === today) ?? weatherSummary?.days[0] ?? null;
  const tomorrowWeather = weatherSummary?.days.find((day) => day.date === tomorrow) ?? null;
  const tomorrowTasks = useMemo(
    () => (tomorrow ? todayTasksOf(tasks, tomorrow) : []),
    [tasks, tomorrow],
  );
  /** 顶栏右侧的天气位：有实况才显示 */
  const weatherSpot = weatherSummary?.current
    ? { current: weatherSummary.current, today: todayWeather ?? undefined }
    : null;

  const weekKeys = useMemo(() => (today ? recentKeys(today, 7) : []), [today]);
  const weekBars = useMemo(() => weekCompletion(tasks, weekKeys), [tasks, weekKeys]);

  const handleToggleHabit = async (habit: HabitData) => {
    const checked = isHabitChecked(habit, today);
    const previous = habits;
    setHabitBusy(habit.id);
    setError(null);
    setHabits((rows) =>
      rows.map((row) =>
        row.id === habit.id
          ? {
              ...row,
              checks: checked
                ? row.checks.filter((date) => date !== today)
                : [...row.checks, today].sort(),
            }
          : row,
      ),
    );
    try {
      await toggleHabitCheck(habit.id, today, !checked);
    } catch (cause) {
      setHabits(previous);
      setError(cause instanceof Error ? cause.message : '打卡失败，请重试');
    } finally {
      setHabitBusy(null);
    }
  };

  const handleAdd = async () => {
    const title = draft.trim();
    if (!title || adding) return;
    setAdding(true);
    setError(null);
    try {
      await addTask({
        title,
        date: today,
        time: nextSlotTime(now ?? new Date()),
        desc: '',
        priority: 'medium',
        repeatRule: 'none',
      });
      setDraft('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '添加失败，请重试');
    } finally {
      setAdding(false);
    }
  };

  const handleDismissNotification = async () => {
    if (!notification || dismissing) return;
    setDismissing(true);
    setError(null);
    try {
      await dismissNotification(notification.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '关闭提醒失败');
    } finally {
      setDismissing(false);
    }
  };

  const openToday = () => {
    setActiveView('today');
    setState('idle');
    if (desktop) window.island?.openApp();
  };

  const askAi = () => {
    setActiveView('today');
    setState('idle');
    if (desktop) {
      window.island?.openApp();
      return;
    }
    window.setTimeout(() => window.dispatchEvent(new Event('daymind:focus-chat')), 60);
  };

  // 桌面壳未登录时只显示登录条，其余内容隐藏
  const loggedOut = desktop && ready && !account;
  const showContent = !desktop || !ready || account !== null;
  const shellTone = showContent ? activity.tone : null;

  /** 面板里的操作。直接在渲染里生成：它们要读到此刻的输入与任务，缓存起来会用到过期的值 */
  const panelActions: IslandPanelActions = {
    onComplete: (task) => void toggleTask(task.id),
    onAddTask: () => void handleAdd(),
    onToggleHabit: (habit) => void handleToggleHabit(habit),
    onStartFocus: (minutes) => {
      if (nextTask) startFocus({ id: nextTask.id, title: nextTask.title }, minutes);
    },
    onStopFocus: stopFocus,
    onDismissNotification: () => void handleDismissNotification(),
    onAskAi: askAi,
    onOpenToday: openToday,
    onCollapse: () => setState('expanded'),
    onToggleCenter: () => setCenterOpen((open) => !open),
    onCloseCenter: closeCenter,
    onDraftChange: setDraft,
  };

  return (
    <div
      className={
        desktop
          ? 'fixed inset-0 flex justify-center'
          : 'pointer-events-none fixed inset-x-0 top-0 z-50 hidden justify-center md:flex'
      }
      aria-live="polite"
    >
      <div
        className="absolute left-1/2 -translate-x-1/2"
        style={{
          top: desktop ? 12 : 8,
          marginLeft: desktop ? 0 : offsetX,
        }}
      >
        <motion.section
          ref={islandRef}
          data-testid="dynamic-island"
          role="region"
          aria-label="DayMind 灵动岛"
          tabIndex={0}
          initial={reduce ? false : { width: BLOOM_WIDTH, opacity: 0 }}
          animate={{ width: meta.width, height: meta.height, opacity: 1 }}
          transition={reduce ? { duration: 0 } : ISLAND_SHELL_SPRING}
          onAnimationComplete={handleShellSettled}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onLostPointerCapture={handleLostPointerCapture}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            // 焦点在岛内的按钮或输入框上时，回车与空格属于那个控件，不能当成「展开岛」
            if ((event.target as HTMLElement).closest('button, input, textarea, a, [role="button"]')) return;
            event.preventDefault();
            if (state === 'idle' || state === 'hover') openFromPill();
          }}
          style={{
            borderRadius: ISLAND_RADIUS,
            background: ISLAND_INK,
            boxShadow: islandShellShadow(shellTone),
          }}
          className={`dm-dark-surface pointer-events-auto relative flex origin-top select-none flex-col overflow-hidden text-white outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5A6AF2] ${
            dragging ? 'cursor-grabbing' : 'cursor-pointer'
          }`}
        >
          {loggedOut && <LoggedOutBar onLogin={() => window.island?.openApp()} />}

          {showContent && (
            <>
              <IslandTopRow
                state={state}
                now={now}
                activity={activity}
                focusProgress={focusRatio}
                progress={progress}
                weather={weatherSpot}
                trailing={
                  state === 'panel' && controlsShown ? (
                    <motion.span
                      key="panel-controls"
                      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.28, ease: EASE_OUT }}
                      className="ml-1 flex shrink-0 items-center gap-1.5"
                    >
                      <NotificationBell
                        data-testid="island-notifications"
                        count={notifications.length}
                        aria-pressed={centerOpen}
                        onClick={(event) => {
                          // preventDefault：点击只打开通知列表，不清空未读数（由列表里「全部已读」负责）
                          event.preventDefault();
                          event.stopPropagation();
                          setCenterOpen((open) => !open);
                        }}
                        className="size-8 border-transparent bg-white/10 text-white/70 hover:bg-white/[0.16] hover:text-white [&_svg]:size-4"
                      />
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleLock();
                        }}
                        aria-label={locked ? '解除锁定' : '锁定灵动岛'}
                        title={locked ? '解除锁定' : '锁定灵动岛'}
                        className={cn(
                          'grid size-8 place-items-center rounded-full transition-colors',
                          locked
                            ? 'bg-[#FFD60A]/20 text-[#FFD60A]'
                            : 'bg-white/10 text-white/70 hover:bg-white/[0.16] hover:text-white',
                        )}
                      >
                        {locked ? <Lock size={14} /> : <Unlock size={14} />}
                      </button>
                    </motion.span>
                  ) : null
                }
              />

              <div className="absolute inset-x-4 bottom-0 top-10">
                <AnimatePresence initial={false}>
                  {state === 'hover' && (
                    <IslandSlot key="hover">
                      <IslandHoverBody now={now} progress={progress} advice={weatherSummary?.advice ?? null} />
                    </IslandSlot>
                  )}
                  {state === 'expanded' && (
                    <IslandSlot key="expanded" className="pb-3 pt-1">
                      <IslandExpandedBody
                        activity={activity}
                        countdown={heroCountdown}
                        task={activityTask}
                        upcoming={upcoming}
                        emptyHint={upcomingEmptyHint}
                        progress={progress}
                        habits={uncheckedHabits}
                        habitBusy={habitBusy}
                        notification={notification}
                        dismissing={dismissing}
                        focusProgress={focusRatio}
                        onComplete={(task) => void toggleTask(task.id)}
                        onStartFocus={(task) => startFocus({ id: task.id, title: task.title }, 25)}
                        onStopFocus={stopFocus}
                        onToggleHabit={(habit) => void handleToggleHabit(habit)}
                        onDismissNotification={() => void handleDismissNotification()}
                        onOpenPanel={() => go('panel')}
                        onAddTask={() => {
                          setFocusQuickAdd(true);
                          go('panel');
                        }}
                      />
                    </IslandSlot>
                  )}
                  {state === 'panel' && (
                    <IslandSlot key="panel" className="pb-3 pt-1">
                      <IslandPanelBody
                        now={now}
                        today={today}
                        todayTasks={todayTasks}
                        tomorrowTasks={tomorrowTasks}
                        nextTask={nextTask}
                        progress={progress}
                        weekKeys={weekKeys}
                        weekBars={weekBars}
                        habits={habits}
                        habitBusy={habitBusy}
                        activity={activity}
                        countdown={heroCountdown}
                        task={activityTask}
                        focusProgress={focusRatio}
                        notification={notification}
                        dismissing={dismissing}
                        weather={
                          weatherSummary
                            ? {
                                city: weatherSummary.city,
                                current: weatherSummary.current,
                                today: todayWeather,
                                tomorrow: tomorrowWeather,
                                advice: weatherSummary.advice,
                              }
                            : null
                        }
                        draft={draft}
                        adding={adding}
                        slotTime={nextSlotTime(now ?? new Date())}
                        error={error}
                        centerOpen={centerOpen}
                        focusQuickAdd={focusQuickAdd}
                        actions={panelActions}
                      />
                    </IslandSlot>
                  )}
                </AnimatePresence>
              </div>
            </>
          )}
        </motion.section>
      </div>
    </div>
  );
}
