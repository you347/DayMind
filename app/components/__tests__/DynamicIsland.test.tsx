// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DynamicIsland from '../DynamicIsland';
import { useAppStore } from '../../store/useAppStore';
import { ApiError } from '../../../lib/api';
import type { NotificationCenterItem } from '../../../lib/api';
import type { NotificationData, TaskData, WeatherSummary } from '../../types';

const api = vi.hoisted(() => ({
  fetchHabits: vi.fn(),
  fetchNotificationCenter: vi.fn(),
  toggleHabitCheck: vi.fn(),
  dismissNotification: vi.fn(),
  requestWeather: vi.fn(),
  toggleTask: vi.fn(),
  requestState: vi.fn(),
}));

vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>();
  return {
    ...actual,
    fetchHabits: api.fetchHabits,
    fetchNotificationCenter: api.fetchNotificationCenter,
    toggleHabitCheck: api.toggleHabitCheck,
    dismissNotification: api.dismissNotification,
    requestWeather: api.requestWeather,
    requestState: api.requestState,
  };
});

const notification: NotificationData = {
  id: 'n1',
  title: '任务回顾：整理季度复盘',
  body: '先复核关键结论，再决定是否进入下一步。',
  level: 'info',
  createdAt: '2026-11-27T10:00:00.000Z',
  expiresAt: '2026-11-28T10:00:00.000Z',
};

const WEATHER: WeatherSummary = {
  available: true,
  city: '北京',
  source: 'open-meteo',
  fetchedAt: '2026-12-15T02:40:00.000Z',
  days: [
    {
      date: '2026-12-15',
      kind: 'clear',
      condition: '晴',
      temperatureMin: -12,
      temperatureMax: -3,
      precipitationProbability: 10,
    },
    {
      date: '2026-12-16',
      kind: 'rain',
      condition: '小雨',
      temperatureMin: -1,
      temperatureMax: 6,
      precipitationProbability: 70,
    },
  ],
  advice: '气温偏低，注意保暖，户外安排尽量放在午后。',
  current: {
    temperature: -8,
    feelsLike: -13,
    kind: 'clear',
    condition: '晴',
    isDay: true,
    humidity: 39,
    windSpeed: 4.2,
  },
};

function task(overrides: Partial<TaskData> = {}): TaskData {
  return {
    id: 't1',
    date: '2026-12-15',
    time: '09:30',
    title: '写周报',
    desc: '',
    color: 'blue',
    icon: 'Sparkles',
    completed: false,
    priority: 'medium',
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', {
    getItem: vi.fn(() => null),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    clear: vi.fn(),
  });
  api.fetchHabits.mockResolvedValue([]);
  api.fetchNotificationCenter.mockResolvedValue({ notifications: [] });
  api.dismissNotification.mockResolvedValue({ id: 'n1', read: true });
  api.requestWeather.mockResolvedValue(WEATHER);
  // 岛挂载后会自己拉一次快照；这里让快照回显用例预先放入的数据，保持各用例互不影响
  api.requestState.mockImplementation(async () => {
    const current = useAppStore.getState();
    return {
      tasks: current.tasks,
      notifications: current.notifications,
      chatHistory: [],
      preferences: current.preferences,
      energy: current.energy,
      mood: current.mood,
      account: null,
    };
  });
  useAppStore.setState({
    tasks: [],
    notifications: [notification],
    weather: null,
    weatherRetryAt: 0,
    focus: null,
    toggleTask: api.toggleTask,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * 推进假定时器，并等定时器回调里触发的 React 更新落到 DOM 上。
 * 不包在 act 里的话，最后一次回调的渲染还排在调度队列里，读到的会是旧界面。
 */
function advance(ms: number): Promise<void> {
  return act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/**
 * 时钟的读屏文本。数字滚动时，正在退出的旧字符会短暂留在 DOM 里，
 * 直接比对整个容器的文字会同时读到新旧两份，所以只取随值立即更新的那一份。
 */
function clockText(): string | null {
  return screen.getByTestId('island-clock').querySelector('.sr-only')?.textContent ?? null;
}

describe('DynamicIsland 通知', () => {
  it('idle 展示最新通知，点击展开面板并可标记已读', async () => {
    render(<DynamicIsland />);

    const island = screen.getByTestId('dynamic-island');
    expect(island).toHaveTextContent(notification.title);
    expect(island).toHaveTextContent('DayMind 提醒');

    fireEvent.keyDown(island, { key: 'Enter' });
    expect(await screen.findByText(notification.body)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(useAppStore.getState().notifications).toEqual([]));
    expect(api.dismissNotification).toHaveBeenCalledWith('n1');
  });
});

describe('DynamicIsland 桌面壳未登录', () => {
  const account = { id: 'u1', username: 'dev', email: 'dev@daymind.local', emailVerified: true };

  it('未登录时显示登录入口、不请求天气，并每 5 秒重查一次登录状态', async () => {
    vi.useFakeTimers();
    useAppStore.setState({ ready: false, account: null, notifications: [] });
    api.requestState.mockRejectedValue(new ApiError('UNAUTHORIZED', 401, '请先登录'));

    render(<DynamicIsland desktop />);
    await advance(20);

    const island = screen.getByTestId('dynamic-island');
    expect(island).toHaveTextContent('未登录 DayMind');
    expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument();
    expect(api.requestWeather).not.toHaveBeenCalled();

    const callsBefore = api.requestState.mock.calls.length;
    await advance(5_000);
    expect(api.requestState.mock.calls.length).toBeGreaterThan(callsBefore);

    // 5 秒间隔内不会重复请求
    const callsAfterPoll = api.requestState.mock.calls.length;
    await advance(4_000);
    expect(api.requestState.mock.calls.length).toBe(callsAfterPoll);
  });

  it('在主窗口登录后自动恢复为正常内容，无需重新加载窗口', async () => {
    vi.useFakeTimers();
    useAppStore.setState({ ready: false, account: null, notifications: [] });
    api.requestState.mockRejectedValue(new ApiError('UNAUTHORIZED', 401, '请先登录'));

    render(<DynamicIsland desktop />);
    await advance(20);
    expect(screen.getByTestId('dynamic-island')).toHaveTextContent('未登录 DayMind');

    // 主窗口里完成登录：下一次轮询拿到账号
    api.requestState.mockImplementation(async () => {
      const current = useAppStore.getState();
      return {
        tasks: current.tasks,
        notifications: [],
        chatHistory: [],
        preferences: current.preferences,
        energy: current.energy,
        mood: current.mood,
        account,
      };
    });
    await advance(5_000);

    expect(screen.queryByText('未登录 DayMind')).toBeNull();
    expect(api.requestWeather).toHaveBeenCalledTimes(1);
  });
});

describe('DynamicIsland 时钟与天气', () => {
  it('待机态常驻时钟、当前气温与下一项任务', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 24, 5));
    useAppStore.setState({ notifications: [], tasks: [task({ time: '11:00' })] });

    render(<DynamicIsland />);

    // 时钟与天气都在挂载后的宏任务里就位
    await advance(20);

    expect(api.requestWeather).toHaveBeenCalledTimes(1);
    expect(clockText()).toBe('10:24');
    const island = screen.getByTestId('dynamic-island');
    expect(island).toHaveTextContent('-8°');
    // 胶囊中间是此刻的事项：下一项任务与倒计时（一小时以内显示倒计时）
    const activity = screen.getByTestId('island-activity');
    expect(activity).toHaveTextContent('写周报');
    expect(activity).toHaveTextContent('36 分钟后');
  });

  it('一小时以外的任务在胶囊里直接显示开始时间', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 24, 5));
    useAppStore.setState({ notifications: [], tasks: [task({ time: '14:30' })] });

    render(<DynamicIsland />);
    await advance(20);

    expect(screen.getByTestId('island-activity')).toHaveTextContent('写周报14:30');
  });

  it('待机胶囊只显示「3 项待完成」，悬停后才补上「0/3 已完成」', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 16, 0, 0));
    useAppStore.setState({
      notifications: [],
      tasks: [
        task({ id: 'a', time: '10:00', title: '深度专注' }),
        task({ id: 'b', time: '11:30', title: '正念休息' }),
        task({ id: 'c', time: '12:30', title: '慢节奏午餐' }),
      ],
    });

    render(<DynamicIsland />);
    await advance(20);

    // 三项任务都过了时间还没做完：待机时只留标题，右侧才放得下天气
    const activity = screen.getByTestId('island-activity');
    expect(activity).toHaveTextContent('3 项待完成');
    expect(activity).not.toHaveTextContent('0/3 已完成');

    fireEvent.pointerEnter(screen.getByTestId('dynamic-island'));
    // 悬停要等一小段延迟才触发
    await advance(200);
    expect(screen.getByTestId('island-activity')).toHaveTextContent('0/3 已完成');
  });

  it('面板的「专注」一行区分「全部完成」与「过了时间还没完成」', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 16, 0, 0));
    useAppStore.setState({
      notifications: [],
      tasks: [task({ id: 'a', time: '10:00', title: '深度专注' }), task({ id: 'b', time: '11:30', title: '正念休息' })],
    });

    render(<DynamicIsland />);
    await advance(20);
    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });
    fireEvent.click(screen.getByTestId('island-more'));

    // 两项都过了时间还没做完：不能说成「都已完成」
    expect(screen.getByText('还有 2 项过了时间还没完成')).toBeInTheDocument();
    expect(screen.queryByText('今天的任务都已完成')).not.toBeInTheDocument();

    // 在任务列表里逐项勾选完成后，说法随之更新（假函数照真实接口的效果更新本地任务状态）
    api.toggleTask.mockImplementation(async (id: string) => {
      useAppStore.setState((current) => ({
        tasks: current.tasks.map((item) => (item.id === id ? { ...item, completed: true } : item)),
      }));
    });
    fireEvent.click(screen.getByRole('checkbox', { name: '深度专注' }));
    await advance(20);
    expect(screen.getByText('还有 1 项过了时间还没完成')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: '正念休息' }));
    await advance(20);
    expect(screen.getByText('今天的任务都已完成')).toBeInTheDocument();
  });

  it('「接下来」只列出事项卡之后的任务，不重复事项卡里的那一项', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 24, 5));
    useAppStore.setState({
      notifications: [],
      tasks: [task({ id: 'a', time: '14:30', title: '写周报' }), task({ id: 'b', time: '16:00', title: '客户回访' })],
    });

    render(<DynamicIsland />);
    await advance(20);
    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });

    expect(screen.getByTestId('island-hero')).toHaveTextContent('写周报');
    const upcoming = screen.getByTestId('island-upcoming');
    expect(upcoming).toHaveTextContent('客户回访');
    expect(upcoming).not.toHaveTextContent('写周报');
  });

  it('专注进行中：事项卡显示剩余时间，「接下来」不再列出正在专注的任务', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 0, 0));
    useAppStore.setState({
      notifications: [],
      tasks: [task({ id: 'a', time: '14:30', title: '写周报' }), task({ id: 'b', time: '16:00', title: '客户回访' })],
    });
    useAppStore.getState().startFocus({ id: 'a', title: '写周报' }, 25);

    render(<DynamicIsland />);
    await advance(20);
    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });

    const hero = screen.getByTestId('island-hero');
    expect(hero).toHaveTextContent('专注中');
    expect(hero).toHaveTextContent('25:00');
    const upcoming = screen.getByTestId('island-upcoming');
    expect(upcoming).toHaveTextContent('客户回访');
    expect(upcoming).not.toHaveTextContent('写周报');

    fireEvent.click(screen.getByRole('button', { name: '结束专注' }));
    expect(useAppStore.getState().focus).toBeNull();
  });

  it('焦点在岛内的按钮上时，回车作用于那个按钮，而不是被当成展开岛', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 8, 0, 0));
    useAppStore.setState({ notifications: [], tasks: [task()] });
    api.toggleTask.mockResolvedValue(undefined);

    render(<DynamicIsland />);
    await advance(20);
    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });

    // 回车发生在「完成」按钮上：默认行为（触发点击）不能被岛拦掉
    const complete = screen.getByRole('button', { name: '完成 写周报' });
    const keydown = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    fireEvent(complete, keydown);
    expect(keydown.defaultPrevented).toBe(false);
  });

  it('今天没有任务时提示点击添加，展开后可以直接进入快速添加', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 24, 5));
    useAppStore.setState({ notifications: [], tasks: [] });

    render(<DynamicIsland />);
    await advance(20);
    expect(screen.getByTestId('island-activity')).toHaveTextContent('今天还没有安排');

    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: '添加任务' }));

    expect(screen.getByText('今日任务')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText('快速添加任务'));
  });

  it('通知列表在面板里展开，Esc 只关闭列表而不收起面板', async () => {
    vi.useFakeTimers();
    const item: NotificationCenterItem = {
      id: 'c1',
      title: '周报已生成',
      body: '本周完成 18 项任务。',
      level: 'success',
      read: false,
      createdAt: '2026-12-15T02:00:00.000Z',
      expiresAt: null,
    };
    api.fetchNotificationCenter.mockResolvedValue({ notifications: [item] });
    useAppStore.setState({ notifications: [] });

    render(<DynamicIsland />);
    await advance(20);
    // 回车 → 展开；再点「更多」→ 面板；铃铛在岛舒展开之后才出现
    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });
    fireEvent.click(screen.getByTestId('island-more'));
    await advance(500);
    fireEvent.click(screen.getByTestId('island-notifications'));
    // 通知列表挂载后在下一个宏任务里读取列表
    await advance(50);

    expect(screen.getByText('通知中心')).toBeInTheDocument();
    expect(screen.getByText('周报已生成')).toBeInTheDocument();
    expect(screen.queryByText('今日任务')).toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    await advance(50);
    expect(screen.queryByText('通知中心')).toBeNull();
    expect(screen.getByText('今日任务')).toBeInTheDocument();
  });

  it('时钟对齐整分刷新：不到下一分钟不重新渲染', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 24, 5));
    useAppStore.setState({ notifications: [] });

    render(<DynamicIsland />);
    await advance(20);
    expect(clockText()).toBe('10:24');

    await advance(30_000);
    expect(clockText()).toBe('10:24');

    await advance(31_000);
    expect(clockText()).toBe('10:25');
  });

  it('专注进行中每秒刷新剩余时间', async () => {
    vi.useFakeTimers();
    const start = new Date(2026, 11, 15, 10, 0, 0).getTime();
    vi.setSystemTime(start);
    useAppStore.setState({ notifications: [] });
    useAppStore.getState().startFocus({ id: 't1', title: '写周报' }, 25);

    render(<DynamicIsland />);
    await advance(20);
    expect(screen.getByText('25:00')).toBeInTheDocument();

    await advance(62_000);
    expect(screen.getByText('23:58')).toBeInTheDocument();
    expect(screen.queryByText('25:00')).toBeNull();
  });

  it('天气接口不可用时收起天气位，时钟照常显示', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 24, 5));
    useAppStore.setState({ notifications: [] });
    api.requestWeather.mockRejectedValue(new Error('offline'));

    render(<DynamicIsland />);
    await advance(20);

    expect(clockText()).toBe('10:24');
    expect(screen.queryByText('-8°')).toBeNull();
  });

  it('展开态可以直接完成下一项任务', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 8, 0, 0));
    useAppStore.setState({ notifications: [], tasks: [task()] });
    api.toggleTask.mockResolvedValue(undefined);

    render(<DynamicIsland />);
    await advance(20);

    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: '完成 写周报' }));

    expect(api.toggleTask).toHaveBeenCalledWith('t1');
  });

  it('面板展示完整天气、出行建议与明日预告', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 24, 5));
    useAppStore.setState({ notifications: [], tasks: [task(), task({ id: 't2', date: '2026-12-16', time: '14:00', title: '客户回访' })] });

    render(<DynamicIsland />);
    await advance(20);

    // 回车 → 展开；再点「更多」→ 面板
    fireEvent.keyDown(screen.getByTestId('dynamic-island'), { key: 'Enter' });
    fireEvent.click(screen.getByTestId('island-more'));
    expect(screen.getByText('今日任务')).toBeInTheDocument();

    const island = screen.getByTestId('dynamic-island');
    expect(island).toHaveTextContent('12月15日 周二');
    expect(island).toHaveTextContent('体感 -13°');
    expect(island).toHaveTextContent('39%');
    expect(island).toHaveTextContent(WEATHER.advice);
    expect(island).toHaveTextContent('小雨 -1°~6°');
    expect(island).toHaveTextContent('1 项任务 · 最早 14:00');
  });
});

describe('DynamicIsland 桌面壳：唤醒与拖动', () => {
  const account = { id: 'u1', username: 'dev', email: 'dev@daymind.local', emailVerified: true };
  /** 模拟的桌面壳：记下页面发来的每一条指令。cursorOver 的回答由各用例通过 cursorOnIsland 决定 */
  let shell: {
    resize: ReturnType<typeof vi.fn>;
    passthrough: ReturnType<typeof vi.fn>;
    dragStart: ReturnType<typeof vi.fn>;
    dragPulse: ReturnType<typeof vi.fn>;
    dragEnd: ReturnType<typeof vi.fn>;
    cursorOver: ReturnType<typeof vi.fn>;
    openApp: ReturnType<typeof vi.fn>;
    onStateChange: ReturnType<typeof vi.fn>;
  };
  let cursorOnIsland: boolean;

  /** 最近一次通知桌面壳的鼠标穿透状态：true 表示岛在待机，点击会落到下面的应用上 */
  const passthroughNow = () => shell.passthrough.mock.calls.at(-1)?.[0];

  /**
   * 桌面壳转发来的一次鼠标移动：指针落在岛体上，随后照例跟着一串并不可信的「离开」事件
   * （待机时窗口鼠标穿透，光标明明还停在岛上，页面也会收到它们）。
   */
  function moveOntoIsland() {
    const island = screen.getByTestId('dynamic-island');
    fireEvent.mouseMove(screen.getByTestId('island-clock'));
    fireEvent.pointerOut(island, { pointerId: 1, relatedTarget: document.body });
    fireEvent.pointerLeave(island, { pointerId: 1, relatedTarget: document.body });
    fireEvent.mouseLeave(document);
  }

  /** jsdom 没有指针捕获：补上空实现，岛上的处理器才能调用它们 */
  function islandWithPointerCapture(): HTMLElement {
    const island = screen.getByTestId('dynamic-island');
    island.setPointerCapture = vi.fn();
    island.releasePointerCapture = vi.fn();
    return island;
  }

  async function renderHovering(ui: ReactElement) {
    render(ui);
    await advance(20);
    expect(passthroughNow()).toBe(true);
    cursorOnIsland = true;
    moveOntoIsland();
    await advance(200);
    expect(passthroughNow()).toBe(false);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    cursorOnIsland = false;
    shell = {
      resize: vi.fn(async () => ({ x: 0, y: 0, width: 460, height: 80 })),
      passthrough: vi.fn(),
      dragStart: vi.fn(),
      dragPulse: vi.fn(),
      dragEnd: vi.fn(),
      cursorOver: vi.fn(async () => cursorOnIsland),
      openApp: vi.fn(),
      onStateChange: vi.fn(() => () => undefined),
    };
    vi.stubGlobal('island', shell);
    // 已登录：岛显示正常内容，待机时鼠标穿透
    api.requestState.mockImplementation(async () => {
      const current = useAppStore.getState();
      return {
        tasks: current.tasks,
        notifications: [],
        chatHistory: [],
        preferences: current.preferences,
        energy: current.energy,
        mood: current.mood,
        account,
      };
    });
    useAppStore.setState({ ready: true, account, notifications: [] });
  });

  it('待机时转发来的「离开」事件不会打断唤醒：光标停在岛上就展开成悬停，不再点不动', async () => {
    render(<DynamicIsland desktop />);
    await advance(20);
    expect(passthroughNow()).toBe(true);

    cursorOnIsland = true;
    moveOntoIsland();
    // 悬停有一小段延时，延时未到时还在待机
    await advance(100);
    expect(passthroughNow()).toBe(true);

    await advance(100);
    expect(shell.cursorOver).toHaveBeenCalled();
    expect(shell.resize).toHaveBeenCalledWith('hover');
    expect(passthroughNow()).toBe(false);
  });

  it('鼠标只是快速掠过：延时到了先核对光标，已经不在岛上就不唤醒', async () => {
    render(<DynamicIsland desktop />);
    await advance(20);

    fireEvent.mouseMove(screen.getByTestId('island-clock'));
    // 光标随即离开了岛，后面不再有任何事件
    cursorOnIsland = false;
    await advance(500);

    expect(shell.cursorOver).toHaveBeenCalled();
    expect(shell.resize).not.toHaveBeenCalledWith('hover');
    expect(passthroughNow()).toBe(true);
  });

  it('悬停后收到不可信的「离开」：光标还停在岛上就不收起，确实离开后才回落', async () => {
    await renderHovering(<DynamicIsland desktop />);
    const island = screen.getByTestId('dynamic-island');

    fireEvent.pointerLeave(island, { pointerId: 1, relatedTarget: document.body });
    cursorOnIsland = true;
    await advance(300);
    expect(passthroughNow()).toBe(false);

    fireEvent.pointerLeave(island, { pointerId: 1, relatedTarget: document.body });
    cursorOnIsland = false;
    await advance(300);
    expect(passthroughNow()).toBe(true);
  });

  it('鼠标一步就移出窗口、页面收不到任何离开事件时：悬停期间会自己核对光标，发现已离开就回落', async () => {
    await renderHovering(<DynamicIsland desktop />);

    // 光标离开了，但没有任何离开事件到达页面
    cursorOnIsland = false;
    await advance(1_000);
    expect(passthroughNow()).toBe(true);
  });

  it('拖动只上报一次按下的位置，之后不再逐次上报位移；松开时结束拖动', async () => {
    await renderHovering(<DynamicIsland desktop />);
    const island = islandWithPointerCapture();

    fireEvent.pointerDown(island, { pointerId: 1, button: 0, clientX: 300, clientY: 40 });
    // 位移不到 3 像素：还只算按住
    fireEvent.pointerMove(island, { pointerId: 1, clientX: 302, clientY: 41 });
    expect(shell.dragStart).not.toHaveBeenCalled();

    fireEvent.pointerMove(island, { pointerId: 1, clientX: 326, clientY: 52 });
    fireEvent.pointerMove(island, { pointerId: 1, clientX: 360, clientY: 60 });
    fireEvent.pointerMove(island, { pointerId: 1, clientX: 300, clientY: 40 });
    expect(shell.dragStart).toHaveBeenCalledTimes(1);
    // 上报的是按下那一点在窗口里的位置
    expect(shell.dragStart).toHaveBeenCalledWith(300, 40);
    // 之后每次指针移动只提醒桌面壳对齐（后面还有两次移动），提醒里不带任何位移
    expect(shell.dragPulse).toHaveBeenCalledTimes(2);
    expect(shell.dragPulse).toHaveBeenCalledWith();
    expect(shell.dragEnd).not.toHaveBeenCalled();

    fireEvent.pointerUp(island, { pointerId: 1 });
    expect(shell.dragEnd).toHaveBeenCalledTimes(1);
    // 拖动不算点击：岛不会被展开
    expect(shell.resize).not.toHaveBeenCalledWith('expanded');
  });

  it('按下后没有位移就松开：当作点击展开，不开始拖动', async () => {
    await renderHovering(<DynamicIsland desktop />);
    const island = islandWithPointerCapture();

    fireEvent.pointerDown(island, { pointerId: 1, button: 0, clientX: 300, clientY: 40 });
    fireEvent.pointerUp(island, { pointerId: 1 });

    expect(shell.dragStart).not.toHaveBeenCalled();
    expect(shell.dragEnd).not.toHaveBeenCalled();
    expect(shell.resize).toHaveBeenCalledWith('expanded');
  });

  it('拖动途中失去指针捕获：按松开处理，窗口不会一直跟着光标', async () => {
    await renderHovering(<DynamicIsland desktop />);
    const island = islandWithPointerCapture();

    fireEvent.pointerDown(island, { pointerId: 1, button: 0, clientX: 300, clientY: 40 });
    fireEvent.pointerMove(island, { pointerId: 1, clientX: 340, clientY: 60 });
    fireEvent.lostPointerCapture(island, { pointerId: 1 });

    expect(shell.dragEnd).toHaveBeenCalledTimes(1);
  });
});
