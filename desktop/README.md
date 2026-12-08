# DayMind 灵动岛 · 桌面壳（Electron）

把 DayMind 的灵动岛做成**真正的桌面悬浮窗**：透明、无边框、置顶、默认鼠标穿透，
浮在所有应用之上，不再受浏览器窗口限制。

## 前置条件

1. DayMind 服务已在本机运行（默认 `http://127.0.0.1:3000`）：
   ```bash
   cd ..            # 回到 daymind-agent
   npm run build
   npm run start:local
   ```
2. Node.js 20+。

## 启动

```bash
cd desktop
npm install       # 首次；国内网络建议加镜像，见下方「安装慢」
npm start
```

> 托盘图标提供「打开 DayMind / 显示隐藏岛 / 退出」；窗口没有任务栏图标，退出请走托盘。
>
> 如果终端里设置了 `ELECTRON_RUN_AS_NODE=1`（某些 IDE / 自动化环境会设），Electron 会被当成
> 普通 Node 运行并报 `app is undefined`。启动前清掉这个环境变量即可：
> `env -u ELECTRON_RUN_AS_NODE npm start`。

启动后屏幕顶部中央会出现 260×42 的黑色胶囊。**首次使用需要在壳内登录**：

- 胶囊会显示「未登录 DayMind」，点「登录」打开 DayMind 主窗；
- 登录成功后回到胶囊，3 秒内会自动接上（同一 session 分区，无需重复登录）。

## 交互

| 操作 | 效果 |
| --- | --- |
| 鼠标移入 | 120ms 后放大为 500×60（显示今日完成率） |
| 单击 | 展开 860×150（下一项任务 + 更多） |
| 「更多」 | 进入 860×400 面板：任务勾选、习惯打卡、近 7 天完成度、快速添加 |
| 拖动胶囊 | 移动真实窗口；松手后重算锚点，之后展开仍以新位置居中 |
| `Esc` | 逐级回退：面板 → 展开 → 悬停 → 收起 |
| 面板右上角 ↗ | 打开/切回 DayMind 主窗 |

面板是主动点开的，**鼠标移开不会自动收起**（避免输入任务时闪回），只由 `Esc`、点击外部或「收起」结束。

## 与规格的对应

| `DYNAMIC_ISLAND_PROMPT.md` | 本实现 |
| --- | --- |
| `alwaysOnTop` + `'screen-saver'` | `main.js` 创建后调用 `setAlwaysOnTop(true, 'screen-saver')` |
| 默认穿透 + forward | `setIgnoreMouseEvents(true, { forward: true })`，切到 hover 时关闭 |
| 四态尺寸表 | `main.js` 的 `STATE_TABLE` 与 `islandUtils.ISLAND_STATES` 一致 |
| 单次 `setBounds` + 缓存锚点 | `applyState()` 只调一次；锚点仅在创建/拖拽结束/显示器变化时重算 |
| 窗口比内容大 8–12px | 每边 `PAD = 12`，窗口尺寸 = 内容 + 24 |
| 3 通道 + 1 事件 IPC | `island:resize` / `island:passthrough` / `island:drag` + `island:state-changed`（另加 `island:open-app`、`island:drag-end`） |
| 多显示器 | 监听 `display-metrics-changed/added/removed`，重算锚点并广播 |

## 安装慢 / 失败

Electron 二进制默认从 GitHub 下载。国内网络用镜像：

```bash
# Windows PowerShell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install --registry=https://registry.npmmirror.com
```

## 自检（无头截图）

```bash
# 1) 造一个测试账号并拿到会话 token（在 daymind-agent 下）
node scripts/dev-session.mjs        # 若没有该脚本，可在 DayMind 里正常登录后从 DevTools 复制 cookie

# 2) 用 token 启动冒烟：会依次截 idle/hover/expanded/panel 四张图
DAYMIND_SMOKE_TOKEN=<token> npm run smoke
```

截图输出在 `desktop/.smoke-*.png`。

## 安全边界

- `DAYMIND_URL` 只接受 `http(s)` + 本机回环主机（`127.0.0.1` / `localhost` / `::1`），其他值会回退默认并打日志；
- 岛窗口 `sandbox: true` + `contextIsolation`，preload 只暴露 `island.*` 五个通道，不向渲染进程开放 Node；
- 离开 DayMind 同源的导航、服务端重定向与新窗口一律拦截，webview 也被禁止；
- 权限请求只放行 `notifications` 与 `clipboard-sanitized-write`，摄像头、麦克风、定位等一律拒绝；
- 上述限制同样作用于壳内打开的 DayMind 主窗口。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `DAYMIND_URL` | `http://127.0.0.1:3000` | DayMind 服务地址（换端口时改这里；仅接受本机回环地址） |
| `DAYMIND_OPEN_APP` | 空 | 设为 `1` 时启动即打开主窗（首次登录方便） |
| `DAYMIND_SMOKE_TOKEN` | 空 | 冒烟模式注入的会话 token |

## 已知限制

- 未做开机自启（需要时再加 `app.setLoginItemSettings`）；托盘已提供「打开 DayMind / 显示隐藏岛 / 退出」；
- 多显示器以「窗口当前所在屏」为准；拖到副屏后展开会以副屏锚点重算；
- 主窗关闭会刷新岛，正在编辑的输入会被清空。
