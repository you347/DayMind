const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, session, dialog, Notification } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { startEmbeddedServer } = require('./server');
const { clampToArea, isPointOverRect } = require('./island-geometry');

/**
 * DayMind 灵动岛桌面壳。
 *
 * 契约来自 DYNAMIC_ISLAND_PROMPT.md：
 * - 透明、无边框、置顶（层级 'screen-saver'）、默认鼠标穿透 + forward；
 * - 四态尺寸表是唯一数据源，窗口尺寸 = 岛体尺寸 + 四周留白（留给投影，保证形变时不被裁切）；
 * - 位置以 workArea 顶部中心为锚点；
 * - 拖动由主进程跟随系统光标完成，拖拽结束后重算锚点；显示器/缩放变化时重算并广播；
 *
 * 窗口怎样跟随岛体的形变：窗口范围内的点击不会落到下面的应用上，所以窗口不能一直保持最大。
 * 渲染层因此在岛要变大时先调用 resize 把窗口放大，岛体在窗口里用弹簧舒展；
 * 岛要缩小时等岛体收缩到位再调用 resize 让窗口贴合。本进程只负责按状态设置窗口，
 * 不需要知道当前处在形变的哪一步。
 */

/** 开发时连本机 dev server；安装包内由内嵌服务动态分配端口后覆盖 */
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

let BASE_URL = resolveBaseUrl(process.env.DAYMIND_URL);
let embeddedServer = null;
const PARTITION = 'persist:daymind';
/** 窗口在岛体左右与下方多出来的留白：留给投影，也是岛体弹簧形变时轻微回弹的余量 */
const PAD_X = 20;
const PAD_BOTTOM = 20;
/** 岛体顶部与屏幕工作区上边缘之间的距离；上方的投影很短，不需要再留更多 */
const TOP_GAP = 12;
const IS_SMOKE = process.argv.includes('--smoke');
/** 主窗口偏好的大小；打开时按屏幕工作区收缩，保证整个窗口落在屏幕内 */
const APP_WINDOW_PREFERRED = { width: 1600, height: 1000 };
const APP_WINDOW_MINIMUM = { width: 960, height: 640 };
/** 窗口与屏幕工作区边缘之间至少留出的空隙 */
const APP_WINDOW_MARGIN = 48;
/** 记住上次主窗口大小与位置的文件（位于用户数据目录） */
const WINDOW_STATE_FILE = 'window-state.json';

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

// 必须与 app/components/islandUtils.ts 的 ISLAND_STATES 保持一致：
// 这里的尺寸是岛体本身，真实窗口在此基础上再加上左右与下方的留白
const STATE_TABLE = {
  idle: { width: 420, height: 48, passthrough: true },
  hover: { width: 620, height: 84, passthrough: false },
  expanded: { width: 880, height: 184, passthrough: false },
  panel: { width: 940, height: 440, passthrough: false },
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
  const width = meta.width + PAD_X * 2;
  const height = TOP_GAP + meta.height + PAD_BOTTOM;
  // 岛可以被拖到屏幕边缘或靠下的位置，放大成展开、面板时仍要整块留在工作区内
  const display =
    (targetDisplayId && screen.getAllDisplays().find((item) => item.id === targetDisplayId)) ||
    screen.getPrimaryDisplay();
  return clampToArea(Math.round(anchorCenterX - width / 2), anchorTopY, width, height, display.workArea);
}

function applyState(win, state) {
  if (!win || win.isDestroyed()) return null;
  const next = STATE_TABLE[state] ? state : 'idle';
  const bounds = boundsFor(next);
  win.setBounds(bounds, false);
  // 拖动途中岛的大小变了（一般不会发生）：之后跟着光标走时保持新的尺寸
  if (dragGrab) dragSize = { width: bounds.width, height: bounds.height };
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
  // 岛窗口只停留在 /island：页面一旦跳走（例如会话失效时跳去登录页），
  // 登录页就会被塞进这个高度只有几十像素的小窗口里且再也回不来。未登录的提示与恢复由岛页面自己负责。
  win.webContents.on('will-navigate', (event, url) => {
    let allowed = false;
    try {
      allowed = isSameOrigin(url) && new URL(url).pathname === '/island';
    } catch {
      // 解析不了的地址按不允许处理
    }
    if (!allowed) {
      event.preventDefault();
      console.warn(`[security] 灵动岛已拦截页内跳转：${url}`);
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setMenu(null);

  win.once('ready-to-show', () => win.showInactive());
  // 页面重载或渲染进程退出后不会再有「拖动结束」，这里兜底，免得窗口一直跟着光标走
  win.webContents.on('render-process-gone', () => stopDrag());
  win.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) stopDrag();
  });
  win.on('closed', () => {
    stopDrag();
    islandWin = null;
  });

  win.loadURL(`${BASE_URL}/island`);
  return win;
}

/** 读取上次关闭时记下的主窗口状态；文件缺失或内容无效时返回 null */
function readWindowState() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), WINDOW_STATE_FILE), 'utf8'));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const { x, y, width, height } = raw;
  if (![x, y, width, height].every((value) => Number.isFinite(value))) return null;
  return { x, y, width, height, maximized: raw.maximized === true };
}

/** 窗口左上区域是否仍落在某个显示器的工作区内（换过显示器后，旧位置可能悬在屏幕外） */
function isReachable(bounds) {
  const anchorX = bounds.x + Math.min(160, bounds.width / 2);
  const anchorY = bounds.y + Math.min(120, bounds.height / 2);
  return screen
    .getAllDisplays()
    .some(
      ({ workArea }) =>
        anchorX >= workArea.x &&
        anchorX < workArea.x + workArea.width &&
        anchorY >= workArea.y &&
        anchorY < workArea.y + workArea.height,
    );
}

/** 没有可恢复的状态时：取偏好大小，收缩到主屏幕放得下的范围，并居于工作区中央 */
function preferredWindowBounds() {
  const { workArea } = screen.getPrimaryDisplay();
  const fit = (preferred, minimum, room) => Math.min(preferred, Math.max(minimum, room - APP_WINDOW_MARGIN));
  const width = fit(APP_WINDOW_PREFERRED.width, APP_WINDOW_MINIMUM.width, workArea.width);
  const height = fit(APP_WINDOW_PREFERRED.height, APP_WINDOW_MINIMUM.height, workArea.height);
  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    width,
    height,
  };
}

/** 壳内打开完整 DayMind（共用同一个 session，登录后岛自动恢复） */
function openAppWindow() {
  if (appWin && !appWin.isDestroyed()) {
    if (appWin.isMinimized()) appWin.restore();
    appWin.focus();
    return;
  }
  // 优先回到上次的位置与大小；首次启动或旧位置已不在任何屏幕上时，按屏幕工作区重新计算
  const saved = readWindowState();
  const bounds = saved && isReachable(saved) ? saved : preferredWindowBounds();
  const { workArea } = screen.getDisplayMatching(bounds);
  appWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    // 最小尺寸不能超过屏幕工作区，否则在小屏笔记本上窗口底部会掉到屏幕外
    minWidth: Math.min(APP_WINDOW_MINIMUM.width, workArea.width),
    minHeight: Math.min(APP_WINDOW_MINIMUM.height, workArea.height),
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
  if (saved && saved.maximized) appWin.maximize();

  // 记住窗口大小与位置：拖动、缩放过程中合并写入，关闭时再落一次盘
  let saveTimer = null;
  const persistWindowState = () => {
    saveTimer = null;
    try {
      const userDataDir = app.getPath('userData');
      const state = { ...appWin.getNormalBounds(), maximized: appWin.isMaximized() };
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(path.join(userDataDir, WINDOW_STATE_FILE), JSON.stringify(state));
    } catch {
      // 记不住窗口位置只影响下次打开时的大小，不影响使用
    }
  };
  const schedulePersist = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persistWindowState, 400);
  };
  appWin.on('resize', schedulePersist);
  appWin.on('move', schedulePersist);
  appWin.on('close', () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    persistWindowState();
  });
  appWin.loadURL(BASE_URL);
  appWin.on('closed', () => {
    appWin = null;
    // 登录/改完数据回到岛时刷新一次
    if (islandWin && !islandWin.isDestroyed()) islandWin.webContents.reload();
  });
}


// 后台通知：服务端调度器写入 DesktopNotification 队列，主进程每 10 秒轮询并弹原生通知
const DESKTOP_PUSH_POLL_MS = 10_000;
const DESKTOP_REGISTER_TTL_MS = 5 * 60 * 1000;
let desktopPushTimer = null;
let desktopPushRunning = false;
let desktopRegisteredCookie = null;
let desktopRegisteredAt = 0;
let desktopDeviceId = null;

function desktopIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'app', 'public', 'icon-512.png')
    : path.join(__dirname, '..', 'public', 'icon-512.png');
}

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
    // first launch
  }
  const generated = crypto.randomBytes(16).toString('hex');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, generated, 'utf8');
  } catch (error) {
    console.warn('[push] save device id failed:', error.message);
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
      icon: desktopIconPath(),
    });
    notification.on('click', () => openAppWindow());
    notification.show();
  } catch (error) {
    console.warn('[push] show notification failed:', error.message);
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
    console.warn('[push] poll desktop notifications failed:', error.message);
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
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'app', 'public', 'icon-512.png')
      : path.join(__dirname, '..', 'public', 'icon-512.png');
    const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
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

/** 拖动过程中窗口跟随系统光标的频率 */
const DRAG_FOLLOW_INTERVAL_MS = 8;
/** 按住点在窗口内的位置；非 null 表示正在拖动 */
let dragGrab = null;
/** 拖动期间窗口保持的尺寸（逻辑像素）：按下那一刻的尺寸 */
let dragSize = null;
let dragTimer = null;

/** 所有显示器工作区的外接矩形：岛可以在显示器之间移动，但不会被拖出整个桌面 */
function desktopArea() {
  const areas = screen.getAllDisplays().map((item) => item.workArea);
  const left = Math.min(...areas.map((item) => item.x));
  const top = Math.min(...areas.map((item) => item.y));
  return {
    x: left,
    y: top,
    width: Math.max(...areas.map((item) => item.x + item.width)) - left,
    height: Math.max(...areas.map((item) => item.y + item.height)) - top,
  };
}

/**
 * 拖动由本进程完成：按住之后窗口跟随系统光标，页面只负责告诉我们按住点，以及什么时候松开。
 * 不采用「页面逐次上报鼠标位移」的做法：页面里的指针坐标是相对窗口的，窗口一动，
 * 下一次事件的坐标就跟着变，按它累加位移会让窗口来回拉扯、剧烈抖动。
 * 系统光标与窗口位置都在屏幕坐标系里，不存在这个问题。
 * 页面每收到一次指针移动也会请本进程立刻对齐（island:drag-pulse），窗口跟得更紧；定时对齐留作兜底。
 */
function followCursor() {
  const win = islandWin;
  if (!dragGrab || !win || win.isDestroyed()) {
    stopDrag();
    return;
  }
  const cursor = screen.getCursorScreenPoint();
  const next = clampToArea(Math.round(cursor.x - dragGrab.x), Math.round(cursor.y - dragGrab.y), dragSize.width, dragSize.height, desktopArea());
  const [x, y] = win.getPosition();
  if (next.x === x && next.y === y) return;
  // 每次都把尺寸一起写上。只用 setPosition 改位置的话，屏幕缩放比例不是整数时
  //（例如 150%），落在半个物理像素上的位置会让窗口每移动一次就被撑大一个像素。
  win.setBounds(next, false);
}

function stopDrag() {
  if (dragTimer !== null) {
    clearInterval(dragTimer);
    dragTimer = null;
  }
  dragGrab = null;
  dragSize = null;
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

  ipcMain.on('island:drag-start', (event, payload) => {
    if (!isTrustedIslandSender(event, 'island:drag-start')) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const grabX = Number(payload?.x);
    const grabY = Number(payload?.y);
    if (!Number.isFinite(grabX) || !Number.isFinite(grabY)) return;
    const [width, height] = win.getContentSize();
    dragGrab = { x: grabX, y: grabY };
    dragSize = { width, height };
    if (dragTimer === null) {
      followCursor();
      if (dragGrab) dragTimer = setInterval(followCursor, DRAG_FOLLOW_INTERVAL_MS);
    }
  });

  ipcMain.on('island:drag-pulse', (event) => {
    if (!isTrustedIslandSender(event, 'island:drag-pulse')) return;
    // 主进程里的定时器分辨率有限（十几毫秒才触发一次），所以页面每收到一次指针移动
    // 就请这里立刻对齐一次，窗口才跟得紧。没有正在进行的拖动时什么都不做。
    if (dragGrab) followCursor();
  });

  ipcMain.handle('island:cursor-over', (event, payload) => {
    if (!isTrustedIslandSender(event, 'island:cursor-over')) return false;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return false;
    const rect = [payload?.x, payload?.y, payload?.width, payload?.height].map(Number);
    if (rect.some((value) => !Number.isFinite(value))) return false;
    // 页面坐标与窗口位置都以逻辑像素计；无边框窗口的客户区原点就是窗口的左上角
    const [windowX, windowY] = win.getPosition();
    return isPointOverRect(screen.getCursorScreenPoint(), {
      x: windowX + rect[0],
      y: windowY + rect[1],
      width: rect[2],
      height: rect[3],
    });
  });

  ipcMain.on('island:drag-end', (event) => {
    if (!isTrustedIslandSender(event, 'island:drag-end')) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    stopDrag();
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

/**
 * 冒烟模式：注入登录凭证。没有提供凭证时清掉旧的会话，
 * 这样不带凭证的一次运行可以用来验证「未登录」时岛的表现。
 */
async function setSmokeCookie() {
  const ses = session.fromPartition(PARTITION);
  const token = process.env.DAYMIND_SMOKE_TOKEN;
  if (!token) {
    await ses.cookies.remove(BASE_URL, 'daymind_session');
    return null;
  }
  await ses.cookies.set({
    url: BASE_URL,
    name: 'daymind_session',
    value: token,
    httpOnly: true,
    sameSite: 'lax',
  });
  return token;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 岛体一次弹簧形变连同余量的持续时间；等到这之后窗口应当已经贴合到目标状态 */
const MORPH_SETTLE_MS = 1100;

async function captureState(win, state) {
  const bounds = win.getBounds();
  const image = await win.webContents.capturePage();
  const outDir = app.isPackaged ? app.getPath('userData') : __dirname;
  const file = path.join(outDir, `.smoke-${state}.png`);
  fs.writeFileSync(file, image.toPNG());
  console.log(
    `[smoke] ${state} ${bounds.width}x${bounds.height} alwaysOnTop=${win.isAlwaysOnTop()} visible=${win.isVisible()} -> ${file}`,
  );
  return bounds;
}

/** 窗口尺寸是否等于尺寸表里该状态的大小（含留白）；不等时说明窗口没有跟上岛体 */
function assertBounds(state, bounds) {
  const meta = STATE_TABLE[state];
  const expected = {
    width: meta.width + PAD_X * 2,
    height: TOP_GAP + meta.height + PAD_BOTTOM,
  };
  if (bounds.width !== expected.width || bounds.height !== expected.height) {
    throw new Error(
      `[smoke] ${state} 窗口应为 ${expected.width}x${expected.height}，实际 ${bounds.width}x${bounds.height}`,
    );
  }
}

async function runSmoke(win) {
  const token = await setSmokeCookie();
  win.webContents.reload();
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await delay(1800);

  const go = async (state, wait) => {
    await win.webContents.executeJavaScript(
      `window.__daymindIslandGo && window.__daymindIslandGo('${state}')`,
    );
    await delay(wait);
  };

  // 由小到大：窗口先于岛体变大，所以一发出状态变化窗口就应当已经是目标大小
  // 由大到小：窗口要等岛体收缩到位才贴合，所以要等一次形变的时间再核对
  try {
    if (!token) {
      // 未登录：岛只能停在待机，整座岛只显示「未登录」提示与登录入口
      await go('panel', 600);
      assertBounds('idle', await captureState(win, 'idle-logged-out'));
      const text = await win.webContents.executeJavaScript(
        "document.querySelector('[data-testid=dynamic-island]')?.textContent || ''",
      );
      if (!text.includes('未登录')) {
        throw new Error('[smoke] 未登录时岛上应显示「未登录」提示');
      }
      return;
    }
    for (const state of ['idle', 'hover', 'expanded', 'panel']) {
      await go(state, state === 'idle' ? 1200 : 250);
      assertBounds(state, await captureState(win, state));
    }
    for (const state of ['expanded', 'hover', 'idle']) {
      await go(state, MORPH_SETTLE_MS);
      assertBounds(state, await captureState(win, `${state}-closed`));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (islandWin && !islandWin.isDestroyed()) islandWin.showInactive();
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.daymind.desktop');

    // 安装包：启动内置 Next 服务，数据与密钥落在用户目录
    if (app.isPackaged && !process.env.DAYMIND_URL) {
      try {
        embeddedServer = await startEmbeddedServer({
          serverDir: path.join(process.resourcesPath, 'app'),
          templateDb: path.join(process.resourcesPath, 'template', 'daymind.db'),
          userDataDir: app.getPath('userData'),
          onLog: (line) => console.log('[server]', line),
        });
        BASE_URL = embeddedServer.baseUrl;
      } catch (error) {
        dialog.showErrorBox('DayMind 无法启动', String(error && error.message ? error.message : error));
        app.quit();
        return;
      }
    }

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

  // 退出时结束内嵌服务，避免残留 node 进程占用端口与数据库
  app.on('will-quit', () => {
    if (embeddedServer) embeddedServer.stop();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
