import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** 与 playwright.config.ts 保持一致 */
export const BASE_URL = 'http://127.0.0.1:3210';
export const SMTP_PORT = 2525;

export const ROOT = process.cwd();
export const INBOX_PATH = resolve(ROOT, '.e2e-inbox.log');
export const MESSAGE_END = '---MESSAGE-END---';

/** sink 进程号写在系统临时目录，避免往仓库里落文件 */
export const SMTP_PID_FILE = join(tmpdir(), 'daymind-e2e-smtp.pid');

/** 测试库文件（不含 dev.db） */
export const DB_FILES = [
  'prisma/e2e.db',
  'prisma/e2e.db-journal',
  'prisma/e2e.db-wal',
  'prisma/e2e.db-shm',
].map((file) => resolve(ROOT, file));
