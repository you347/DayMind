// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AccountSection from '../AccountSection';
import { useAppStore } from '../../store/useAppStore';
import { confirmEmailVerification, sendEmailVerification } from '../../../lib/api';

// 邮箱验证的网络调用全部 mock
vi.mock('../../../lib/api', () => ({
  sendEmailVerification: vi.fn(),
  confirmEmailVerification: vi.fn(),
  changePassword: vi.fn(),
  requestState: vi.fn(),
  logoutAccount: vi.fn(),
  patchPreferences: vi.fn(),
}));

const unverifiedAccount = {
  id: 'u1',
  username: 'qa-user',
  email: 'qa@example.com',
  emailVerified: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ account: { ...unverifiedAccount } });
  vi.mocked(sendEmailVerification).mockResolvedValue({ sent: true, email: 'qa@example.com' });
  vi.mocked(confirmEmailVerification).mockResolvedValue({
    user: { id: 'u1', username: 'qa-user', email: 'qa@example.com', displayName: 'QA', emailVerified: true },
  });
});

afterEach(cleanup);

describe('AccountSection 邮箱验证', () => {
  it('未验证账号显示「验证邮箱」，点击后出现「发送验证码」', async () => {
    const user = userEvent.setup();
    render(<AccountSection />);

    expect(screen.getByText('未验证')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '发送验证码' })).toBeNull();

    await user.click(screen.getByRole('button', { name: '验证邮箱' }));

    expect(screen.getByRole('button', { name: '发送验证码' })).toBeInTheDocument();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it('发送验证码后可输入 6 位码，确认后调用 confirmEmailVerification 并写入账号状态', async () => {
    const user = userEvent.setup();
    render(<AccountSection />);

    await user.click(screen.getByRole('button', { name: '验证邮箱' }));
    await user.click(screen.getByRole('button', { name: '发送验证码' }));

    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText('验证码已发送到 qa@example.com，10 分钟内有效'),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('邮箱验证码'), '654321');
    await user.click(screen.getByRole('button', { name: '确认验证' }));

    expect(confirmEmailVerification).toHaveBeenCalledWith('654321');
    await waitFor(() => expect(useAppStore.getState().account?.emailVerified).toBe(true));
    expect(screen.getByText('已验证')).toBeInTheDocument();
  });

  it('已验证账号不显示「验证邮箱」入口', () => {
    useAppStore.setState({
      account: { id: 'u1', username: 'qa-user', email: 'qa@example.com', emailVerified: true },
    });
    render(<AccountSection />);

    expect(screen.getByText('已验证')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '验证邮箱' })).toBeNull();
  });
});
