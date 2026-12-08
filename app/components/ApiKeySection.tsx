'use client';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { createApiKey, fetchApiKeys, revokeApiKey, type ApiKeyRecord, type ApiKeyScope } from '../../lib/api';

const SCOPE_LABEL: Record<ApiKeyScope, string> = {
  read: '只读',
  write: '读写',
  admin: '读写+导出',
};

const SCOPE_HINT: Record<ApiKeyScope, string> = {
  read: '只能读取任务/习惯/专注数据，任何写操作都会被拒绝',
  write: '可读写业务数据；不能导出全量数据，也不能创建或吊销 Key',
  admin: '在读写之外允许导出全量数据；仍然不能创建或吊销 Key',
};

function formatDate(value: string | null): string {
  if (!value) return '从未使用';
  const date = new Date(value);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * 外部智能体接入：创建/吊销 API Key。
 * token 明文只在创建后展示一次，后续列表永远只显示前缀。
 */
export default function ApiKeySection() {
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<ApiKeyScope>('write');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchApiKeys()
      .then((data) => {
        if (alive) setKeys(data.keys);
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : '读取 API Key 失败');
      });
    return () => {
      alive = false;
    };
  }, []);

  const active = keys.filter((key) => !key.revokedAt);
  const revoked = keys.filter((key) => key.revokedAt);

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    try {
      const data = await createApiKey(trimmed, scope);
      setKeys((prev) => [data.key, ...prev]);
      setNewToken(data.token);
      setCopied(false);
      setName('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '创建失败，请稍后重试');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (!window.confirm('吊销后这个 Key 立即失效且不可恢复，确定继续？')) return;
    const previous = keys;
    setKeys((prev) =>
      prev.map((key) => (key.id === id ? { ...key, revokedAt: new Date().toISOString() } : key)),
    );
    try {
      await revokeApiKey(id);
    } catch (cause) {
      setKeys(previous);
      setError(cause instanceof Error ? cause.message : '吊销失败，请稍后重试');
    }
  };

  const handleCopy = async () => {
    if (!newToken) return;
    try {
      await navigator.clipboard.writeText(newToken);
      setCopied(true);
    } catch {
      // 剪贴板不可用时用户仍可手动选中复制
    }
  };

  return (
    <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
          <KeyRound size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-700">智能体接入</h3>
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
            生成 API Key，让另一个 agent 系统通过 HTTP 直接操作 DayMind 的任务、习惯与专注数据。
            完整接口见 <code className="text-slate-500">docs/AGENT_API.md</code>。
          </p>
        </div>
      </div>

      {newToken && (
        <div
          className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 flex flex-col gap-2"
          role="alert"
        >
          <p className="text-xs font-semibold text-amber-700 flex items-center gap-1.5">
            <AlertTriangle size={13} /> 完整 Key 只显示这一次，请立即复制保存
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 text-[11px] bg-white rounded-xl px-3 py-2 border border-amber-100 text-slate-600 truncate">
              {newToken}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="shrink-0 flex items-center gap-1 text-xs font-bold text-amber-700 bg-white border border-amber-200 hover:bg-amber-100 px-3 py-2 rounded-xl transition-colors"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? '已复制' : '复制'}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && void handleCreate()}
          placeholder="给 Key 起个名字，如：我的另一个 agent"
          aria-label="API Key 名称"
          maxLength={40}
          className="flex-1 min-w-0 bg-white/70 border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-300"
        />
        <select
          value={scope}
          onChange={(event) => setScope(event.target.value as ApiKeyScope)}
          aria-label="API Key 权限范围"
          className="shrink-0 bg-white/70 border border-slate-200 rounded-xl px-2 py-2 text-xs text-slate-600 outline-none focus:border-emerald-300"
        >
          {(Object.keys(SCOPE_LABEL) as ApiKeyScope[]).map((value) => (
            <option key={value} value={value}>
              {SCOPE_LABEL[value]}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={creating || !name.trim() || active.length >= 5}
          className="flex items-center justify-center gap-1.5 text-xs font-bold text-[var(--on-accent)] bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2.5 rounded-xl transition-colors"
        >
          <Plus size={14} /> {creating ? '创建中…' : '创建 Key'}
        </button>
      </div>
      <p className="text-[11px] text-slate-400 leading-relaxed">{SCOPE_HINT[scope]}</p>
      {active.length >= 5 && (
        <p className="text-xs text-amber-600">最多 5 把活跃 Key，请先吊销不用的。</p>
      )}
      {error && (
        <p className="text-xs text-rose-500" role="alert">
          {error}
        </p>
      )}

      {keys.length === 0 ? (
        <p className="text-xs text-slate-400">还没有创建过 Key。创建后把它配置到你的 agent 系统中即可。</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {[...active, ...revoked].map((key) => (
            <li
              key={key.id}
              className="flex items-center gap-3 bg-white/70 border border-slate-100 rounded-xl px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-600 truncate">
                  {key.name}
                  <span className="ml-2 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                    {SCOPE_LABEL[key.scope] ?? key.scope}
                  </span>
                  {key.revokedAt && (
                    <span className="ml-2 text-[10px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">
                      已吊销
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {key.prefix}•••• · 最近使用：{formatDate(key.lastUsedAt)}
                </p>
              </div>
              {!key.revokedAt && (
                <button
                  type="button"
                  onClick={() => void handleRevoke(key.id)}
                  aria-label={`吊销 ${key.name}`}
                  className="shrink-0 text-slate-400 hover:text-rose-500 p-1.5 rounded-lg hover:bg-rose-50 transition-colors"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
