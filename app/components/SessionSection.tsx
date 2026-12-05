'use client';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, LogIn, Monitor, ShieldCheck, Trash2 } from 'lucide-react';
import {
  fetchSessions,
  revokeSession,
  type LoginEventInfo,
  type SessionInfo,
} from '../../lib/api';

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function describeAgent(userAgent: string | null): string {
  if (!userAgent) return '未知设备';
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Chrome\//.test(userAgent)
      ? 'Chrome'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : '浏览器';
  const os = /Windows/.test(userAgent)
    ? 'Windows'
    : /Mac OS X|Macintosh/.test(userAgent)
      ? 'macOS'
      : /Android/.test(userAgent)
        ? 'Android'
        : /iPhone|iPad/.test(userAgent)
          ? 'iOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : '';
  return os ? `${browser} · ${os}` : browser;
}

/**
 * 登录设备与安全事件：列出会话设备（标记当前设备）、撤销非当前会话，并展示最近登录事件。
 */
export default function SessionSection() {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [events, setEvents] = useState<LoginEventInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchSessions()
      .then((data) => {
        if (!alive) return;
        setSessions(data.sessions);
        setEvents(data.events);
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : '读取登录设备失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const handleRevoke = async (session: SessionInfo) => {
    if (session.current || revokingId) return;
    if (!window.confirm('撤销后该设备会立即退出登录，确定继续？')) return;
    setRevokingId(session.id);
    setError(null);
    try {
      await revokeSession(session.id);
      setSessions((prev) => prev.filter((item) => item.id !== session.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '撤销失败，请稍后重试');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
          <ShieldCheck size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-700">登录设备与安全</h3>
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
            查看当前账号的登录设备，撤销陌生设备的会话；最近登录记录用于排查异常登录。
          </p>
        </div>
      </div>

      {loading && <p className="text-xs text-slate-400">正在读取登录设备…</p>}

      {!loading && sessions.length === 0 && !error && (
        <p className="text-xs text-slate-400">暂无登录设备记录。</p>
      )}

      {sessions.length > 0 && (
        <ul className="flex flex-col gap-2">
          {sessions.map((session) => (
            <li
              key={session.id}
              className="flex items-center gap-3 bg-white/70 border border-slate-100 rounded-xl px-3 py-2"
            >
              <div className="p-2 bg-sky-50 text-sky-600 rounded-lg shrink-0">
                <Monitor size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-600 truncate">
                  {describeAgent(session.userAgent)}
                  {session.current && (
                    <span className="ml-2 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      当前设备
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  登录于 {formatDateTime(session.createdAt)} · 最近活跃 {formatDateTime(session.lastSeenAt)}
                </p>
              </div>
              {!session.current && (
                <button
                  type="button"
                  onClick={() => void handleRevoke(session)}
                  disabled={revokingId === session.id}
                  aria-label="撤销该设备会话"
                  className="shrink-0 flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-rose-500 disabled:opacity-50 px-2 py-1.5 rounded-lg hover:bg-rose-50 transition-colors"
                >
                  <Trash2 size={14} /> 撤销
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p className="text-xs text-rose-500" role="alert">
          {error}
        </p>
      )}

      <div className="pt-2 border-t border-white/70">
        <p className="text-xs font-bold text-slate-600 flex items-center gap-1.5 mb-2">
          <LogIn size={13} /> 最近登录事件
        </p>
        {events.length === 0 ? (
          <p className="text-[11px] text-slate-400">暂无登录事件记录。</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {events.map((event) => (
              <li key={event.id} className="flex items-center gap-2 text-[11px]">
                <span
                  className={`shrink-0 font-bold px-1.5 py-0.5 rounded ${
                    event.success
                      ? 'text-emerald-700 bg-emerald-50'
                      : 'text-rose-600 bg-rose-50'
                  }`}
                >
                  {event.success ? '成功' : '失败'}
                </span>
                <span className="text-slate-500 truncate flex-1 min-w-0">
                  {event.email}
                  {event.reason && (
                    <span className="ml-1 text-rose-500 flex-inline items-center gap-1">
                      <AlertTriangle size={10} className="inline" /> {event.reason}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-slate-400">{event.ip}</span>
                <span className="shrink-0 text-slate-400">{formatDateTime(event.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}