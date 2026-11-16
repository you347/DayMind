import { describe, expect, it } from 'vitest';
import type { TaskData } from '../app/types';
import {
  CHUNK_DUE_WINDOW_MS,
  chunkKey,
  chunkReminderText,
  collectChunkReminders,
} from './chunkReminders';

const CREATED_AT = '2026-11-16T09:00:00.000Z';
const CREATED = Date.parse(CREATED_AT);

function makeTask(overrides: Partial<TaskData> = {}): TaskData {
  return {
    id: 'task-1',
    createdAt: CREATED_AT,
    date: '2026-11-16',
    time: '09:00',
    title: '写周报',
    desc: '',
    color: 'blue',
    icon: 'Briefcase',
    completed: false,
    estimatedMinutes: 60,
    ...overrides,
  };
}

describe('collectChunkReminders', () => {
  it('未到 5% 节点时不提醒也不记账', () => {
    const result = collectChunkReminders([makeTask()], new Set(), CREATED + 60_000);
    expect(result.due).toBeNull();
    expect(result.consumed).toEqual([]);
  });

  it('到达 5% 节点时提醒一次并记账', () => {
    // 60 分钟的 5% = 3 分钟
    const result = collectChunkReminders([makeTask()], new Set(), CREATED + 3 * 60_000);
    expect(result.due?.percent).toBe(5);
    expect(result.consumed).toEqual([chunkKey('task-1', 5)]);
    expect(chunkReminderText(result.due!)).toContain('写周报');
    expect(chunkReminderText(result.due!)).toContain('3 分钟');
  });

  it('已提醒过的节点不会重复触发', () => {
    const notified = new Set([chunkKey('task-1', 5), chunkKey('task-1', 10), chunkKey('task-1', 25)]);
    const result = collectChunkReminders([makeTask()], notified, CREATED + 30 * 60_000);
    // 30 分钟刚好到 50% 节点，只应触发 50%
    expect(result.due?.percent).toBe(50);
    expect(result.consumed).toEqual([chunkKey('task-1', 50)]);
  });

  it('已完成的任务不提醒', () => {
    const result = collectChunkReminders([makeTask({ completed: true })], new Set(), CREATED + 60 * 60_000);
    expect(result.due).toBeNull();
    expect(result.consumed).toEqual([]);
  });

  it('没有预计时长的任务不提醒', () => {
    const result = collectChunkReminders(
      [makeTask({ estimatedMinutes: undefined })],
      new Set(),
      CREATED + 60 * 60_000,
    );
    expect(result.due).toBeNull();
    expect(result.consumed).toEqual([]);
  });

  it('积压多个节点时只弹最新一个，其余仅记账', () => {
    const result = collectChunkReminders([makeTask()], new Set(), CREATED + 31 * 60_000);
    expect(result.due?.percent).toBe(50);
    expect(result.consumed).toHaveLength(4);
  });

  it('超过提醒窗口的节点只记账不弹窗', () => {
    const late = CREATED + 30 * 60_000 + CHUNK_DUE_WINDOW_MS + 1000;
    const result = collectChunkReminders([makeTask()], new Set(), late);
    expect(result.due).toBeNull();
    expect(result.consumed).toHaveLength(4);
  });

  it('超过 24 小时的任务不再追提醒', () => {
    const result = collectChunkReminders([makeTask()], new Set(), CREATED + 25 * 60 * 60_000);
    expect(result.due).toBeNull();
    expect(result.consumed).toEqual([]);
  });
});
