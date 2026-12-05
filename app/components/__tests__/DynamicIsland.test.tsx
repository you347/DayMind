// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DynamicIsland from '../DynamicIsland';
import { useAppStore } from '../../store/useAppStore';
import type { NotificationData } from '../../types';

const api = vi.hoisted(() => ({
  fetchHabits: vi.fn(),
  toggleHabitCheck: vi.fn(),
  dismissNotification: vi.fn(),
}));

vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>();
  return {
    ...actual,
    fetchHabits: api.fetchHabits,
    toggleHabitCheck: api.toggleHabitCheck,
    dismissNotification: api.dismissNotification,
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

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', {
    getItem: vi.fn(() => null),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    clear: vi.fn(),
  });
  api.fetchHabits.mockResolvedValue([]);
  api.dismissNotification.mockResolvedValue({ id: 'n1', read: true });
  useAppStore.setState({ tasks: [], notifications: [notification] });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DynamicIsland 通知', () => {
  it('idle 展示最新通知，点击展开面板并可标记已读', async () => {
    render(<DynamicIsland />);

    const island = screen.getByTestId('dynamic-island');
    expect(island).toHaveTextContent(notification.title);
    expect(island).toHaveTextContent('Verbot 提醒');

    fireEvent.keyDown(island, { key: 'Enter' });
    expect(await screen.findByText(notification.body)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(useAppStore.getState().notifications).toEqual([]));
    expect(api.dismissNotification).toHaveBeenCalledWith('n1');
  });
});
