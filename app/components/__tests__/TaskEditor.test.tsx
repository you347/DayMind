// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

/**
 * 编辑器同时渲染两份表单：768px 以下用底部抽屉，以上用居中对话框，靠样式断点二选一。
 * jsdom 不加载样式，两份都在文档里，所以对表单元素的查询一律限定在桌面端对话框内。
 */
function desktopDialog() {
  const title = document.getElementById('task-editor-title');
  const dialog = title?.closest('[role="dialog"]');
  if (!(dialog instanceof HTMLElement)) throw new Error('桌面端对话框没有渲染');
  return within(dialog);
}

/** 移动端抽屉背后那层遮罩，点击它会请求关闭编辑器 */
function mobileBackdrop(): HTMLElement {
  const backdrop = document.querySelector('.dm-sheet-backdrop');
  if (!(backdrop instanceof HTMLElement)) throw new Error('移动端抽屉的遮罩没有渲染');
  return backdrop;
}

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

type ConfirmSpy = MockInstance<Window['confirm']>;

let confirmSpy: ConfirmSpy | undefined;

/** 侦听「未保存的修改」确认框；用例结束后只还原这一处 */
function spyConfirm(): ConfirmSpy {
  confirmSpy = vi.spyOn(window, 'confirm');
  return confirmSpy;
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({
    tasks: [],
    editor: { open: false, taskId: null, defaultDate: null },
  });
});

afterEach(() => {
  cleanup();
  // 不能用 vi.restoreAllMocks：它会把模块模拟里预设的返回值（如目标列表）一并清掉
  confirmSpy?.mockRestore();
  confirmSpy = undefined;
});

describe('TaskEditor 新建任务', () => {
  it('标题为空时显示「请填写任务名称」，且不触发任何写接口', async () => {
    const user = userEvent.setup();
    openNewTaskEditor();
    render(<TaskEditor />);

    await user.click(desktopDialog().getByRole('button', { name: '保存' }));

    expect(desktopDialog().getByText('请填写任务名称')).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
    expect(patchTask).not.toHaveBeenCalled();
    // 弹窗保持打开，用户可继续修改
    expect(desktopDialog().getByRole('button', { name: '保存' })).toBeInTheDocument();
  });

  it('填写标题、日期与时间后保存：按草稿调用 createTask 并关闭弹窗', async () => {
    const user = userEvent.setup();
    vi.mocked(createTask).mockResolvedValue([
      { ...existingTask, id: 'task-new', title: '整理周报', date: '2026-11-18', time: '09:30' },
    ]);
    openNewTaskEditor();
    render(<TaskEditor />);

    const dialog = desktopDialog();
    await user.type(dialog.getByLabelText('任务名称'), '整理周报');
    fireEvent.change(dialog.getByLabelText('日期'), { target: { value: '2026-11-18' } });
    fireEvent.change(dialog.getByLabelText('开始时间'), { target: { value: '09:30' } });
    await user.click(dialog.getByRole('button', { name: '保存' }));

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

    const dialog = desktopDialog();
    await user.type(dialog.getByLabelText('任务名称'), '整理周报');
    fireEvent.change(dialog.getByLabelText('日期'), { target: { value: '' } });
    await user.click(dialog.getByRole('button', { name: '保存' }));

    expect(desktopDialog().getByText('请填写日期与时间')).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
  });
});

describe('TaskEditor 未保存的修改', () => {
  it('没有改动时点击遮罩直接关闭，不弹出确认', async () => {
    openNewTaskEditor();
    render(<TaskEditor />);
    const confirm = spyConfirm();

    fireEvent.click(mobileBackdrop());

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('有改动时点击遮罩先确认：选择取消则保留编辑内容，选择确定才关闭', async () => {
    const user = userEvent.setup();
    openNewTaskEditor();
    render(<TaskEditor />);
    const confirm = spyConfirm();
    confirm.mockReturnValue(false);

    await user.type(desktopDialog().getByLabelText('任务名称'), '整理周报');
    fireEvent.click(mobileBackdrop());

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith('有未保存的修改，确定关闭吗？');
    // 取消后编辑器仍在，已经填写的内容没有丢
    expect(desktopDialog().getByLabelText('任务名称')).toHaveValue('整理周报');

    confirm.mockReturnValue(true);
    fireEvent.click(mobileBackdrop());

    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(createTask).not.toHaveBeenCalled();
  });

  it('内容改回原样后视为没有改动，不再提示', async () => {
    const user = userEvent.setup();
    openExistingTaskEditor();
    render(<TaskEditor />);
    const confirm = spyConfirm();
    const titleInput = desktopDialog().getByLabelText('任务名称');

    await user.clear(titleInput);
    await user.type(titleInput, '写周报');
    fireEvent.click(mobileBackdrop());

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('TaskEditor 编辑任务', () => {
  it('编辑已有任务时调用 patchTask 而不是 createTask', async () => {
    const user = userEvent.setup();
    vi.mocked(patchTask).mockResolvedValue({ ...existingTask, title: '写月报' });
    openExistingTaskEditor();
    render(<TaskEditor />);

    const dialog = desktopDialog();
    expect(dialog.getByRole('heading', { name: '编辑任务' })).toBeInTheDocument();

    const titleInput = dialog.getByLabelText('任务名称');
    await user.clear(titleInput);
    await user.type(titleInput, '写月报');
    await user.click(dialog.getByRole('button', { name: '保存' }));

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

    const subInput = desktopDialog().getByLabelText('新子任务名称');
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

    const dialog = desktopDialog();
    await user.click(dialog.getByRole('button', { name: '完成：买牛奶' }));

    await waitFor(() => expect(patchSubtask).toHaveBeenCalledWith('sub-1', { completed: true }));
    // 勾选后 aria-label 变为取消完成，是用户可见的状态变化
    await waitFor(() =>
      expect(desktopDialog().getByRole('button', { name: '取消完成：买牛奶' })).toBeInTheDocument(),
    );
    expect(createSubtask).not.toHaveBeenCalled();
  });
});
