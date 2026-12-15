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
import { RangeSlider } from '@/components/motion/range-slider';
import { Switch, type SwitchProps } from '@/components/motion/switch';
import { cn } from '@/lib/utils';

/**
 * 设置行里的开关：beUI Switch 加移动端触控热区。
 *
 * beUI 开关本体为 48×28，低于项目在移动端约定的 44px 触控高度。
 * 外层用透明内边距把热区补到 64×44，负外边距抵消，布局不变。
 * 点在开关上时事件会冒泡到外层，这里只处理落在外层内边距上的点击，避免重复切换。
 */
function SettingSwitch({ className, ...props }: SwitchProps) {
  return (
    <span
      className={cn('-m-2 shrink-0 p-2 md:m-0 md:p-0', className)}
      onClick={(event) => {
        if (event.target !== event.currentTarget || props.disabled) return;
        props.onCheckedChange(!props.checked);
      }}
    >
      <Switch {...props} />
    </span>
  );
}

type PermissionState = NotificationPermission | 'unsupported';

/** 浏览器安装事件（Chrome/Edge 的 beforeinstallprompt） */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const PERMISSION_TEXT: Record<PermissionState, string> = {
  granted: '已开启，任务到点会弹出系统通知；支持推送的浏览器在页面关闭后也会收到后台提醒。',
  denied: '通知已被浏览器拒绝，请在站点设置中允许；应用内提示不受影响。',
  default: '开启后可在任务到点时收到系统通知，关闭页面后也能后台提醒。',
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
    // 授权后通知订阅组件立即登记 Web Push，页面关闭后也能收到后台提醒
    if (result === 'granted') window.dispatchEvent(new Event('daymind:push-refresh'));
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
    <div className="flex-1 w-full min-w-0 p-4 md:p-8 max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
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

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[32px] p-6 flex flex-col md:flex-row md:items-center gap-5 md:justify-between">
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
              className="mt-1 w-full md:w-64 bg-white/70 border border-white rounded-xl px-3 py-2 text-base md:text-sm font-bold text-slate-800 outline-none focus:border-blue-400 transition-colors"
            />
            <p className="text-xs text-slate-500 mt-1">本机数据库存储 · 不会上传到云端</p>
          </div>
        </div>
      </section>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col md:flex-row md:items-center gap-4">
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
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2 shrink-0">
          <input
            type="text"
            value={preferences.city}
            onChange={(event) =>
              updatePreferences({ city: event.target.value, latitude: null, longitude: null })
            }
            placeholder="例如：北京"
            maxLength={40}
            aria-label="天气城市"
            className="w-full md:w-48 bg-white/70 border border-white rounded-xl px-3 py-2 text-base md:text-sm font-bold text-slate-800 outline-none focus:border-blue-400 transition-colors"
          />
          {hasCoords ? (
            <button
              type="button"
              onClick={() => updatePreferences({ latitude: null, longitude: null })}
              className="inline-flex min-h-11 items-center justify-center bg-white/70 text-slate-600 text-sm font-bold px-4 py-2 rounded-xl border border-white hover:bg-white transition-colors md:min-h-0"
            >
              清除定位
            </button>
          ) : (
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={geoState === 'locating'}
              className="inline-flex min-h-11 items-center justify-center bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors disabled:opacity-50 md:min-h-0"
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
            <div className="flex justify-between mb-2">
              <span className="text-sm font-bold text-slate-600 uppercase tracking-wider">
                沟通语调 (Communication Tone)
              </span>
              <span className="text-sm font-bold text-blue-600">
                {preferences.tone < 50 ? '温柔共情' : '理智分析'}
              </span>
            </div>
            <div className="relative">
              <div className="flex justify-between text-[10px] font-bold text-slate-400 mb-1 uppercase">
                <span>Empathetic (共情)</span>
                <span>Analytical (理智)</span>
              </div>
              <RangeSlider
                value={preferences.tone}
                min={0}
                max={100}
                step={5}
                aria-label="沟通语调"
                onValueChange={(tone) => updatePreferences({ tone })}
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
            <SettingSwitch
              checked={preferences.detailed}
              ariaLabel="详细模式"
              onCheckedChange={(detailed) => updatePreferences({ detailed })}
            />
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
            <SettingSwitch
              checked={preferences.confirmBeforeApply}
              ariaLabel="执行前先确认 AI 的改动"
              onCheckedChange={(confirmBeforeApply) => updatePreferences({ confirmBeforeApply })}
            />
          </div>
        </div>
      </section>

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
        <div className="flex flex-col md:flex-row md:items-center gap-4">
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
              className="inline-flex min-h-11 items-center justify-center shrink-0 bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors md:min-h-0"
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
                className="inline-flex min-h-11 items-center justify-center text-[11px] font-bold text-slate-500 hover:text-blue-600 px-3 py-2 rounded-xl hover:bg-white/70 transition-colors md:min-h-0"
              >
                试听
              </button>
            )}
            <SettingSwitch
              checked={preferences.reminderSound}
              ariaLabel="提醒提示音"
              onCheckedChange={(reminderSound) => updatePreferences({ reminderSound })}
            />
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

      <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col md:flex-row md:items-center gap-4">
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
          className="inline-flex min-h-11 items-center justify-center shrink-0 bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors disabled:opacity-50 md:min-h-0"
        >
          {exporting ? '导出中…' : '导出全部数据'}
        </button>
      </section>

      <BackupSection />

      <SessionSection />

      {installEvent && (
        <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col md:flex-row md:items-center gap-4">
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
            className="inline-flex min-h-11 items-center justify-center shrink-0 bg-blue-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-blue-700 transition-colors md:min-h-0"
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
