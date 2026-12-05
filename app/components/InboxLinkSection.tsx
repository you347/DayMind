'use client';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Copy, Inbox, RefreshCw, Share2 } from 'lucide-react';
import { fetchInboxLink, resetInboxToken } from '../../lib/api';

const SHARE_TITLE = '存到 DayMind';
const SHARE_TEXT = '在手机上打开这个链接，输入一句话就能存成今天的任务。';

function toAbsolute(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (typeof window === 'undefined') return url;
  return `${window.location.origin}${url.startsWith('/') ? url : `/${url}`}`;
}

/** 分享能力只在客户端存在，用外部 store 读，避免 hydration 前后快照不一致 */
function subscribeShareCapability(): () => void {
  return () => {};
}

function getShareCapability(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/**
 * 分享捕获：一个免登录的收件箱链接，手机上打开后一句话即可落成今日任务。
 */
export default function InboxLinkSection() {
  const [link, setLink] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const canShare = useSyncExternalStore(subscribeShareCapability, getShareCapability, () => false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetchInboxLink()
      .then((data) => {
        if (alive) setLink(toAbsolute(data.url));
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : '读取收件箱链接失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const handleCopy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // 剪贴板不可用（非 HTTPS 或未授权）时用户仍可手动选中复制
    }
  };

  const handleShare = async () => {
    if (!link) return;
    try {
      await navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url: link });
    } catch {
      // 用户取消分享或系统不支持时不做提示
    }
  };

  const handleReset = async () => {
    if (resetting) return;
    if (!window.confirm('重置后旧链接立即失效，已经发出去的链接就打不开了，确定继续？')) return;
    setResetting(true);
    setError(null);
    setNotice(null);
    try {
      const data = await resetInboxToken();
      setLink(toAbsolute(data.url));
      setCopied(false);
      setNotice('已生成新链接，旧链接已失效');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重置失败，请稍后重试');
    } finally {
      setResetting(false);
    }
  };

  return (
    <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
          <Inbox size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-700">分享捕获</h3>
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
            手机上打开这个链接，输入一句话就能存成今天的任务；不需要登录。
          </p>
        </div>
      </div>

      {loading && <p className="text-xs text-slate-400">正在生成链接…</p>}

      {!loading && link && (
        <>
          <input
            readOnly
            value={link}
            aria-label="收件箱链接"
            onFocus={(event) => event.target.select()}
            className="w-full bg-white/70 border border-slate-200 rounded-xl px-3 py-2 text-[11px] text-slate-600 outline-none focus:border-sky-300"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              aria-label="复制收件箱链接"
              className="flex items-center gap-1 text-xs font-bold text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 px-3 py-2 rounded-xl transition-colors"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? '已复制' : '复制链接'}
            </button>
            {canShare && (
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="分享收件箱链接"
                className="flex items-center gap-1 text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 px-3 py-2 rounded-xl transition-colors"
              >
                <Share2 size={13} /> 分享
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleReset()}
              disabled={resetting}
              aria-label="重置收件箱链接"
              className="ml-auto flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-rose-500 disabled:opacity-50 px-3 py-2 rounded-xl hover:bg-rose-50 transition-colors"
            >
              <RefreshCw size={13} className={resetting ? 'animate-spin' : ''} />
              {resetting ? '重置中…' : '重置链接'}
            </button>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            重置会让旧链接立即失效；请把新链接重新发到手机上。
          </p>
          {notice && (
            <p className="text-xs text-emerald-600" role="status">
              {notice}
            </p>
          )}
        </>
      )}

      {error && (
        <p className="text-xs text-rose-500" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
