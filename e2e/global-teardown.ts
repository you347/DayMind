import { existsSync, readFileSync, rmSync } from 'node:fs';
import { DB_FILES, INBOX_PATH, SMTP_PID_FILE } from './support/config';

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

/** 删除测试库（同步，供 globalTeardown 与 process exit 兜底复用） */
function removeDatabaseSync(): boolean {
  let removedAll = true;
  for (const file of DB_FILES) {
    if (!existsSync(file)) continue;
    try {
      rmSync(file, { force: true });
    } catch {
      removedAll = false;
    }
  }
  return removedAll;
}

/**
 * 全局清理：关闭 SMTP sink、删除收件日志与测试库。
 *
 * globalTeardown 在 Playwright 停止 webServer 之前执行，Windows 上
 * SQLite 文件此时可能仍被占用，因此再注册一个 process exit 兜底：
 * 等 webServer 退出后再删一次。
 */
export default async function globalTeardown(): Promise<void> {
  stopSink();
  // 给 sink 一点时间释放文件句柄，再删除收件日志
  await new Promise((r) => setTimeout(r, 200));
  rmSync(INBOX_PATH, { force: true });

  if (!removeDatabaseSync()) {
    process.once('exit', () => {
      if (!removeDatabaseSync()) {
        console.warn('[e2e] 测试库仍被占用，下次运行会自动重建');
      }
    });
  }
}
