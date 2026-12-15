import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../useAppStore';
import { ApiError } from '../../../lib/api';
import type { Account, TaskData } from '../../types';

const api = vi.hoisted(() => ({ requestState: vi.fn() }));

vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>();
  return { ...actual, requestState: api.requestState };
});

const ACCOUNT: Account = { id: 'u1', username: 'dev', email: 'dev@daymind.local', emailVerified: true };
const TASK: TaskData = {
  id: 't1',
  date: '2026-12-15',
  time: '09:30',
  title: '写周报',
  desc: '',
  color: 'blue',
  icon: 'Sparkles',
  completed: false,
  priority: 'medium',
};

function snapshot() {
  const current = useAppStore.getState();
  return {
    tasks: current.tasks,
    notifications: [],
    chatHistory: [],
    preferences: current.preferences,
    energy: current.energy,
    mood: current.mood,
    account: current.account,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  useAppStore.setState({ ready: true, loadError: null, account: ACCOUNT, tasks: [TASK] });
});

describe('启动快照与会话失效', () => {
  it('正常拉取后写入账号与数据', async () => {
    api.requestState.mockResolvedValue({ ...snapshot(), account: ACCOUNT });

    await useAppStore.getState().bootstrap();

    expect(useAppStore.getState().account).toEqual(ACCOUNT);
    expect(useAppStore.getState().loadError).toBeNull();
  });

  it('会话失效（401）时清空账号：灵动岛悬浮窗靠它切换到未登录提示', async () => {
    api.requestState.mockRejectedValue(new ApiError('UNAUTHORIZED', 401, '请先登录'));

    await useAppStore.getState().bootstrap();

    const state = useAppStore.getState();
    expect(state.ready).toBe(true);
    expect(state.account).toBeNull();
    expect(state.loadError).toBe('请先登录');
  });

  it('网络故障时保留账号与已有数据，只记录错误', async () => {
    api.requestState.mockRejectedValue(new Error('网络连接失败，请检查网络后重试'));

    await useAppStore.getState().bootstrap();

    const state = useAppStore.getState();
    expect(state.account).toEqual(ACCOUNT);
    expect(state.tasks).toEqual([TASK]);
    expect(state.loadError).toBe('网络连接失败，请检查网络后重试');
  });
});
