'use client';
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Plus,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import {
  ApiError,
  createAiProvider,
  deleteAiProvider,
  fetchAiProviders,
  testAiProvider,
  updateAiProvider,
  type AiProviderInput,
  type AiProviderTestResult,
} from '../../lib/api';
import type { AiProviderData } from '../types';

const SECRETS_CMD = `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`;

type ProviderForm = {
  name: string;
  kind: 'local' | 'cloud';
  baseUrl: string;
  apiKey: string;
  model: string;
};

const EMPTY_FORM: ProviderForm = { name: '', kind: 'cloud', baseUrl: '', apiKey: '', model: '' };

function shorten(value: string, max = 60): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function isSecretsIssue(cause: unknown): boolean {
  return cause instanceof ApiError && cause.code === 'SECRETS_KEY_MISSING';
}

/**
 * 模型配置：本机 Ollama / vLLM 或云端 OpenAI 兼容服务。
 * Key 只写不读，列表仅展示末四位；未配置时回落到环境变量模型。
 */
export default function AiProviderSection() {
  const [providers, setProviders] = useState<AiProviderData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [secretsIssue, setSecretsIssue] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProviderForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [clearingId, setClearingId] = useState<string | null>(null);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, AiProviderTestResult>>({});
  const [defaultingId, setDefaultingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [cmdCopied, setCmdCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    fetchAiProviders()
      .then((data) => {
        if (alive) setProviders(data.providers);
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : '读取模型配置失败');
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

  const refresh = async (): Promise<void> => {
    const data = await fetchAiProviders();
    setProviders(data.providers);
  };

  const reportError = (cause: unknown) => {
    setSecretsIssue(isSecretsIssue(cause));
    setError(cause instanceof Error ? cause.message : '操作失败，请稍后重试');
  };

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (provider: AiProviderData) => {
    setEditingId(provider.id);
    setForm({
      name: provider.name,
      kind: provider.kind,
      baseUrl: provider.baseUrl,
      // Key 不回传原值，编辑时留空即表示不修改
      apiKey: '',
      model: provider.model,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
  };

  const handleSubmit = async () => {
    if (saving) return;
    const name = form.name.trim();
    const baseUrl = form.baseUrl.trim();
    const model = form.model.trim();
    const apiKey = form.apiKey.trim();
    if (!name || !baseUrl || !model) {
      setFormError('名称、服务地址和模型名都要填写');
      return;
    }
    setSaving(true);
    setFormError(null);
    setError(null);
    setSecretsIssue(false);
    try {
      if (editingId) {
        const patch: Partial<AiProviderInput> = { name, kind: form.kind, baseUrl, model };
        // 留空不传 apiKey，表示保持原 Key 不变
        if (apiKey) patch.apiKey = apiKey;
        const data = await updateAiProvider(editingId, patch);
        setProviders((prev) => prev.map((item) => (item.id === editingId ? data.provider : item)));
      } else {
        const input: AiProviderInput = { name, kind: form.kind, baseUrl, model };
        if (apiKey) input.apiKey = apiKey;
        const data = await createAiProvider(input);
        setProviders((prev) => [...prev, data.provider]);
      }
      closeForm();
    } catch (cause) {
      setSecretsIssue(isSecretsIssue(cause));
      setFormError(cause instanceof Error ? cause.message : '保存失败，请稍后重试');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async (id: string) => {
    if (clearingId) return;
    setClearingId(id);
    setError(null);
    setSecretsIssue(false);
    try {
      const data = await updateAiProvider(id, { apiKey: '' });
      setProviders((prev) => prev.map((item) => (item.id === id ? data.provider : item)));
    } catch (cause) {
      reportError(cause);
    } finally {
      setClearingId(null);
    }
  };

  const handleTest = async (id: string) => {
    if (testingId) return;
    setTestingId(id);
    setError(null);
    setSecretsIssue(false);
    try {
      const result = await testAiProvider(id);
      setTestResults((prev) => ({ ...prev, [id]: result }));
      // 测试结果会落库，刷新一次拿到 lastTestOk / lastTestError
      await refresh().catch(() => undefined);
    } catch (cause) {
      reportError(cause);
    } finally {
      setTestingId(null);
    }
  };

  const handleSetDefault = async (id: string) => {
    if (defaultingId) return;
    setDefaultingId(id);
    setError(null);
    setSecretsIssue(false);
    try {
      await updateAiProvider(id, { isDefault: true });
      await refresh();
    } catch (cause) {
      reportError(cause);
    } finally {
      setDefaultingId(null);
    }
  };

  const handleDelete = async (provider: AiProviderData) => {
    if (deletingId) return;
    if (!window.confirm(`删除「${provider.name}」后不可恢复，确定继续？`)) return;
    setDeletingId(provider.id);
    setError(null);
    setSecretsIssue(false);
    try {
      await deleteAiProvider(provider.id);
      setProviders((prev) => prev.filter((item) => item.id !== provider.id));
      if (editingId === provider.id) closeForm();
    } catch (cause) {
      reportError(cause);
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(SECRETS_CMD);
      setCmdCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCmdCopied(false), 2000);
    } catch {
      // 剪贴板不可用时用户仍可手动选中复制
    }
  };

  const renderTestLine = (provider: AiProviderData) => {
    const result = testResults[provider.id];
    if (result?.ok) {
      return (
        <p className="text-[11px] text-emerald-600 truncate">
          测试通过 · {result.latencyMs != null ? `${result.latencyMs}ms` : '已完成'}
          {result.model ? ` · ${result.model}` : ''}
        </p>
      );
    }
    if (result && !result.ok) {
      return (
        <p className="text-[11px] text-rose-500 truncate" title={result.error ?? undefined}>
          测试失败：{shorten(result.error ?? '上游未返回原因')}
        </p>
      );
    }
    if (provider.lastTestOk === true) {
      return <p className="text-[11px] text-emerald-600">上次测试通过</p>;
    }
    if (provider.lastTestOk === false) {
      return (
        <p className="text-[11px] text-rose-500 truncate" title={provider.lastTestError ?? undefined}>
          上次测试失败：{shorten(provider.lastTestError ?? '上游未返回原因')}
        </p>
      );
    }
    return <p className="text-[11px] text-slate-400">尚未测试</p>;
  };

  const atLimit = providers.length >= 5;
  const editingTarget = editingId ? providers.find((item) => item.id === editingId) : undefined;

  return (
    <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
          <Cpu size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-700">模型配置</h3>
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
            接入本机的 Ollama / vLLM，或云端 OpenAI 兼容服务。配置后优先使用这里的默认模型。
          </p>
        </div>
        {!formOpen && (
          <button
            type="button"
            onClick={openCreate}
            disabled={atLimit}
            aria-label="新增模型配置"
            className="ml-auto shrink-0 flex items-center gap-1 text-xs font-bold text-indigo-700 bg-white border border-indigo-200 hover:bg-indigo-50 disabled:opacity-50 px-3 py-2 rounded-xl transition-colors"
          >
            <Plus size={14} /> 新增
          </button>
        )}
      </div>

      {loading && <p className="text-xs text-slate-400">正在读取模型配置…</p>}

      {!loading && providers.length === 0 && (
        <p className="text-xs text-slate-400 leading-relaxed">
          还没有模型配置。不配置也能用，环境变量里的模型会作为兜底。
        </p>
      )}

      {providers.length > 0 && (
        <ul className="flex flex-col gap-2">
          {providers.map((provider) => {
            const isEditing = editingId === provider.id;
            return (
              <li
                key={provider.id}
                className={`flex items-start gap-2 border rounded-xl px-3 py-2 transition-colors ${
                  isEditing ? 'bg-indigo-50/60 border-indigo-200' : 'bg-white/70 border-slate-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openEdit(provider)}
                  aria-label={`编辑 ${provider.name}`}
                  className="flex-1 min-w-0 text-left rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                >
                  <p className="text-xs font-semibold text-slate-600 truncate flex items-center gap-1.5">
                    <span className="truncate">{provider.name}</span>
                    <span
                      className={`shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        provider.kind === 'local'
                          ? 'text-sky-700 bg-sky-50'
                          : 'text-indigo-700 bg-indigo-50'
                      }`}
                    >
                      {provider.kind === 'local' ? '本机' : '云端'}
                    </span>
                    {provider.isDefault && (
                      <span className="shrink-0 text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
                        默认
                      </span>
                    )}
                    {provider.apiKeyHint && (
                      <span className="shrink-0 text-[10px] text-slate-400">{provider.apiKeyHint}</span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">
                    {provider.model} · {provider.baseUrl}
                  </p>
                  {renderTestLine(provider)}
                </button>

                <div className="shrink-0 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleTest(provider.id)}
                    disabled={testingId !== null}
                    aria-label={`测试 ${provider.name} 连接`}
                    className="text-slate-400 hover:text-indigo-600 disabled:opacity-50 p-1.5 rounded-lg hover:bg-indigo-50 transition-colors"
                  >
                    <RefreshCw size={15} className={testingId === provider.id ? 'animate-spin' : ''} />
                  </button>
                  {!provider.isDefault && (
                    <button
                      type="button"
                      onClick={() => void handleSetDefault(provider.id)}
                      disabled={defaultingId !== null}
                      aria-label={`将 ${provider.name} 设为默认`}
                      className="text-slate-400 hover:text-amber-500 disabled:opacity-50 p-1.5 rounded-lg hover:bg-amber-50 transition-colors"
                    >
                      <Star size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(provider)}
                    disabled={deletingId !== null}
                    aria-label={`删除 ${provider.name}`}
                    className="text-slate-400 hover:text-rose-500 disabled:opacity-50 p-1.5 rounded-lg hover:bg-rose-50 transition-colors"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {atLimit && (
        <p className="text-xs text-amber-600">最多 5 个模型配置，请先删除不用的。</p>
      )}

      {formOpen && (
        <div className="rounded-2xl border border-slate-100 bg-white/70 p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-600">
              {editingId ? '编辑模型配置' : '新增模型配置'}
            </p>
            {editingId && editingTarget?.apiKeyHint && (
              <button
                type="button"
                onClick={() => void handleClearKey(editingId)}
                disabled={clearingId !== null}
                aria-label="清除已保存的 API Key"
                className="text-[11px] font-bold text-rose-500 hover:text-rose-600 disabled:opacity-50 px-2 py-1 rounded-lg hover:bg-rose-50 transition-colors"
              >
                {clearingId === editingId ? '清除中…' : '清除 Key'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-400">
              名称
              <input
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="例如：本机 Ollama"
                maxLength={40}
                className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal text-slate-700 outline-none focus:border-indigo-300"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-400">
              类型
              <select
                value={form.kind}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, kind: event.target.value as 'local' | 'cloud' }))
                }
                className="bg-white border border-slate-200 rounded-xl px-2 py-2 text-sm font-normal text-slate-600 outline-none focus:border-indigo-300"
              >
                <option value="local">本机</option>
                <option value="cloud">云端</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-400 sm:col-span-2">
              服务地址
              <input
                value={form.baseUrl}
                onChange={(event) => setForm((prev) => ({ ...prev, baseUrl: event.target.value }))}
                placeholder="http://127.0.0.1:11434/v1"
                maxLength={300}
                spellCheck={false}
                className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal text-slate-700 outline-none focus:border-indigo-300"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-400">
              模型名
              <input
                value={form.model}
                onChange={(event) => setForm((prev) => ({ ...prev, model: event.target.value }))}
                placeholder="qwen2.5:7b"
                maxLength={120}
                spellCheck={false}
                className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal text-slate-700 outline-none focus:border-indigo-300"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-400">
              API Key
              <input
                type="password"
                value={form.apiKey}
                onChange={(event) => setForm((prev) => ({ ...prev, apiKey: event.target.value }))}
                placeholder="本地服务可留空"
                maxLength={300}
                autoComplete="new-password"
                className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-normal text-slate-700 outline-none focus:border-indigo-300"
              />
            </label>
          </div>
          {editingId && (
            <p className="text-[11px] text-slate-400">
              留空表示不修改已保存的 Key；需要彻底移除请点右上角「清除 Key」。
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={saving}
              aria-label={editingId ? '保存模型配置' : '创建模型配置'}
              className="flex items-center justify-center gap-1.5 text-xs font-bold text-[var(--on-accent)] bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-4 py-2 rounded-xl transition-colors"
            >
              {saving ? '保存中…' : editingId ? '保存修改' : '添加配置'}
            </button>
            <button
              type="button"
              onClick={closeForm}
              aria-label="取消编辑模型配置"
              className="text-xs font-bold text-slate-500 hover:text-slate-700 px-3 py-2 rounded-xl hover:bg-white transition-colors"
            >
              取消
            </button>
          </div>

          {formError && (
            <p className="text-xs text-rose-500" role="alert">
              {formError}
            </p>
          )}
        </div>
      )}

      {secretsIssue && (
        <div
          className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 flex flex-col gap-2"
          role="alert"
        >
          <p className="text-xs font-semibold text-amber-700 flex items-center gap-1.5">
            <AlertTriangle size={13} /> 服务端缺少 SECRETS_KEY，云端 Key 无法加密保存
          </p>
          <p className="text-[11px] text-amber-700/80 leading-relaxed">
            先生成一把密钥，把它写进 <code className="text-amber-800">.env.local</code> 后重启服务，
            再回来保存。
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 text-[11px] bg-white rounded-xl px-3 py-2 border border-amber-100 text-slate-600 truncate">
              {SECRETS_CMD}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyCommand()}
              aria-label="复制生成 SECRETS_KEY 的命令"
              className="shrink-0 flex items-center gap-1 text-xs font-bold text-amber-700 bg-white border border-amber-200 hover:bg-amber-100 px-3 py-2 rounded-xl transition-colors"
            >
              {cmdCopied ? <Check size={13} /> : <Copy size={13} />}
              {cmdCopied ? '已复制' : '复制'}
            </button>
          </div>
        </div>
      )}

      {error && !formError && (
        <p className="text-xs text-rose-500" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
