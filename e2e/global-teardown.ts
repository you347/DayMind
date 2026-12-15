import { existsSync, readFileSync, rmSync } from 'node:fs';
import { INBOX_PATH, SMTP_PID_FILE } from './support/config';

function stopSink(): void {
  if (!existsSync(SMTP_PID_FILE)) return;
  const pid = Number(readFileSync(SMTP_PID_FILE, 'utf8').trim());
  if (Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(pid);
    } catch {
      // 已经退出
    }
  }
  rmSync(SMTP_PID_FILE, { force: true });
}

/**
 * 全局清理：关闭 SMTP sink、删除收件日志。
 *
 * 测试库位于 PostgreSQL（库名含 e2e），不在此处删除；
 * 下次运行由 e2e/prepare-db.mjs 在启动服务前统一重置。
 */
export default async function globalTeardown(): Promise<void> {
  stopSink();
  // 给 sink 一点时间释放文件句柄，再删除收件日志
  await new Promise((r) => setTimeout(r, 200));
  rmSync(INBOX_PATH, { force: true });
}
