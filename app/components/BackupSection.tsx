'use client';
import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, UploadCloud } from 'lucide-react';
import { importBackupFile, type BackupImportResult } from '../../lib/api';
import { useAppStore } from '../store/useAppStore';

type ImportMode = 'merge' | 'replace';

const MODE_LABEL: Record<ImportMode, string> = {
  merge: '合并导入',
  replace: '覆盖导入',
};

const MODE_HINT: Record<ImportMode, string> = {
  merge: '按业务去重键跳过已存在的数据，不会产生重复任务或习惯。',
  replace: '先清空当前账号的任务、习惯、专注、心情、对话、目标与日记，再写入备份数据。',
};

const IMPORTED_FIELDS: { key: keyof BackupImportResult['imported']; label: string }[] = [
  { key: 'tasks', label: '任务' },
  { key: 'habits', label: '习惯' },
  { key: 'habitChecks', label: '打卡' },
  { key: 'focusSessions', label: '专注' },
  { key: 'moodLogs', label: '心情' },
  { key: 'chatMessages', label: '对话' },
  { key: 'goals', label: '目标' },
  { key: 'journalEntries', label: '日记' },
];

const SKIPPED_FIELDS: { key: keyof BackupImportResult['skipped']; label: string }[] = [
  { key: 'tasks', label: '任务' },
  { key: 'habits', label: '习惯' },
  { key: 'focusSessions', label: '专注' },
  { key: 'moodLogs', label: '心情' },
  { key: 'chatMessages', label: '对话' },
  { key: 'goals', label: '目标' },
  { key: 'journalEntries', label: '日记' },
];

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 数据备份导入：选择 JSON 文件，选择合并/覆盖模式，覆盖需二次确认，导入后展示统计。
 */
export default function BackupSection() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<ImportMode>('merge');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BackupImportResult | null>(null);

  const pickFile = () => inputRef.current?.click();

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    setFile(next);
    setError(null);
    setResult(null);
    // 允许再次选择同一个文件时仍触发 change
    event.target.value = '';
  };

  const handleImport = async () => {
    if (!file || importing) return;
    if (mode === 'replace' && !confirmReplace) {
      setError('覆盖导入需要先勾选二次确认');
      return;
    }
    setImporting(true);
    setError(null);
    setResult(null);
    try {
      const data = await importBackupFile(file, mode, mode === 'replace' ? true : undefined);
      setResult(data);
      setFile(null);
      setConfirmReplace(false);
      await useAppStore.getState().bootstrap();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导入失败，请稍后重试');
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="bg-white/60 backdrop-blur-2xl border border-white/80 rounded-[24px] p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
          <UploadCloud size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-700">备份导入</h3>
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
            从导出的 JSON 备份恢复数据，支持合并与覆盖两种模式，单个文件不超过 10 MB。
          </p>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={pickFile}
          className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 bg-white border border-indigo-200 hover:bg-indigo-50 px-3 py-2 rounded-xl transition-colors"
        >
          <FileUp size={14} /> 选择备份文件
        </button>
        <span className="text-[11px] text-slate-400 truncate">
          {file ? `${file.name} · ${formatSize(file.size)}` : '尚未选择文件'}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {(Object.keys(MODE_LABEL) as ImportMode[]).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={mode === value}
            onClick={() => {
              setMode(value);
              if (value !== 'replace') setConfirmReplace(false);
            }}
            className={`text-xs font-bold px-3 py-2 rounded-xl border transition-colors ${
              mode === value
                ? 'bg-indigo-600 text-[var(--on-accent)] border-indigo-600'
                : 'bg-white/70 text-slate-600 border-slate-200 hover:border-indigo-300'
            }`}
          >
            {MODE_LABEL[value]}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-slate-400 leading-relaxed">{MODE_HINT[mode]}</p>

      {mode === 'replace' && (
        <label className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmReplace}
            onChange={(event) => setConfirmReplace(event.target.checked)}
            className="mt-0.5 accent-rose-500"
          />
          <span className="text-xs font-semibold text-rose-700 flex items-center gap-1.5">
            <AlertTriangle size={13} /> 我确认覆盖会删除当前账号的现有任务与习惯等数据
          </span>
        </label>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleImport()}
          disabled={!file || importing || (mode === 'replace' && !confirmReplace)}
          className="bg-indigo-600 text-[var(--on-accent)] text-sm font-bold px-4 py-2 rounded-xl shadow-sm hover:bg-indigo-700 transition-colors disabled:opacity-50"
        >
          {importing ? '导入中…' : '开始导入'}
        </button>
      </div>

      {error && (
        <p className="text-xs text-rose-500" role="alert">
          {error}
        </p>
      )}

      {result && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 flex flex-col gap-2" role="status">
          <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
            <CheckCircle2 size={13} /> {MODE_LABEL[result.mode]}完成
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {IMPORTED_FIELDS.map((field) => (
              <span key={field.key} className="text-[11px] text-slate-600">
                导入{field.label}：
                <b className="text-emerald-700">{result.imported[field.key]}</b>
              </span>
            ))}
          </div>
          {result.mode === 'merge' && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {SKIPPED_FIELDS.map((field) => (
                <span key={field.key} className="text-[11px] text-slate-500">
                  跳过{field.label}：<b className="text-slate-600">{result.skipped[field.key]}</b>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}