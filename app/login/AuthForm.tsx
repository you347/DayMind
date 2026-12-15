'use client';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Loader2, Mail, Send, ShieldCheck, Sparkles, User } from 'lucide-react';
import {
  loginAccount,
  loginWithCode,
  registerAccount,
  requestLoginCode,
  requestPasswordReset,
  requestRegisterCode,
  resetPassword,
} from '../../lib/api';

type Mode = 'login' | 'register' | 'reset';
/** 登录方式：密码（账号或邮箱）或邮箱验证码 */
type LoginMethod = 'password' | 'code';
/** 错误归属的字段，用于把提示通过 aria-describedby 关联到具体输入框 */
type FieldId = 'identifier' | 'username' | 'email' | 'password' | 'newPassword' | 'code';

interface FormError {
  message: string;
  field?: FieldId;
}

const inputClass =
  'w-full bg-white/80 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-base md:text-sm text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-colors';

const iconClass =
  'absolute left-3 top-1/2 -translate-y-1/2 text-slate-300 pointer-events-none';

export default function AuthForm() {
  const [mode, setMode] = useState<Mode>('login');
  const [loginMethod, setLoginMethod] = useState<LoginMethod>('password');

  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [code, setCode] = useState('');

  const [codeSent, setCodeSent] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);

  const isRegister = mode === 'register';
  const isReset = mode === 'reset';
  const useCodeLogin = mode === 'login' && loginMethod === 'code';
  /** 哪些模式需要「邮箱 + 验证码」这一组 */
  const needsEmailCode = isRegister || isReset || useCodeLogin;

  const showError = (message: string, field?: FieldId) => setError({ message, field });

  /** 把错误提示与具体输入框关联，读屏用户在字段上能听到原因 */
  const fieldErrorProps = (field: FieldId) =>
    error?.field === field
      ? { 'aria-invalid': true as const, 'aria-describedby': 'auth-error' }
      : {};

  const resetMessages = () => {
    setError(null);
    setNotice(null);
  };

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    resetMessages();
    setPassword('');
    setNewPassword('');
    setCode('');
    setCodeSent(false);
  };

  const switchLoginMethod = (next: LoginMethod) => {
    if (next === loginMethod) return;
    setLoginMethod(next);
    resetMessages();
    setPassword('');
    setCode('');
    setCodeSent(false);
  };

  /** 按当前模式发对应的验证码 */
  const handleSendCode = async () => {
    if (sendingCode) return;
    if (!email.trim()) {
      showError('请先填写邮箱', 'email');
      return;
    }
    if (isRegister && username.trim().length < 3) {
      showError('请先填写账号（至少 3 个字符）', 'username');
      return;
    }

    resetMessages();
    setSendingCode(true);
    try {
      if (isRegister) {
        await requestRegisterCode({ email: email.trim(), username: username.trim() });
        setNotice('验证码已发到邮箱，10 分钟内有效；注册完成后即可直接登录。');
      } else if (useCodeLogin) {
        await requestLoginCode(email.trim());
        setNotice('登录验证码已发送，10 分钟内有效。');
      } else {
        await requestPasswordReset(email.trim());
        // 邮箱不存在时接口也返回成功，这里不暴露账号是否存在
        setNotice('如果这个邮箱已注册，验证码会在几秒内送达，10 分钟内有效。');
      }
      setCodeSent(true);
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : '发送失败，请稍后重试', 'email');
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    // HTML minLength 在部分环境（含 jsdom / 自动填充）不一定拦住提交，这里补一层 JS 校验
    if (isRegister) {
      if (username.trim().length < 3) {
        showError('账号至少 3 个字符', 'username');
        return;
      }
      if (password.length < 8) {
        showError('密码至少 8 位', 'password');
        return;
      }
    }
    if (isReset && newPassword.length < 8) {
      showError('新密码至少 8 位', 'newPassword');
      return;
    }
    if (needsEmailCode && !/^\d{6}$/.test(code.trim())) {
      showError('请输入 6 位数字验证码', 'code');
      return;
    }
    if (mode === 'login' && loginMethod === 'password' && identifier.trim().length < 3) {
      showError('请输入账号或邮箱', 'identifier');
      return;
    }

    resetMessages();
    setBusy(true);
    try {
      if (isReset) {
        await resetPassword({ email: email.trim(), code: code.trim(), newPassword });
        setMode('login');
        setLoginMethod('password');
        setPassword('');
        setNewPassword('');
        setCode('');
        setCodeSent(false);
        setNotice('密码已重置，请用新密码登录。');
        setBusy(false);
        return;
      }

      if (isRegister) {
        await registerAccount({
          username: username.trim(),
          email: email.trim(),
          password,
          code: code.trim(),
        });
      } else if (useCodeLogin) {
        await loginWithCode({ email: email.trim(), code: code.trim() });
      } else {
        await loginAccount({ identifier: identifier.trim(), password });
      }
      // 用整页跳转，确保服务端拿得到新的会话 cookie
      window.location.assign('/');
    } catch (cause) {
      showError(
        cause instanceof Error ? cause.message : '操作失败，请稍后重试',
        mode === 'login' && loginMethod === 'password'
          ? 'identifier'
          : // 验证码登录、注册、重置的失败原因基本都落在验证码上
            'code',
      );
      setBusy(false);
    }
  };

  const submitLabel = busy
    ? '处理中…'
    : isReset
      ? '重置密码'
      : isRegister
        ? '创建账号'
        : useCodeLogin
          ? '验证码登录'
          : '登录';

  const submitDisabled =
    busy ||
    (isReset
      ? code.trim().length !== 6 || !newPassword || !email.trim()
      : isRegister
        ? code.trim().length !== 6 || !password || !username.trim() || !email.trim()
        : useCodeLogin
          ? code.trim().length !== 6 || !email.trim()
          : !identifier.trim() || !password);

  return (
    <div className="min-h-dvh md:min-h-screen w-full flex items-center justify-center overflow-y-auto px-4 pt-[calc(1rem+var(--dm-safe-top))] pb-[calc(1rem+var(--dm-safe-bottom))] md:p-4 bg-[var(--app-bg)] font-sans text-slate-800">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 mb-8 px-2">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-500 to-indigo-500 text-[var(--on-accent)] flex items-center justify-center shadow-md">
            <Sparkles size={20} />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[var(--ink-strong)]">DayMind</h1>
            <p className="text-[11px] font-semibold text-slate-400 tracking-widest uppercase">
              Lucid Planner
            </p>
          </div>
        </div>

        <div className="bg-white/70 backdrop-blur-3xl border border-white shadow-lg rounded-[32px] p-6 sm:p-8">
          {isReset ? (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-blue-600 mb-5 transition-colors"
            >
              <ArrowLeft size={14} /> 返回登录
            </button>
          ) : (
            <div
              className="flex bg-slate-100/80 p-1 rounded-2xl mb-6"
              role="tablist"
              aria-label="登录或注册"
              onKeyDown={(event) => {
                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                event.preventDefault();
                const next: Mode = mode === 'login' ? 'register' : 'login';
                switchMode(next);
                document.getElementById(`auth-tab-${next}`)?.focus();
              }}
            >
              {([
                { key: 'login', label: '登录' },
                { key: 'register', label: '注册' },
              ] as const).map((tab) => (
                <button
                  key={tab.key}
                  id={`auth-tab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab.key}
                  aria-controls="auth-panel"
                  tabIndex={mode === tab.key ? 0 : -1}
                  onClick={() => switchMode(tab.key)}
                  className={`flex-1 py-2 rounded-xl text-sm font-bold transition-colors ${
                    mode === tab.key
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-slate-400 hover:text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {isReset && <h2 className="text-base font-extrabold text-[var(--ink-strong)] mb-1">重置密码</h2>}
          {isReset && (
            <p className="text-[11px] text-slate-400 mb-4 leading-relaxed">
              填写注册邮箱，收验证码后设置新密码；重置成功后所有设备都需要重新登录。
            </p>
          )}

          <div
            role="tabpanel"
            id="auth-panel"
            aria-labelledby={isReset ? undefined : `auth-tab-${mode}`}
            aria-label={isReset ? '重置密码' : undefined}
          >
            {mode === 'login' && (
              <div
                className="flex gap-1 mb-5 p-1 rounded-2xl bg-slate-100/60"
                role="group"
                aria-label="登录方式"
              >
                {([
                  { key: 'password', label: '账号密码' },
                  { key: 'code', label: '邮箱验证码' },
                ] as const).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={loginMethod === item.key}
                    onClick={() => switchLoginMethod(item.key)}
                    className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors ${
                      loginMethod === item.key
                        ? 'bg-white text-blue-600 shadow-sm'
                        : 'text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {isRegister && (
                <label className="block">
                  <span className="text-xs font-bold text-slate-500">账号</span>
                  <div className="relative mt-1.5">
                    <User size={16} className={iconClass} />
                    <input
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      maxLength={20}
                      autoComplete="username"
                      enterKeyHint="next"
                      placeholder="3-20 位字母、数字或下划线"
                      {...fieldErrorProps('username')}
                      className={inputClass}
                    />
                  </div>
                </label>
              )}

              {mode === 'login' && loginMethod === 'password' && (
                <label className="block">
                  <span className="text-xs font-bold text-slate-500">账号或邮箱</span>
                  <div className="relative mt-1.5">
                    <User size={16} className={iconClass} />
                    <input
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                      maxLength={254}
                      autoComplete="username"
                      enterKeyHint="next"
                      placeholder="账号名，或 you@example.com"
                      {...fieldErrorProps('identifier')}
                      className={inputClass}
                    />
                  </div>
                </label>
              )}

              {needsEmailCode && (
                <label className="block">
                  <span className="text-xs font-bold text-slate-500">邮箱</span>
                  <div className="relative mt-1.5">
                    <Mail size={16} className={iconClass} />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      inputMode="email"
                      enterKeyHint="next"
                      placeholder="you@example.com"
                      {...fieldErrorProps('email')}
                      className={inputClass}
                    />
                  </div>
                </label>
              )}

              {isRegister && (
                <label className="block">
                  <span className="text-xs font-bold text-slate-500">密码</span>
                  <div className="relative mt-1.5">
                    <KeyRound size={16} className={iconClass} />
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                      enterKeyHint="go"
                      placeholder="至少 8 位"
                      {...fieldErrorProps('password')}
                      className={inputClass}
                    />
                  </div>
                </label>
              )}

              {mode === 'login' && loginMethod === 'password' && (
                <label className="block">
                  <span className="text-xs font-bold text-slate-500">密码</span>
                  <div className="relative mt-1.5">
                    <KeyRound size={16} className={iconClass} />
                    <input
                      type="password"
                      required
                      maxLength={128}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      enterKeyHint="go"
                      placeholder="请输入密码"
                      {...fieldErrorProps('password')}
                      className={inputClass}
                    />
                  </div>
                </label>
              )}

              {needsEmailCode && (
                <div className="block">
                  <span className="text-xs font-bold text-slate-500">邮箱验证码</span>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      value={code}
                      onChange={(event) =>
                        setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="6 位数字"
                      aria-label="邮箱验证码"
                      {...fieldErrorProps('code')}
                      className="flex-1 min-w-0 bg-white/80 border border-slate-200 rounded-xl px-3 py-2.5 text-base md:text-sm tracking-[0.3em] text-slate-700 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendCode()}
                      disabled={sendingCode || !email.trim()}
                      className="shrink-0 flex items-center gap-1 text-[11px] font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 px-3 py-2.5 rounded-xl transition-colors"
                    >
                      {sendingCode ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Send size={13} />
                      )}
                      {codeSent ? '重新发送' : '发送验证码'}
                    </button>
                  </div>
                </div>
              )}

              {isReset && (
                <label className="block">
                  <span className="text-xs font-bold text-slate-500">新密码</span>
                  <div className="relative mt-1.5">
                    <ShieldCheck size={16} className={iconClass} />
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      autoComplete="new-password"
                      enterKeyHint="go"
                      placeholder="至少 8 位"
                      {...fieldErrorProps('newPassword')}
                      className={inputClass}
                    />
                  </div>
                </label>
              )}

              {notice && !error && (
                <p role="status" className="text-xs font-bold text-emerald-600 leading-relaxed">
                  {notice}
                </p>
              )}
              {error && (
                <p
                  id="auth-error"
                  role="alert"
                  className="text-xs font-bold text-rose-500 leading-relaxed break-words"
                >
                  {error.message}
                </p>
              )}

              <button
                type="submit"
                disabled={submitDisabled}
                className="w-full min-h-[48px] md:min-h-0 bg-blue-600 text-[var(--on-accent)] py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 hover:bg-blue-700 active:scale-[0.99] transition-[background-color,transform] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                {submitLabel}
              </button>
            </form>

            {!isReset && (
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="mt-4 w-full text-center text-[11px] font-bold text-slate-400 hover:text-blue-600 transition-colors"
              >
                忘记密码？
              </button>
            )}
          </div>

          <p className="text-[11px] text-slate-400 mt-5 leading-relaxed">
            {isReset
              ? '验证码 10 分钟内有效，最多尝试 5 次；收不到请检查垃圾邮件或稍后重发。'
              : isRegister
                ? '注册需要邮箱验证码；账号用于登录，3-20 位字母、数字、下划线或短横线。升级前的数据会被第一个注册的账号接管。'
                : '账号只存在于本机，数据保存在本机 SQLite，不会上传到云端。'}
          </p>
        </div>

        <p className="text-center text-[11px] text-slate-400 mt-6">
          数据保存在本机 SQLite · 不会上传到云端
        </p>
      </div>
    </div>
  );
}
