'use client';
import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * 路由级错误边界：任何渲染错误都不该让用户看到 Next 默认的白色报错页。
 * 数据都落在本机 SQLite，页面崩了也不会丢，重试或刷新即可。
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[app] render error', error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-gradient-to-br from-[#F4F7FB] to-[#EAF0F8] text-slate-800">
      <div className="w-full max-w-md bg-white/70 backdrop-blur-2xl border border-white rounded-[32px] p-8 text-center shadow-lg">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center">
          <AlertTriangle size={22} />
        </div>
        <h1 className="mt-5 text-xl font-extrabold text-[#1E3A8A]">页面出了点小状况</h1>
        <p className="mt-2 text-sm text-slate-500 leading-relaxed">
          你的数据都保存在本机数据库里，没有丢失。可以重试一次，或者刷新页面。
        </p>
        {error.digest && (
          <p className="mt-3 text-[11px] text-slate-400 font-mono break-all">错误编号：{error.digest}</p>
        )}
        <div className="mt-6 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 transition-colors"
          >
            重试
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl text-sm font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            刷新页面
          </button>
        </div>
      </div>
    </div>
  );
}
