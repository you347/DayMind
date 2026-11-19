// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AuthForm from '../../login/AuthForm';
import {
  loginAccount,
  loginWithCode,
  registerAccount,
  requestLoginCode,
  requestPasswordReset,
  requestRegisterCode,
  resetPassword,
} from '../../../lib/api';

// 登录页所有网络调用都走 mock，不产生真实请求
vi.mock('../../../lib/api', () => ({
  loginAccount: vi.fn(),
  loginWithCode: vi.fn(),
  registerAccount: vi.fn(),
  requestLoginCode: vi.fn(),
  requestRegisterCode: vi.fn(),
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
}));

const assign = vi.fn();

const account = {
  id: 'u1',
  username: 'xiaoman',
  email: 'qa@example.com',
  displayName: 'QA',
  emailVerified: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loginAccount).mockResolvedValue({ user: account });
  vi.mocked(loginWithCode).mockResolvedValue({ user: account });
  vi.mocked(registerAccount).mockResolvedValue({ user: { ...account, emailVerified: true } });
  vi.mocked(requestLoginCode).mockResolvedValue({ sent: true, email: 'qa@example.com' });
  vi.mocked(requestRegisterCode).mockResolvedValue({ sent: true, email: 'qa@example.com' });
  vi.mocked(requestPasswordReset).mockResolvedValue({ sent: true });
  vi.mocked(resetPassword).mockResolvedValue({ reset: true });
  // 登录成功依赖整页跳转：替换 location，避免 jsdom 报 “Not implemented: navigation”
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, assign },
  });
});

afterEach(cleanup);

describe('AuthForm 密码登录', () => {
  it('账号 + 密码调用 loginAccount，成功后整页跳转首页', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.type(screen.getByLabelText('账号或邮箱'), 'xiaoman');
    await user.type(screen.getByLabelText('密码'), 'secret123');
    await user.click(screen.getByRole('button', { name: '登录' }));

    expect(loginAccount).toHaveBeenCalledWith({
      identifier: 'xiaoman',
      password: 'secret123',
    });
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
  });

  it('也接受邮箱作为登录账号', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.type(screen.getByLabelText('账号或邮箱'), 'qa@example.com');
    await user.type(screen.getByLabelText('密码'), 'secret123');
    await user.click(screen.getByRole('button', { name: '登录' }));

    expect(loginAccount).toHaveBeenCalledWith({
      identifier: 'qa@example.com',
      password: 'secret123',
    });
  });
});

describe('AuthForm 验证码登录', () => {
  it('切换登录方式后发送验证码调用 requestLoginCode', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('button', { name: '邮箱验证码' }));
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.click(screen.getByRole('button', { name: '发送验证码' }));

    expect(requestLoginCode).toHaveBeenCalledWith('qa@example.com');
    expect(await screen.findByText('登录验证码已发送，10 分钟内有效。')).toBeInTheDocument();
  });

  it('邮箱 + 验证码提交调用 loginWithCode', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('button', { name: '邮箱验证码' }));
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.type(screen.getByLabelText('邮箱验证码'), '123456');
    await user.click(screen.getByRole('button', { name: '验证码登录' }));

    expect(loginWithCode).toHaveBeenCalledWith({ email: 'qa@example.com', code: '123456' });
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
  });
});

describe('AuthForm 注册', () => {
  it('四个字段齐全时提交调用 registerAccount', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('tab', { name: '注册' }));
    await user.type(screen.getByLabelText('账号'), 'Xiaoman');
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.type(screen.getByLabelText('密码'), 'secret123');
    await user.type(screen.getByLabelText('邮箱验证码'), '123456');
    await user.click(screen.getByRole('button', { name: '创建账号' }));

    expect(registerAccount).toHaveBeenCalledWith({
      username: 'Xiaoman',
      email: 'qa@example.com',
      password: 'secret123',
      code: '123456',
    });
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
  });

  it('发送注册验证码时带上账号，便于提前发现重名', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('tab', { name: '注册' }));
    await user.type(screen.getByLabelText('账号'), 'xiaoman');
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.click(screen.getByRole('button', { name: '发送验证码' }));

    expect(requestRegisterCode).toHaveBeenCalledWith({
      username: 'xiaoman',
      email: 'qa@example.com',
    });
  });

  it('验证码不足 6 位时提交按钮禁用，不会调用 registerAccount', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('tab', { name: '注册' }));
    await user.type(screen.getByLabelText('账号'), 'xiaoman');
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.type(screen.getByLabelText('密码'), 'secret123');
    await user.type(screen.getByLabelText('邮箱验证码'), '123');

    const submit = screen.getByRole('button', { name: '创建账号' });
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(registerAccount).not.toHaveBeenCalled();
  });
});

describe('AuthForm 忘记密码', () => {
  it('切换到忘记密码后发送验证码调用 requestPasswordReset', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('button', { name: '忘记密码？' }));
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.click(screen.getByRole('button', { name: '发送验证码' }));

    expect(requestPasswordReset).toHaveBeenCalledWith('qa@example.com');
    expect(
      await screen.findByText('如果这个邮箱已注册，验证码会在几秒内送达，10 分钟内有效。'),
    ).toBeInTheDocument();
  });

  it('输入 6 位验证码与新密码提交调用 resetPassword 并提示已重置', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('button', { name: '忘记密码？' }));
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.type(screen.getByLabelText('邮箱验证码'), '123456');
    await user.type(screen.getByLabelText('新密码'), 'newpass123');
    await user.click(screen.getByRole('button', { name: '重置密码' }));

    expect(resetPassword).toHaveBeenCalledWith({
      email: 'qa@example.com',
      code: '123456',
      newPassword: 'newpass123',
    });
    expect(await screen.findByText('密码已重置，请用新密码登录。')).toBeInTheDocument();
  });
});

describe('AuthForm 可访问性', () => {
  it('tab 与面板通过 aria-controls / aria-labelledby 关联，方向键可切换', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    const loginTab = screen.getByRole('tab', { name: '登录' });
    const registerTab = screen.getByRole('tab', { name: '注册' });

    expect(loginTab).toHaveAttribute('aria-controls', 'auth-panel');
    expect(loginTab).toHaveAttribute('aria-selected', 'true');
    expect(loginTab).toHaveAttribute('tabindex', '0');
    // 未选中的 tab 不参与 Tab 键序列（roving tabindex）
    expect(registerTab).toHaveAttribute('tabindex', '-1');

    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', 'auth-panel');
    expect(panel).toHaveAttribute('aria-labelledby', 'auth-tab-login');

    loginTab.focus();
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: '注册' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '注册' })).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'auth-tab-register');
  });

  it('登录方式切换用 aria-pressed 表达当前选中项', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    const passwordMode = screen.getByRole('button', { name: '账号密码' });
    const codeMode = screen.getByRole('button', { name: '邮箱验证码' });

    expect(passwordMode).toHaveAttribute('aria-pressed', 'true');
    expect(codeMode).toHaveAttribute('aria-pressed', 'false');

    await user.click(codeMode);

    expect(codeMode).toHaveAttribute('aria-pressed', 'true');
    expect(passwordMode).toHaveAttribute('aria-pressed', 'false');
  });

  it('表单错误通过 aria-describedby 关联到出错字段', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('tab', { name: '注册' }));
    await user.type(screen.getByLabelText('账号'), 'qa');
    await user.type(screen.getByLabelText('邮箱'), 'qa@example.com');
    await user.type(screen.getByLabelText('密码'), 'secret123');
    await user.type(screen.getByLabelText('邮箱验证码'), '123456');
    // 账号只有 2 位：按钮虽然可用，但提交时会被 JS 校验拦住
    await user.click(screen.getByRole('button', { name: '创建账号' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('账号至少 3 个字符');
    expect(alert).toHaveAttribute('id', 'auth-error');

    const username = screen.getByLabelText('账号');
    expect(username).toHaveAttribute('aria-invalid', 'true');
    expect(username).toHaveAttribute('aria-describedby', 'auth-error');
    expect(registerAccount).not.toHaveBeenCalled();
  });

  it('重置密码模式下没有 tablist，面板用可见标题命名', async () => {
    const user = userEvent.setup();
    render(<AuthForm />);

    await user.click(screen.getByRole('button', { name: '忘记密码？' }));

    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('tabpanel', { name: '重置密码' })).toBeInTheDocument();
  });
});
