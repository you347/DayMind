// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TaskEditor from '../TaskEditor';
import { useAppStore } from '../../store/useAppStore';
import { createSubtask, createTask, patchSubtask, patchTask } from '../../../lib/api';
import type { TaskData } from '../../types';

// 网络层全部替换为 mock，组件测试不发真实请求
vi.mock('../../../lib/api', () => ({
  createTask: vi.fn(),
  patchTask: vi.fn(),
  deleteTask: vi.fn(),
  createSubtask: vi.fn(),
  patchSubtask: vi.fn(),
  deleteSubtask: vi.fn(),
  requestState: vi.fn(),
  logoutAccount: vi.fn(),
  patchPreferences: vi.fn(),
  // 任务编辑器内嵌 GoalPicker，挂载时会拉一次目标列表
  fetchGoals: vi.fn().mockResolvedValue({ goals: [] }),
  createGoal: vi.fn(),
}));

const existingTask: TaskData = {
  id: 'task-1',
  date: '2026-11-17',
  time: '09:00',
  title: '写周报',
  desc: '',
  color: 'blue',
  icon: 'FileText',
  completed: false,
  priority: 'medium',
  estimatedMinutes: 30,
  reminderAt: null,
  subtasks: [
    { id: 'sub-1', taskId: 'task-1', title: '买牛奶', completed: false, position: 0 },
  ],
};

function openNewTaskEditor() {
  useAppStore.setState({
    tasks: [],
    editor: { open: true, taskId: null, defaultDate: '2026-11-17' },
  });
}

function openExistingTaskEditor() {
  useAppStore.setState({
    tasks: [existingTask],
    editor: { open: true, taskId: 'task-1', defaultDate: '2026-11-17' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({
    tasks: [],
    editor: { open: false, taskId: null, defaultDate: null },
  });
});

afterEach(cleanup);

describe('TaskEditor 新建任务', () => {
  it('标题为空时显示「请填写任务名称」，且不触发任何写接口', async () => {
    const user = userEvent.setup();
    openNewTaskEditor();
    render(<TaskEditor />);

    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(screen.getByText('请填写任务名称')).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
    expect(patchTask).not.toHaveBeenCalled();
    // 弹窗保持打开，用户可继续修改
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('填写标题、日期与时间后保存：按草稿调用 createTask 并关闭弹窗', async () => {
    const user = userEvent.setup();
    vi.mocked(createTask).mockResolvedValue([
      { ...existingTask, id: 'task-new', title: '整理周报', date: '2026-11-18', time: '09:30' },
    ]);
    openNewTaskEditor();
    render(<TaskEditor />);

    await user.type(screen.getByLabelText('任务名称'), '整理周报');
    fireEvent.change(screen.getByLabelText('日期'), { target: { value: '2026-11-18' } });
    fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '09:30' } });
    await user.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '整理周报',
          date: '2026-11-18',
          time: '09:30',
          priority: 'medium',
          reminderAt: null,
        }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('日期被清空时提示「请填写日期与时间」且不写入', async () => {
    const user = userEvent.setup();
    openNewTaskEditor();
    render(<TaskEditor />);

    await user.type(screen.getByLabelText('任务名称'), '整理周报');
    fireEvent.change(screen.getByLabelText('日期'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: '保存' }));

    expect(screen.getByText('请填写日期与时间')).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
  });
});

describe('TaskEditor 编辑任务', () => {
  it('编辑已有任务时调用 patchTask 而不是 createTask', async () => {
    const user = userEvent.setup();
    vi.mocked(patchTask).mockResolvedValue({ ...existingTask, title: '写月报' });
    openExistingTaskEditor();
    render(<TaskEditor />);

    expect(screen.getByRole('heading', { name: '编辑任务' })).toBeInTheDocument();

    const titleInput = screen.getByLabelText('任务名称');
    await user.clear(titleInput);
    await user.type(titleInput, '写月报');
    await user.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() =>
      expect(patchTask).toHaveBeenCalledWith('task-1', expect.objectContaining({ title: '写月报' })),
    );
    expect(createTask).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('TaskEditor 子任务', () => {
  it('子任务输入框回车调用 createSubtask 并清空输入', async () => {
    const user = userEvent.setup();
    vi.mocked(createSubtask).mockResolvedValue({
      ...existingTask,
      subtasks: [
        ...existingTask.subtasks!,
        { id: 'sub-2', taskId: 'task-1', title: '发送邮件', completed: false, position: 1 },
      ],
    });
    openExistingTaskEditor();
    render(<TaskEditor />);

    const subInput = screen.getByLabelText('新子任务名称');
    await user.type(subInput, '发送邮件{Enter}');

    await waitFor(() => expect(createSubtask).toHaveBeenCalledWith('task-1', '发送邮件'));
    expect(subInput).toHaveValue('');
  });

  it('点击勾选调用 patchSubtask 并显示已完成状态', async () => {
    const user = userEvent.setup();
    vi.mocked(patchSubtask).mockResolvedValue({
      ...existingTask,
      subtasks: [{ ...existingTask.subtasks![0], completed: true }],
    });
    openExistingTaskEditor();
    render(<TaskEditor />);

    await user.click(screen.getByRole('button', { name: '完成：买牛奶' }));

    await waitFor(() => expect(patchSubtask).toHaveBeenCalledWith('sub-1', { completed: true }));
    // 勾选后 aria-label 变为取消完成，是用户可见的状态变化
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '取消完成：买牛奶' })).toBeInTheDocument(),
    );
    expect(createSubtask).not.toHaveBeenCalled();
  });
});
