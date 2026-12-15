const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, session, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

/**
 * DayMind 灵动岛桌面壳。
 *
 * 契约来自 DYNAMIC_ISLAND_PROMPT.md：
 * - 透明、无边框、置顶（层级 'screen-saver'）、默认鼠标穿透 + forward；
 * - 四态尺寸表是唯一数据源，窗口尺寸 = 内容尺寸 + 两侧 padding（保证动画不被裁切）；
 * - 位置以 workArea 顶部中心为锚点，切换状态只调一次 setBounds；
 * - 拖拽结束后重算锚点；显示器/缩放变化时重算并广播。
 */

const DEFAULT_URL = 'http://127.0.0.1:3000';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * 只允许本机 http(s) 地址：DAYMIND_URL 是壳唯一的远程内容来源，
 * 一旦指向外部站点，preload 暴露的岛 IPC 就会跟着落到那个源上。
 */
function resolveBaseUrl(raw) {
  if (!raw) return DEFAULT_URL;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
    if (!LOOPBACK_HOSTS.has(url.hostname)) throw new Error('host');
    return url.origin;
  } catch {
    console.warn(`[security] DAYMIND_URL 仅允许本机 http(s) 地址，已回退到 ${DEFAULT_URL}`);
    return DEFAULT_URL;
  }
}

const BASE_URL = resolveBaseUrl(process.env.DAYMIND_URL);
const PARTITION = 'persist:daymind';
/** 窗口比内容大出来的边距（每边） */
const PAD = 12;
const IS_SMOKE = process.argv.includes('--smoke');

// Windows 系统通知需要显式 AppUserModelId，否则原生通知可能不显示
if (process.platform === 'win32') app.setAppUserModelId('com.daymind.island');

function isSameOrigin(target) {
  try {
    return new URL(target).origin === BASE_URL;
  } catch {
    return false;
  }
}

/** 拦截一切离开 DayMind 同源的导航与新窗口，避免 IPC 暴露面跟着页面漂走 */
function hardenWindow(win, label) {
  const block = (event, url) => {
    if (isSameOrigin(url)) return;
    event.preventDefault();
    console.warn(`[security] ${label} 已拦截外部导航：${url}`);
  };
  win.webContents.on('will-navigate', block);
  win.webContents.on('will-redirect', block);
  win.webContents.setWindowOpenHandler(({ url }) => {
    console.warn(`[security] ${label} 已拦截新窗口：${url}`);
    return { action: 'deny' };
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
}

/** 只放行提醒通知与剪贴板写入，其余权限（摄像头/麦克风/定位等）一律拒绝 */
function hardenSession() {
  const allowed = new Set(['notifications', 'clipboard-sanitized-write']);
  const ses = session.fromPartition(PARTITION);
  const granted = (permission, origin) => allowed.has(permission) && isSameOrigin(origin);

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(granted(permission, details?.requestingUrl ?? webContents.getURL()));
  });
  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    granted(permission, requestingOrigin),
  );
}

const STATE_TABLE = {
  idle: { width: 260, height: 42, passthrough: true },
  hover: { width: 500, height: 60, passthrough: false },
  expanded: { width: 860, height: 150, passthrough: false },
  panel: { width: 860, height: 400, passthrough: false },
};

let islandWin = null;
let appWin = null;
let tray = null;
let currentState = 'idle';
/** 缓存锚点：只在创建、拖拽结束、显示器变化时重算 */
let anchorCenterX = 0;
let anchorTopY = 0;
let targetDisplayId = null;

function computeAnchor() {
  const display =
    (targetDisplayId && screen.getAllDisplays().find((item) => item.id === targetDisplayId)) ||
    screen.getPrimaryDisplay();
  targetDisplayId = display.id;
  const area = display.workArea;
  anchorCenterX = area.x + area.width / 2;
  anchorTopY = area.y;
}

function boundsFor(state) {
  const meta = STATE_TABLE[state] || STATE_TABLE.idle;
  const width = meta.width + PAD * 2;
  const height = meta.height + PAD * 2;
  return {
    x: Math.round(anchorCenterX - width / 2),
    y: anchorTopY,
    width,
    height,
  };
}

function applyState(win, state) {
  if (!win || win.isDestroyed()) return null;
  const next = STATE_TABLE[state] ? state : 'idle';
  const bounds = boundsFor(next);
  win.setBounds(bounds, false);
  win.setIgnoreMouseEvents(STATE_TABLE[next].passthrough, { forward: true });
  currentState = next;
  return bounds;
}

function createIslandWindow() {
  computeAnchor();
  const win = new BrowserWindow({
    ...boundsFor('idle'),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    focusable: true,
    show: false,
    title: '',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      partition: PARTITION,
    },
  });

  // 先登记到全局，保证页面首帧发起的 resize IPC 能通过来源校验
  islandWin = win;
  hardenWindow(win, '灵动岛');
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setMenu(null);

  win.once('ready-to-show', () => win.showInactive());
  win.on('closed', () => {
    islandWin = null;
  });

  win.loadURL(`${BASE_URL}/island`);
  return win;
}

/** 壳内打开完整 DayMind（共用同一个 session，登录后岛自动恢复） */
function openAppWindow() {
  if (appWin && !appWin.isDestroyed()) {
    if (appWin.isMinimized()) appWin.restore();
    appWin.focus();
    return;
  }
  appWin = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'DayMind',
    backgroundColor: '#F4F7FB',
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  hardenWindow(appWin, '主窗口');
  appWin.loadURL(BASE_URL);
  appWin.on('closed', () => {
    appWin = null;
    // 登录/改完数据回到岛时刷新一次
    if (islandWin && !islandWin.isDestroyed()) islandWin.webContents.reload();
  });
}


/** ---------- 后台通知：服务端调度写入队列 → 主进程轮询弹原生通知 ---------- */
const DESKTOP_PUSH_POLL_MS = 10_000;
/** 定期重登记，避免服务端重建测试库后设备登记丢失 */
const DESKTOP_REGISTER_TTL_MS = 5 * 60 * 1000;
let desktopPushTimer = null;
let desktopPushRunning = false;
let desktopRegisteredCookie = null;
let desktopRegisteredAt = 0;
let desktopDeviceId = null;

function getDesktopDeviceId() {
  if (desktopDeviceId) return desktopDeviceId;
  const file = path.join(app.getPath('userData'), 'daymind-device-id');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (/^[a-f0-9]{16,64}$/i.test(saved)) {
      desktopDeviceId = saved.toLowerCase();
      return desktopDeviceId;
    }
  } catch {
    // 首次启动还没有设备标识
  }
  const generated = crypto.randomBytes(16).toString('hex');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, generated, 'utf8');
  } catch (error) {
    console.warn('[push] 保存设备标识失败：', error.message);
  }
  desktopDeviceId = generated;
  return desktopDeviceId;
}

async function readSessionCookie() {
  try {
    const cookies = await session.fromPartition(PARTITION).cookies.get({ url: BASE_URL });
    const cookie = cookies.find((item) => item.name === 'daymind_session');
    return cookie ? `daymind_session=${cookie.value}` : null;
  } catch {
    return null;
  }
}

function showNativeNotification(payload) {
  if (!Notification.isSupported()) return;
  try {
    const notification = new Notification({
      title: payload.title || 'DayMind 提醒',
      body: payload.body || '',
      icon: path.join(__dirname, '..', 'public', 'icon-512.png'),
    });
    notification.on('click', () => openAppWindow());
    notification.show();
  } catch (error) {
    console.warn('[push] 弹出系统通知失败：', error.message);
  }
}

async function pollDesktopNotifications() {
  if (desktopPushRunning) return;
  desktopPushRunning = true;
  try {
    const cookie = await readSessionCookie();
    if (!cookie) {
      desktopRegisteredCookie = null;
      return;
    }
    const headers = { Cookie: cookie, Origin: BASE_URL, 'Content-Type': 'application/json' };
    const deviceId = getDesktopDeviceId();
    if (
      desktopRegisteredCookie !== cookie ||
      Date.now() - desktopRegisteredAt > DESKTOP_REGISTER_TTL_MS
    ) {
      const register = await fetch(`${BASE_URL}/api/push/desktop`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ deviceId }),
      });
      if (!register.ok) return;
      desktopRegisteredCookie = cookie;
      desktopRegisteredAt = Date.now();
    }
    const response = await fetch(
      `${BASE_URL}/api/desktop/notifications?deviceId=${encodeURIComponent(deviceId)}`,
      { headers: { Cookie: cookie } },
    );
    if (response.status === 401) {
      desktopRegisteredCookie = null;
      return;
    }
    if (!response.ok) return;
    const body = await response.json().catch(() => null);
    const list =
      body && body.ok && body.data && Array.isArray(body.data.notifications)
        ? body.data.notifications
        : [];
    for (const item of list) showNativeNotification(item);
  } catch (error) {
    console.warn('[push] 桌面通知轮询失败：', error.message);
  } finally {
    desktopPushRunning = false;
  }
}

function startDesktopPush() {
  if (desktopPushTimer) return;
  void pollDesktopNotifications();
  desktopPushTimer = setInterval(() => void pollDesktopNotifications(), DESKTOP_PUSH_POLL_MS);
}

/** 托盘：没有任务栏图标的窗口必须给一个退出入口 */
function createTray() {
  try {
    const icon = nativeImage
      .createFromPath(path.join(__dirname, '..', 'public', 'icon-512.png'))
      .resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip('DayMind 灵动岛');
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '打开 DayMind', click: () => openAppWindow() },
        {
          label: '显示/隐藏灵动岛',
          click: () => {
            if (!islandWin || islandWin.isDestroyed()) {
              islandWin = createIslandWindow();
              return;
            }
            if (islandWin.isVisible()) islandWin.hide();
            else islandWin.showInactive();
          },
        },
        { type: 'separator' },
        { label: '退出', click: () => app.quit() },
      ]),
    );
  } catch (error) {
    console.warn('[tray] 创建托盘失败：', error.message);
  }
}

/**
 * 只接受灵动岛窗口、且页面仍在 DayMind 同源的 IPC 调用。
 * 防止同一分区里的其它渲染进程、或岛页面被导航到外部后继续借用岛能力。
 */
function isTrustedIslandSender(event, channel) {
  const frameUrl = event.senderFrame?.url ?? '';
  const trusted =
    islandWin !== null &&
    !islandWin.isDestroyed() &&
    event.sender === islandWin.webContents &&
    isSameOrigin(frameUrl);
  if (!trusted) {
    console.warn(`[security] 拒绝非灵动岛来源的 IPC：${channel}（${frameUrl || 'unknown'}）`);
  }
  return trusted;
}

function registerIpc() {
  ipcMain.handle('island:resize', (event, payload) => {
    if (!isTrustedIslandSender(event, 'island:resize')) return null;
    const win = BrowserWindow.fromWebContents(event.sender);
    const state = payload && typeof payload.state === 'string' ? payload.state : 'idle';
    const bounds = applyState(win, state);
    return bounds;
  });

  ipcMain.on('island:passthrough', (event, enabled) => {
    if (!isTrustedIslandSender(event, 'island:passthrough')) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(Boolean(enabled), { forward: true });
    }
  });

  ipcMain.on('island:drag', (event, payload) => {
    if (!isTrustedIslandSender(event, 'island:drag')) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const dx = Number(payload?.dx) || 0;
    const dy = Number(payload?.dy) || 0;
    const [x, y] = win.getPosition();
    win.setPosition(Math.round(x + dx), Math.round(y + dy), false);
  });

  ipcMain.on('island:drag-end', (event) => {
    if (!isTrustedIslandSender(event, 'island:drag-end')) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const bounds = win.getBounds();
    anchorCenterX = bounds.x + bounds.width / 2;
    anchorTopY = bounds.y;
    const display = screen.getDisplayMatching(bounds);
    targetDisplayId = display.id;
  });

  ipcMain.on('island:open-app', (event) => {
    if (!isTrustedIslandSender(event, 'island:open-app')) return;
    openAppWindow();
  });
}

function watchDisplays() {
  const onChange = () => {
    computeAnchor();
    if (islandWin && !islandWin.isDestroyed()) {
      applyState(islandWin, currentState);
      islandWin.webContents.send('island:state-changed', currentState);
    }
  };
  screen.on('display-metrics-changed', onChange);
  screen.on('display-added', onChange);
  screen.on('display-removed', onChange);
}

async function setSmokeCookie() {
  const token = process.env.DAYMIND_SMOKE_TOKEN;
  if (!token) return;
  await session.fromPartition(PARTITION).cookies.set({
    url: BASE_URL,
    name: 'daymind_session',
    value: token,
    httpOnly: true,
    sameSite: 'lax',
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runSmoke(win) {
  await setSmokeCookie();
  win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await delay(1500);

  for (const state of Object.keys(STATE_TABLE)) {
    await win.webContents.executeJavaScript(
      `window.__daymindIslandGo && window.__daymindIslandGo('${state}')`,
    );
    await delay(700);
    const bounds = win.getBounds();
    const image = await win.webContents.capturePage();
    const file = path.join(__dirname, `.smoke-${state}.png`);
    fs.writeFileSync(file, image.toPNG());
    console.log(
      `[smoke] ${state} ${bounds.width}x${bounds.height} alwaysOnTop=${win.isAlwaysOnTop()} visible=${win.isVisible()} -> ${file}`,
    );
  }

  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (islandWin && !islandWin.isDestroyed()) islandWin.showInactive();
  });

  app.whenReady().then(async () => {
    registerIpc();
    hardenSession();
    watchDisplays();
    islandWin = createIslandWindow();
    if (!IS_SMOKE) {
      createTray();
      startDesktopPush();
    }

    if (IS_SMOKE) {
      await runSmoke(islandWin);
    } else {
      // 首次启动且未登录时，直接把主窗打开方便登录
      if (process.env.DAYMIND_OPEN_APP === '1') openAppWindow();
    }

    app.on('activate', () => {
      if (!islandWin || islandWin.isDestroyed()) islandWin = createIslandWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
