'use client';
import { useEffect } from 'react';

/** 把 VAPID 公钥（base64url）转成 PushManager 需要的 Uint8Array */
function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

interface PushConfigResponse {
  ok?: boolean;
  data?: { configured?: boolean; publicKey?: string | null };
}

async function syncPushSubscription(): Promise<void> {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

  const configResponse = await fetch('/api/push', { cache: 'no-store' });
  if (!configResponse.ok) return;
  const configPayload = (await configResponse.json().catch(() => null)) as PushConfigResponse | null;
  const publicKey = configPayload?.data?.publicKey;
  if (!configPayload?.ok || !publicKey) return;

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) return;

  await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: json.endpoint, keys: { p256dh, auth } }),
  });
}

/**
 * 后台推送订阅准备：仅在已授权通知 + 生产环境（注册了 Service Worker）时生效。
 * 订阅后服务端调度器可在页面/浏览器关闭时通过 Web Push 弹出通知。
 */
export default function PushSetup() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      return;
    }

    let cancelled = false;
    const sync = () => {
      if (cancelled) return;
      void syncPushSubscription().catch((error) => {
        console.warn('[push] 订阅失败', error);
      });
    };

    sync();
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('daymind:push-refresh', sync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('daymind:push-refresh', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return null;
}
