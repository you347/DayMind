const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen, session, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { startEmbeddedServer } = require('./server');

/**
 * DayMind 灵动岛桌面壳。
 *
 * 契约来自 DYNAMIC_ISLAND_PROMPT.md：
 * - 透明、无边框、置顶（层级 'screen-saver'）、默认鼠标穿透 + forward；
 * - 四态尺寸表是唯一数据源，窗口尺寸 = 内容尺寸 + 两侧 padding（保证动画不被裁切）；
 * - 位置以 workArea 顶部中心为锚点，切换状态只调一次 setBounds；
 * - 拖拽结束后重算锚点；显示器/缩放变化时重算并广播。
 */

/** 开发时连本机 dev server；安装包内由内嵌服务动态分配端口后覆盖 */
let BASE_URL = (process.env.DAYMIND_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
let embeddedServer = null;
const PARTITION = 'persist:daymind';
/** 窗口比内容大出来的边距（每边） */
const PAD = 12;
const IS_SMOKE = process.argv.includes('--smoke');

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
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
      partition: PARTITION,
    },
  });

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
  appWin.loadURL(BASE_URL);
  appWin.on('closed', () => {
    appWin = null;
    // 登录/改完数据回到岛时刷新一次
    if (islandWin && !islandWin.isDestroyed()) islandWin.webContents.reload();
  });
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

function registerIpc() {
  ipcMain.handle('island:resize', (event, payload) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const state = payload && typeof payload.state === 'string' ? payload.state : 'idle';
    const bounds = applyState(win, state);
    return bounds;
  });

  ipcMain.on('island:passthrough', (event, enabled) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(Boolean(enabled), { forward: true });
    }
  });

  ipcMain.on('island:drag', (event, payload) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const dx = Number(payload?.dx) || 0;
    const dy = Number(payload?.dy) || 0;
    const [x, y] = win.getPosition();
    win.setPosition(Math.round(x + dx), Math.round(y + dy), false);
  });

  ipcMain.on('island:drag-end', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const bounds = win.getBounds();
    anchorCenterX = bounds.x + bounds.width / 2;
    anchorTopY = bounds.y;
    const display = screen.getDisplayMatching(bounds);
    targetDisplayId = display.id;
  });

  ipcMain.on('island:open-app', () => openAppWindow());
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
    const outDir = app.isPackaged ? app.getPath('userData') : __dirname;
    const file = path.join(outDir, `.smoke-${state}.png`);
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
    watchDisplays();
    islandWin = createIslandWindow();
    if (!IS_SMOKE) createTray();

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
