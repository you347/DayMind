'use client';
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { BellRing, Download, HardDrive, MapPin, MessageSquare, MonitorDown, Palette, ShieldCheck, Sliders, User, Volume2, VolumeX } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { playChime, primeChime } from '../../../lib/chime';
import AccountSection from '../AccountSection';
import AiProviderSection from '../AiProviderSection';
import ApiKeySection from '../ApiKeySection';
import BackupSection from '../BackupSection';
import InboxLinkSection from '../InboxLinkSection';
import SessionSection from '../SessionSection';
import TemplatePicker from '../TemplatePicker';
import ThemeSwitcher from '../ThemeSwitcher';

type PermissionState = NotificationPermission | 'unsupported';

/** 浏览器安装事件（Chrome/Edge 的 beforeinstallprompt） */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const PERMISSION_TEXT: Record<PermissionState, string> = {
  granted: '已开启，任务到点会弹出系统通知。',
  denied: '通知已被浏览器拒绝，请在站点设置中允许；应用内提示不受影响。',
  default: '开启后可在任务到点时收到系统通知。',
  unsupported: '当前浏览器不支持系统通知，仍会在应用内提示。',
};

const permissionListeners = new Set<() => void>();

function getPermission(): PermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

function subscribePermission(onChange: () => void): () => void {
  permissionListeners.add(onChange);
  window.addEventListener('focus', onChange);
  return () => {
    permissionListeners.delete(onChange);
    window.removeEventListener('focus', onChange);
  };
}

function requestNotificationPermission(): Promise<PermissionState> {
  if (getPermission() === 'unsupported') return Promise.resolve('unsupported');
  const notify = (result: PermissionState) => {
    permissionListeners.forEach((listener) => listener());
    return result;
  };
  return Notification.requestPermission()
    .then((result) => notify(result))
    .catch(() => notify('denied'));
}

export default function SettingsView() {
  const preferences = useAppStore((state) => state.preferences);
  const updatePreferences = useAppStore((state) => state.updatePreferences);
  const tasks = useAppStore((state) => state.tasks);
  const chatHistory = useAppStore((state) => state.chatHistory);
  const permission = useSyncExternalStore(
    subscribePermission,
    getPermission,
    () => 'unsupported' as PermissionState,
  );

  const initial = preferences.displayName.trim().charAt(0).toUpperCase() || 'D';

  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [geoState, setGeoState] = useState<
    'idle' | 'locating' | 'denied' | 'unavailable' | 'timeout' | 'insecure'
  >('idle');

  const hasCoords = preferences.latitude != null && preferences.longitude != null;

  const handleUseCurrentLocation = () => {
    // 浏览器只在安全上下文（HTTPS 或 localhost）开放定位；局域网 http://IP 会被直接拒绝
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setGeoState('insecure');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoState('unavailable');
      return;
    }
    setGeoState('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        updatePreferences({
          latitude: Number(position.coords.latitude.toFixed(4)),
          longitude: Number(position.coords.longitude.toFixed(4)),
          city: '',
        });
        setGeoState('idle');
      },
      (error) =>
        setGeoState(
          error.code === error.PERMISSION_DENIED
            ? 'denied'
            : error.code === error.TIMEOUT
              ? 'timeout'
              : 'unavailable',
        ),
      { timeout: 8000, maximumAge: 600000, enableHighAccuracy: false },
    );
  };

  // 捕获浏览器安装事件：可用时展示「安装应用」入口
  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') setInstallEvent(null);
  };

  const handleExport = async () => {
    setExporting(true);
    setExportMessage(null);
    try {
      const response = await fetch('/api/export');
      if (!response.ok) throw new Error('导出失败，请稍后重试');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `daymind-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setExportMessage(
        `已导出 ${tasks.length} 个任务、${chatHistory.length} 条对话等全部数据（JSON）`,
      );
    } catch (cause) {
      setExportMessage(cause instanceof Error ? cause.message : '导出失败，请稍后重试');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex-1 p-8 max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <header>
        <h2 className="text-2xl font-extrabold text-[var(--ink-strong)]">系统设置</h2>
        <p className="text-slate-500 text-sm mt-1">管理你的偏好与 AI 交互风格</p>
        <p className="text-xs text-slate-400 mt-1">所有修改会自动保存到本机数据库，刷新后依然生效。</p>
      </header>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Palette size={18} />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-700">外观主题</h3>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              选择晨光、深夜或跟随系统配色，切换后立即生效并在下次打开时保持。
            </p>
          </div>
        </div>
        <ThemeSwitcher />
      </section>

      <AccountSection />

      <TemplatePicker onApplied={() => void useAppStore.getState().bootstrap()} />

      <ApiKeySection />

      <AiProviderSection />

      <InboxLinkSection />

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 flex flex-col sm:flex-row sm:items-center gap-5 sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-blue-500 to-indigo-500 flex items-center justify-center text-[var(--on-accent)] text-xl font-bold border-4 border-white shadow-md">
            {initial}
          </div>
          <div className="min-w-0">
            <label className="text-[11px] font-bold text-slate-400 uppercase" htmlFor="display-name">
              昵称
            </label>
            <input
              id="display-name"
              type="text"
              value={preferences.displayName}
              onChange={(event) => updatePreferences({ displayName: event.target.value })}
              placeholder="DayMind 用户"
              maxLength={24}
              className="mt-1 w-full sm:w-64 bg-white/70 border border-white rounded-xl px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-blue-400 transition-colors"
            />
            <p className="text-xs text-slate-500 mt-1">本机数据库存储 · 不会上传到云端</p>
          </div>
        </div>
      </section>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <div className="p-2.5 bg-sky-100 text-sky-600 rounded-xl shrink-0">
            <MapPin size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-700">天气城市</p>
            <p className="text-xs text-slate-500 mt-0.5">
              {geoState === 'insecure'
                ? '当前访问地址不支持浏览器定位（需要 HTTPS 或 localhost），请改用 http://localhost:3000 打开。'
                : geoState === 'denied'
                  ? '定位权限被拒绝，请在浏览器站点设置中允许定位，或手动输入城市。'
                  : geoState === 'timeout'
                    ? '定位超时，请重试或手动输入城市。'
                    : geoState === 'unavailable'
                      ? '无法获取当前位置，请手动输入城市。'
                      : hasCoords
                        ? `已使用当前位置（${preferences.latitude?.toFixed(4)}，${preferences.longitude?.toFixed(4)}）。坐标只保存在本机。`
                        : 'AI 规划时会参考这里的天气；留空则使用服务端 WEATHER_CITY（未配置时默认北京）。'}
            </p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <input
            type="text"
            value={preferences.city}
            onChange={(event) =>
              updatePreferences({ city: event.target.value, latitude: null, longitude: null })
            }
            placeholder="例如：北京"
            maxLength={40}
            aria-label="天气城市"
            className="w-full sm:w-48 bg-white/70 border border-white rounded-xl px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-blue-400 transition-colors"
          />
          {hasCoords ? (
            <button
              type="button"
              onClick={() => updatePreferences({ latitude: null, longitude: null })}
              className="bg-white/70 text-slate-600 text-sm font-bold px-4 py-2 rounded-xl border border-white hover:bg-white transition-colors"
            >
              清除定位
            </button>
          ) : (
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={geoState === 'locating'}
              className="bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors disabled:opacity-50"
            >
              {geoState === 'locating' ? '定位中…' : '使用当前位置'}
            </button>
          )}
        </div>
      </section>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-8 space-y-8">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-purple-100 text-purple-600 rounded-xl">
            <Sliders size={18} />
          </div>
          <h3 className="font-bold text-slate-700">AI 行为模式</h3>
        </div>

        <div className="space-y-6">
          <div>
            <div className="flex justify-between mb-4">
              <label className="text-sm font-bold text-slate-600 uppercase tracking-wider" htmlFor="tone-range">
                沟通语调 (Communication Tone)
              </label>
              <span className="text-sm font-bold text-blue-600">
                {preferences.tone < 50 ? '温柔共情' : '理智分析'}
              </span>
            </div>
            <div className="relative pt-1">
              <div className="flex justify-between text-[10px] font-bold text-slate-400 mb-2 uppercase">
                <span>Empathetic (共情)</span>
                <span>Analytical (理智)</span>
              </div>
              <input
                id="tone-range"
                type="range"
                min={0}
                max={100}
                step={5}
                value={preferences.tone}
                onChange={(event) => updatePreferences({ tone: Number(event.target.value) })}
                className="w-full h-2 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-blue-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-4 bg-white/40 rounded-2xl border border-white">
            <div className="flex items-center gap-3">
              <MessageSquare size={18} className="text-slate-400" />
              <div>
                <p className="text-sm font-bold text-slate-700">详细模式</p>
                <p className="text-xs text-slate-500">让 AI 提供更长、更深入的计划建议</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.detailed}
              aria-label="详细模式"
              onClick={() => updatePreferences({ detailed: !preferences.detailed })}
              className={`w-12 h-6 rounded-full relative p-1 shrink-0 transition-colors ${
                preferences.detailed ? 'bg-blue-500' : 'bg-slate-200'
              }`}
            >
              <span
                className={`block w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${
                  preferences.detailed ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 p-4 bg-white/40 rounded-2xl border border-white">
            <div className="flex items-center gap-3">
              <ShieldCheck size={18} className="text-slate-400" />
              <div>
                <p className="text-sm font-bold text-slate-700">执行前先确认 AI 的改动</p>
                <p className="text-xs text-slate-500">
                  开启后 AI 会先列出将要新增/修改/删除的内容，确认后才落库。
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.confirmBeforeApply}
              aria-label="执行前先确认 AI 的改动"
              onClick={() =>
                updatePreferences({ confirmBeforeApply: !preferences.confirmBeforeApply })
              }
              className={`w-12 h-6 rounded-full relative p-1 shrink-0 transition-colors ${
                preferences.confirmBeforeApply ? 'bg-blue-500' : 'bg-slate-200'
              }`}
            >
              <span
                className={`block w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${
                  preferences.confirmBeforeApply ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <div className="p-2.5 bg-amber-100 text-amber-600 rounded-xl shrink-0">
              <BellRing size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-700">桌面提醒</p>
              <p className="text-xs text-slate-500 mt-0.5">{PERMISSION_TEXT[permission]}</p>
            </div>
          </div>
          {permission !== 'granted' && permission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void requestNotificationPermission()}
              className="shrink-0 bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors"
            >
              开启通知
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 pt-4 border-t border-white/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-amber-50 text-amber-500 rounded-xl shrink-0">
              {preferences.reminderSound ? <Volume2 size={18} /> : <VolumeX size={18} />}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-700">提醒提示音</p>
              <p className="text-xs text-slate-500 mt-0.5">
                任务到点时播放提示音，分段提醒会用更明显的三连音（需先在页面上有过点击）。
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {preferences.reminderSound && (
              <button
                type="button"
                onClick={() => {
                  // 试听本身就是用户手势，可同时解锁音频上下文
                  primeChime();
                  playChime('nudge');
                }}
                className="text-[11px] font-bold text-slate-500 hover:text-blue-600 px-3 py-2 rounded-xl hover:bg-white/70 transition-colors"
              >
                试听
              </button>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={preferences.reminderSound}
              aria-label="提醒提示音"
              onClick={() => updatePreferences({ reminderSound: !preferences.reminderSound })}
              className={`w-12 h-6 rounded-full relative p-1 shrink-0 transition-colors ${
                preferences.reminderSound ? 'bg-blue-500' : 'bg-slate-200'
              }`}
            >
              <span
                className={`block w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${
                  preferences.reminderSound ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex items-center gap-4">
        <div className="p-2.5 bg-blue-100 text-blue-600 rounded-xl shrink-0">
          <HardDrive size={18} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-700">本机数据</p>
          <p className="text-xs text-slate-500 mt-0.5">
            数据库中保存了 {tasks.length} 个任务与 {chatHistory.length} 条对话，数据由本机 SQLite 保存。
          </p>
        </div>
      </section>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          <div className="p-2.5 bg-sky-100 text-sky-600 rounded-xl shrink-0">
            <Download size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-700">数据导出</p>
            <p className="text-xs text-slate-500 mt-0.5">
              {exportMessage ?? '把任务、子任务、习惯打卡、专注记录、心情历史与对话打包成一个 JSON 备份文件。'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting}
          className="shrink-0 bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors disabled:opacity-50"
        >
          {exporting ? '导出中…' : '导出全部数据'}
        </button>
      </section>

      <BackupSection />

      <SessionSection />

      {installEvent && (
        <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <div className="p-2.5 bg-green-100 text-green-600 rounded-xl shrink-0">
              <MonitorDown size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-700">安装应用</p>
              <p className="text-xs text-slate-500 mt-0.5">
                把 DayMind 安装到桌面，像本地应用一样在独立窗口打开。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstall()}
            className="shrink-0 bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors"
          >
            安装
          </button>
        </section>
      )}

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex items-center gap-4">
        <div className="p-2.5 bg-purple-100 text-purple-600 rounded-xl shrink-0">
          <User size={18} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-700">关于 AI 语气</p>
          <p className="text-xs text-slate-500 mt-0.5">
            语调与详细模式会在你下次发送消息时生效，不会改动已有的任务与对话。
          </p>
        </div>
      </section>
    </div>
  );
}
