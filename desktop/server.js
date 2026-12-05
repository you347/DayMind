const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const HEALTH_TIMEOUT_MS = 60_000;
const HEALTH_INTERVAL_MS = 300;

/** 让系统分配一个空闲端口，避免和用户已有的 3000 冲突 */
function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** 读取 KEY=VALUE 形式的本机配置（可选），支持引号与注释 */
function readEnvFile(file) {
  const result = {};
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return result;
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/** 会话与云端 Key 加密密钥必须跨重启稳定，首次运行时生成并落盘 */
function readOrCreateSecrets(userDataDir) {
  const file = path.join(userDataDir, 'secrets.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed.authSecret && parsed.secretsKey) return parsed;
  } catch {
    // 文件缺失或损坏时重新生成
  }
  const secrets = {
    authSecret: crypto.randomBytes(32).toString('base64url'),
    secretsKey: crypto.randomBytes(32).toString('base64url'),
  };
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  return secrets;
}

/** 首次启动从安装包里的已迁移空库复制一份到用户目录，之后数据都在用户目录 */
function ensureDatabase(userDataDir, templateDb) {
  const dbPath = path.join(userDataDir, 'daymind.db');
  if (!fs.existsSync(dbPath)) {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.copyFileSync(templateDb, dbPath);
  }
  return dbPath;
}

async function waitForHealth(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) {
        const body = await response.json();
        if (body && body.data && body.data.db === 'up') return;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, HEALTH_INTERVAL_MS));
  }
  throw new Error(`DayMind 服务启动超时：${lastError ? lastError.message : 'health 未就绪'}`);
}

/**
 * 启动安装包内置的 Next standalone 服务。
 * 以 ELECTRON_RUN_AS_NODE 复用应用自带的 Node，无需额外运行时。
 */
async function startEmbeddedServer({ serverDir, templateDb, userDataDir, onLog }) {
  const port = await getFreePort();
  const secrets = readOrCreateSecrets(userDataDir);
  const dbPath = ensureDatabase(userDataDir, templateDb);
  const userEnv = readEnvFile(path.join(userDataDir, 'daymind.env'));

  const env = {
    ...userEnv,
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    DATABASE_URL: `file:${dbPath.replace(/\\/g, '/')}`,
    AUTH_SECRET: secrets.authSecret,
    SECRETS_KEY: secrets.secretsKey,
  };
  // 安装包里不要带着构建机的外壳变量；数据库与密钥始终以用户目录为准
  delete env.ELECTRON_RUN_AS_NODE_ORIGINAL;

  const serverPath = path.join(serverDir, 'server.js');
  const child = spawn(process.execPath, [serverPath], {
    cwd: serverDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const log = (chunk) => {
    if (typeof onLog === 'function') onLog(String(chunk).trimEnd());
  };
  child.stdout.on('data', log);
  child.stderr.on('data', log);

  const exited = new Promise((_, reject) => {
    child.once('exit', (code, signal) => {
      reject(new Error(`DayMind 服务进程意外退出（code=${code}, signal=${signal}）`));
    });
  });

  await Promise.race([waitForHealth(port, HEALTH_TIMEOUT_MS), exited]);

  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    stop() {
      try {
        child.kill();
      } catch {
        // 已退出时忽略
      }
    },
  };
}

module.exports = { startEmbeddedServer, readEnvFile };