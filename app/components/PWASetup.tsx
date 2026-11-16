'use client';
import { useEffect } from 'react';

/** 生产环境注册 service worker（开发环境跳过，避免与热更新冲突） */
export default function PWASetup() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .catch((error) => console.error('[pwa] service worker register failed', error));
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);

  return null;
}
