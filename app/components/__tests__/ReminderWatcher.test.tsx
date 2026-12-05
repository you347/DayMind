// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import ReminderWatcher from '../ReminderWatcher';
import { useAppStore } from '../../store/useAppStore';
import type { TaskData } from '../../types';

const basePreferences = {
  displayName: 'QA',
  tone: 35,
  detailed: false,
  reminderSound: false,
  city: '',
  latitude: null,
  longitude: null,
  confirmBeforeApply: true,
};

function task(overrides: Partial<TaskData>): TaskData {
  return {
    id: 'task-1',
    date: '2026-11-17',
    time: '09:58',
    title: '写周报',
    desc: '',
    color: 'blue',
    icon: 'FileText',
    completed: false,
    reminderAt: '2026-11-17T09:58:00',
    ...overrides,
  };
}

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => storage.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => storage.set(key, value)),
    removeItem: vi.fn((key: string) => storage.delete(key)),
    clear: vi.fn(() => storage.clear()),
  });
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-17T10:00:00'));
  useAppStore.setState({ tasks: [], preferences: { ...basePreferences } });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('ReminderWatcher 到点提醒', () => {
  it('到期 5 分钟内的任务触发一次 toast，同一 reminderAt 第二次轮询不再触发', () => {
    useAppStore.setState({ tasks: [task({})] });
    render(<ReminderWatcher />);

    expect(screen.getByRole('status')).toHaveTextContent('该做「写周报」了（09:58）');

    // 8 秒后 toast 自动消失，避免后续断言被同一条 toast 干扰
    act(() => {
      vi.advanceTimersByTime(8_100);
    });
    expect(screen.queryByRole('status')).toBeNull();

    // 跨过 30 秒轮询点：同一 reminderAt 已记录，不应再次提醒
    act(() => {
      vi.advanceTimersByTime(24_000);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('已完成任务即使到期也不提醒', () => {
    useAppStore.setState({ tasks: [task({ completed: true })] });
    render(<ReminderWatcher />);

    expect(screen.queryByRole('status')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('超出 5 分钟窗口的历史提醒不补发 toast', () => {
    useAppStore.setState({ tasks: [task({ reminderAt: '2026-11-17T09:45:00' })] });
    render(<ReminderWatcher />);

    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('ReminderWatcher 可访问性', () => {
  it('容器不是 live region，只有文字播报；稍后提醒按钮带任务名', () => {
    useAppStore.setState({ tasks: [task({})] });
    render(<ReminderWatcher />);

    expect(screen.getByRole('group', { name: '任务提醒' })).toBeInTheDocument();

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(status).toHaveTextContent('该做「写周报」了（09:58）');

    // 可见文案「5 分钟后」必须包含在无障碍名称里（WCAG 2.5.3 label in name）
    const snooze = screen.getByRole('button', { name: '5 分钟后再次提醒「写周报」' });
    expect(snooze).toHaveTextContent('5 分钟后');
    expect(screen.getByRole('button', { name: '关闭提醒' })).toBeInTheDocument();
  });
});
