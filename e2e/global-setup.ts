import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import { BASE_URL, INBOX_PATH, SMTP_PID_FILE, SMTP_PORT } from './support/config';

const SINK_SCRIPT = resolve(process.cwd(), 'scripts', 'e2e-smtp-sink.mjs');

function killPreviousSink(): void {
  if (!existsSync(SMTP_PID_FILE)) return;
  const pid = Number(readFileSync(SMTP_PID_FILE, 'utf8').trim());
  if (Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(pid);
    } catch {
      // 上一次运行已经退出，忽略
    }
  }
  rmSync(SMTP_PID_FILE, { force: true });
}

function isPortOpen(port: number): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const socket = connect({ host: '127.0.0.1', port });
    const done = (open: boolean) => {
      socket.destroy();
      resolvePromise(open);
    };
    socket.setTimeout(500);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

async function waitForSink(timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortOpen(SMTP_PORT)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`SMTP sink 没有在 ${timeoutMs}ms 内监听 127.0.0.1:${SMTP_PORT}`);
}

interface HealthPayload {
  ok?: boolean;
  data?: { db?: string; mailConfigured?: boolean; aiConfigured?: boolean };
}

/** 确认服务用的是测试库，且邮件走本地 sink（防止 .env.local 的真实 SMTP 配置生效） */
async function assertServerReady(): Promise<void> {
  const response = await fetch(`${BASE_URL}/api/health`);
  const payload = (await response.json()) as HealthPayload;

  if (!response.ok || payload.data?.db !== 'up') {
    throw new Error(`/api/health 未就绪：${response.status} ${JSON.stringify(payload)}`);
  }
  if (!payload.data.mailConfigured) {
    throw new Error('邮件服务未配置，忘记密码用例无法运行（检查 webServer.env 的 SMTP_*）');
  }
}

/**
 * 全局准备：
 * 1. 清掉上次遗留的 sink 与收件日志；
 * 2. 启动本地 SMTP sink（进程独立，避免占住 Playwright 主进程）；
 * 3. 校验 /api/health：数据库可用且 SMTP 指向本地 sink。
 *
 * 测试库的删除与迁移在 webServer 启动前完成（见 e2e/prepare-db.mjs 顶部说明）。
 */
export default async function globalSetup(): Promise<void> {
  killPreviousSink();
  rmSync(INBOX_PATH, { force: true });

  const sink = spawn(process.execPath, [SINK_SCRIPT], {
    cwd: process.cwd(),
    stdio: 'ignore',
  });
  sink.unref();
  if (sink.pid) writeFileSync(SMTP_PID_FILE, String(sink.pid));

  await waitForSink();
  await assertServerReady();
}
