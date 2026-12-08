'use client';
import { useState, type FormEvent } from 'react';
import {
  AtSign,
  BadgeCheck,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  ShieldCheck,
} from 'lucide-react';
import {
  changePassword,
  confirmEmailVerification,
  sendEmailVerification,
} from '../../lib/api';
import { useAppStore } from '../store/useAppStore';

const inputClass =
  'w-full bg-white/70 border border-white rounded-xl px-3 py-2 text-sm font-medium text-slate-800 outline-none focus:border-blue-400 transition-colors';

export default function AccountSection() {
  const account = useAppStore((state) => state.account);
  const logout = useAppStore((state) => state.logout);
  const setAccount = useAppStore((state) => state.setAccount);

  // 修改密码
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordDone, setPasswordDone] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);

  // 邮箱验证
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifySent, setVerifySent] = useState(false);
  const [code, setCode] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);

  const verified = account?.emailVerified ?? false;

  const handleSendCode = async () => {
    if (verifyBusy) return;
    setVerifyError(null);
    setVerifyNotice(null);
    setVerifyBusy(true);
    try {
      const result = await sendEmailVerification();
      setVerifySent(true);
      setVerifyNotice(`验证码已发送到 ${result.email}，10 分钟内有效`);
    } catch (cause) {
      setVerifyError(cause instanceof Error ? cause.message : '发送失败，请稍后重试');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleConfirmCode = async (event: FormEvent) => {
    event.preventDefault();
    if (verifyBusy) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setVerifyError('请输入 6 位数字验证码');
      return;
    }

    setVerifyError(null);
    setVerifyBusy(true);
    try {
      await confirmEmailVerification(code.trim());
      if (account) setAccount({ ...account, emailVerified: true });
      setVerifyOpen(false);
      setVerifySent(false);
      setCode('');
      setVerifyNotice('邮箱已验证，忘记密码时可以用它重置。');
    } catch (cause) {
      setVerifyError(cause instanceof Error ? cause.message : '验证失败，请稍后重试');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (passwordBusy) return;

    if (newPassword.length < 8) {
      setPasswordError('新密码至少 8 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('两次输入的新密码不一致');
      return;
    }

    setPasswordError(null);
    setPasswordBusy(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setPasswordDone(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordOpen(false);
    } catch (cause) {
      setPasswordError(cause instanceof Error ? cause.message : '修改密码失败，请稍后重试');
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <div className="p-2.5 bg-indigo-100 text-indigo-600 rounded-xl shrink-0">
            <ShieldCheck size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-sm font-bold text-slate-700">账号</p>
              {verified ? (
                <span className="flex items-center gap-1 text-[10px] font-bold text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
                  <BadgeCheck size={11} /> 已验证
                </span>
              ) : (
                <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
                  未验证
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 min-w-0">
              <AtSign size={12} className="shrink-0" />
              <span className="truncate">{account?.username ?? '加载中…'}</span>
            </p>
            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 min-w-0">
              <Mail size={12} className="shrink-0" />
              <span className="truncate">{account?.email ?? '加载中…'}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {!verified && (
            <button
              type="button"
              onClick={() => {
                setVerifyOpen((value) => !value);
                setVerifyError(null);
                setVerifyNotice(null);
              }}
              aria-expanded={verifyOpen}
              aria-controls="email-verify-panel"
              className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 hover:text-emerald-700 px-3 py-2 rounded-xl hover:bg-emerald-50 transition-colors"
            >
              <MailCheck size={14} />
              验证邮箱
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPasswordOpen((value) => !value);
              setPasswordError(null);
              setPasswordDone(false);
            }}
            className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-blue-600 px-3 py-2 rounded-xl hover:bg-white/70 transition-colors"
          >
            <KeyRound size={14} />
            修改密码
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex items-center gap-1.5 text-xs font-bold text-rose-500 hover:text-rose-600 px-3 py-2 rounded-xl hover:bg-rose-50 transition-colors"
          >
            <LogOut size={14} />
            退出登录
          </button>
        </div>
      </div>

      {passwordDone && (
        <p role="status" className="text-xs font-bold text-green-600">
          密码已更新，其它设备上的登录已失效。
        </p>
      )}

      {verifyNotice && (
        <p role="status" className="text-xs font-bold text-slate-500">
          {verifyNotice}
        </p>
      )}

      {verifyOpen && !verified && (
        <div id="email-verify-panel" className="space-y-3 pt-4 border-t border-white/70">
          <p className="text-xs text-slate-500 leading-relaxed">
            验证后，忘记密码时可以通过这个邮箱接收重置验证码。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSendCode()}
              disabled={verifyBusy}
              className="flex items-center gap-1.5 text-xs font-bold text-[var(--on-accent)] bg-emerald-600 hover:bg-emerald-700 px-4 py-2 rounded-xl transition-colors disabled:opacity-50"
            >
              {verifyBusy && !verifySent && <Loader2 size={13} className="animate-spin" />}
              {verifySent ? '重新发送验证码' : '发送验证码'}
            </button>
          </div>

          {verifySent && (
            <form onSubmit={handleConfirmCode} className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="text-[11px] font-bold text-slate-500">验证码</span>
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="6 位数字"
                  aria-label="邮箱验证码"
                  className={`${inputClass} mt-1 w-32 tracking-[0.3em]`}
                />
              </label>
              <button
                type="submit"
                disabled={verifyBusy || code.length !== 6}
                className="bg-blue-600 text-[var(--on-accent)] text-xs font-bold px-4 py-2.5 rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center gap-1.5"
              >
                {verifyBusy && <Loader2 size={13} className="animate-spin" />}
                确认验证
              </button>
            </form>
          )}

          {verifyError && (
            <p role="alert" className="text-xs font-bold text-rose-500">
              {verifyError}
            </p>
          )}
        </div>
      )}

      {passwordOpen && (
        <form onSubmit={handleChangePassword} className="space-y-3 pt-4 border-t border-white/70">
          <label className="block">
            <span className="text-[11px] font-bold text-slate-500">当前密码</span>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              className={`${inputClass} mt-1`}
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-bold text-slate-500">新密码</span>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                placeholder="至少 8 位"
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-bold text-slate-500">确认新密码</span>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                className={`${inputClass} mt-1`}
              />
            </label>
          </div>

          {passwordError && (
            <p role="alert" className="text-xs font-bold text-rose-500">
              {passwordError}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={passwordBusy || !currentPassword || !newPassword}
              className="bg-blue-600 text-[var(--on-accent)] text-xs font-bold px-4 py-2 rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center gap-1.5"
            >
              {passwordBusy && <Loader2 size={13} className="animate-spin" />}
              {passwordBusy ? '保存中…' : '保存新密码'}
            </button>
            <button
              type="button"
              onClick={() => setPasswordOpen(false)}
              className="text-xs font-bold text-slate-500 px-3 py-2 rounded-xl hover:bg-white/70 transition-colors"
            >
              取消
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
