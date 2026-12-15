import webpush from 'web-push';
import type { PushSubscriptionRow, ReminderPushPayload } from './reminders/core';

/**
 * Web Push 发送封装：VAPID 配置来自环境变量，未配置时视为「后台推送未启用」，
 * 服务端调度器会跳过启动，页面内提醒不受影响。
 */

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

const DEFAULT_SUBJECT = 'mailto:admin@daymind.local';

export function getVapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return {
    publicKey,
    privateKey,
    subject: process.env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT,
  };
}

export function isPushConfigured(): boolean {
  return getVapidConfig() !== null;
}

/** 配置全局 VAPID 详情；未配置返回 null */
export function configureWebPush(): VapidConfig | null {
  const config = getVapidConfig();
  if (!config) return null;
  webpush.setVapidDetails(config.subject, config.publicKey, config.privateKey);
  return config;
}

export async function sendWebPush(
  subscription: Pick<PushSubscriptionRow, 'endpoint' | 'p256dh' | 'auth'>,
  payload: ReminderPushPayload,
): Promise<void> {
  await webpush.sendNotification(
    {
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    },
    JSON.stringify(payload),
    { TTL: 300, urgency: 'high' },
  );
}
