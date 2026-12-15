// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import CommandPalette from '../CommandPalette';
import { useAppStore } from '../../store/useAppStore';
import { todayKey } from '../../../lib/date';
import type { SearchResult, TaskData } from '../../types';

const api = vi.hoisted(() => ({ searchAll: vi.fn(), requestChatStream: vi.fn() }));

vi.mock('../../../lib/api', () => ({
  searchAll: api.searchAll,
  requestChatStream: api.requestChatStream,
}));

const searchResult: SearchResult = {
  tasks: [
    {
      id: 'task-1',
      title: '整理季度复盘材料',
      date: '2026-12-15',
      time: '11:00',
      completed: false,
    },
  ],
  habits: [{ id: 'habit-1', name: '复盘日记', color: 'blue' }],
  journal: [
    { date: '2026-12-10', mood: 'focused', snippet: '…今天的复盘写在这里…' },
    { date: '2026-12-09', mood: null, snippet: '复盘：先肯定，再找问题…' },
  ],
  goals: [{ id: 'goal-1', title: '季度复盘体系', status: 'active' }],
};

function pendingTask(overrides: Partial<TaskData> = {}): TaskData {
  return {
    id: 'pending-1',
    createdAt: '2026-12-14T00:00:00.000Z',
    date: todayKey(),
    time: '14:00',
    title: '客户回访',
    desc: '',
    color: 'blue',
    icon: 'Sparkles',
    completed: false,
    priority: 'high',
    ...overrides,
  };
}

/** 输入停顿 200ms 后才发搜索请求，这里把这段时间走完 */
async function settleSearch() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250);
  });
}

function typeQuery(value: string) {
  fireEvent.change(screen.getByLabelText('搜索任务或命令'), { target: { value } });
}

beforeEach(() => {
  vi.useFakeTimers();
  api.searchAll.mockReset();
  api.requestChatStream.mockReset();
  useAppStore.setState({
    commandOpen: true,
    tasks: [],
    focus: null,
    activeView: 'today',
    journalTargetDate: null,
    // 上一个用例可能打开过任务编辑器，这里一并复位
    editor: { open: false, taskId: null, defaultDate: null },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CommandPalette', () => {
  it('不输入关键词时只列操作与跳转，不请求搜索接口', async () => {
    render(<CommandPalette />);
    // 等过防抖时间再断言：没有关键词时不应发出任何搜索请求
    await settleSearch();

    expect(api.searchAll).not.toHaveBeenCalled();
    expect(screen.getByText('新建任务')).toBeInTheDocument();
    expect(screen.getByText('今日复盘')).toBeInTheDocument();
    expect(screen.getByText('每日日记')).toBeInTheDocument();
    expect(screen.queryByText('任务', { selector: 'p' })).not.toBeInTheDocument();
  });

  it('输入关键词后按分组展示任务、习惯、日记与目标的搜索结果', async () => {
    api.searchAll.mockResolvedValue(searchResult);
    render(<CommandPalette />);

    typeQuery('复盘');
    // 防抖期间还没发请求：底部状态栏提示搜索中，列表里只有名称匹配的本地命令
    expect(api.searchAll).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('正在搜索任务、习惯、日记与目标');
    expect(screen.getByText('今日复盘')).toBeInTheDocument();
    await settleSearch();

    expect(api.searchAll).toHaveBeenCalledTimes(1);
    expect(api.searchAll).toHaveBeenCalledWith('复盘');
    expect(screen.getByRole('status')).toHaveTextContent('↑↓ 选择 · Enter 执行 · Esc 关闭');
    expect(screen.getByText('整理季度复盘材料')).toBeInTheDocument();
    expect(screen.getByText('复盘日记')).toBeInTheDocument();
    expect(screen.getByText('2026-12-10')).toBeInTheDocument();
    expect(screen.getByText('…今天的复盘写在这里…')).toBeInTheDocument();
    expect(screen.getByText('季度复盘体系')).toBeInTheDocument();
    // 分组标题按固定顺序出现
    const groups = screen
      .getAllByText(/^(任务|习惯|日记|目标|操作|跳转)$/, { selector: 'p' })
      .map((node) => node.textContent);
    expect(groups.slice(0, 4)).toEqual(['任务', '习惯', '日记', '目标']);
  });

  it('连续输入只发送一次请求，关键词是最后输入的内容', async () => {
    api.searchAll.mockResolvedValue(searchResult);
    render(<CommandPalette />);

    typeQuery('季');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });
    typeQuery('季度');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });
    typeQuery('季度复');
    await settleSearch();

    expect(api.searchAll).toHaveBeenCalledTimes(1);
    expect(api.searchAll).toHaveBeenCalledWith('季度复');
  });

  it('清空关键词后回到操作与跳转列表，不再显示搜索结果', async () => {
    api.searchAll.mockResolvedValue(searchResult);
    render(<CommandPalette />);

    typeQuery('复盘');
    await settleSearch();
    expect(screen.getByText('整理季度复盘材料')).toBeInTheDocument();

    typeQuery('');
    expect(screen.queryByText('整理季度复盘材料')).not.toBeInTheDocument();
    expect(screen.getByText('新建任务')).toBeInTheDocument();
  });

  it('过期的响应不会覆盖后来输入的关键词', async () => {
    let resolveOld: (value: SearchResult) => void = () => {};
    api.searchAll.mockImplementationOnce(
      () =>
        new Promise<SearchResult>((resolve) => {
          resolveOld = resolve;
        }),
    );
    api.searchAll.mockResolvedValue({ tasks: [], habits: [], journal: [], goals: [] });
    render(<CommandPalette />);

    typeQuery('旧词');
    await settleSearch();
    typeQuery('新词');
    await settleSearch();

    await act(async () => {
      resolveOld(searchResult);
    });

    expect(screen.queryByText('整理季度复盘材料')).not.toBeInTheDocument();
    expect(screen.getByText('没有匹配的结果')).toBeInTheDocument();
  });

  it('搜索失败时给出提示，名称匹配的本地命令仍然可用', async () => {
    api.searchAll.mockRejectedValue(new Error('网络异常'));
    render(<CommandPalette />);

    typeQuery('复盘');
    await settleSearch();

    expect(screen.getByRole('status')).toHaveTextContent('搜索暂时不可用：网络异常');
    expect(screen.getByText('今日复盘')).toBeInTheDocument();
  });

  it('选择日记结果会切到日记视图并定位到那一天', async () => {
    api.searchAll.mockResolvedValue(searchResult);
    render(<CommandPalette />);

    typeQuery('复盘');
    await settleSearch();
    fireEvent.click(screen.getByText('2026-12-09'));

    const state = useAppStore.getState();
    expect(state.activeView).toBe('journal');
    expect(state.journalTargetDate).toBe('2026-12-09');
    expect(state.commandOpen).toBe(false);
  });

  it('选择任务结果会打开该任务的编辑器', async () => {
    api.searchAll.mockResolvedValue(searchResult);
    render(<CommandPalette />);

    typeQuery('复盘');
    await settleSearch();
    fireEvent.click(screen.getByText('整理季度复盘材料'));

    expect(useAppStore.getState().editor.taskId).toBe('task-1');
    expect(useAppStore.getState().editor.open).toBe(true);
    expect(useAppStore.getState().commandOpen).toBe(false);
  });

  it('上下键移动选中项，回车执行当前选中的那一项', async () => {
    api.searchAll.mockResolvedValue(searchResult);
    render(<CommandPalette />);

    typeQuery('复盘');
    await settleSearch();
    // 第一项是任务，第二项是习惯；按一次向下后回车应执行习惯那一项
    fireEvent.keyDown(screen.getByLabelText('搜索任务或命令'), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByLabelText('搜索任务或命令'), { key: 'Enter' });

    expect(useAppStore.getState().activeView).toBe('habits');
    expect(useAppStore.getState().editor.taskId).toBeNull();
  });

  it('按 Esc 关闭面板', () => {
    render(<CommandPalette />);

    fireEvent.keyDown(screen.getByLabelText('搜索任务或命令'), { key: 'Escape' });

    expect(useAppStore.getState().commandOpen).toBe(false);
  });

  it('没有待办任务时不出现专注操作', () => {
    render(<CommandPalette />);

    expect(screen.queryByText(/专注/)).not.toBeInTheDocument();
  });

  it('专注操作：没有进行中的专注时开始 25 分钟，进行中时变为停止', () => {
    useAppStore.setState({ tasks: [pendingTask()] });
    const { unmount } = render(<CommandPalette />);

    const start = screen.getByRole('button', { name: /开始专注 25 分钟/ });
    expect(start).toHaveTextContent('专注「客户回访」');
    fireEvent.click(start);

    const running = useAppStore.getState().focus;
    expect(running?.taskId).toBe('pending-1');
    expect(running?.durationMs).toBe(25 * 60_000);

    unmount();
    useAppStore.setState({ commandOpen: true });
    render(<CommandPalette />);
    fireEvent.click(screen.getByRole('button', { name: /停止专注：客户回访/ }));

    expect(useAppStore.getState().focus).toBeNull();
  });
});
