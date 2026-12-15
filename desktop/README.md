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

启动后屏幕顶部中央会出现 420×48 的黑色胶囊，显示时间、此刻的事项与当前天气。**首次使用需要在壳内登录**：

- 胶囊会显示「未登录 DayMind」，点「登录」打开 DayMind 主窗；
- 登录成功后无需操作，岛会在几秒内（最长 5 秒）自动接上（同一 session 分区，无需重复登录）。

## 交互

| 操作 | 效果 |
| --- | --- |
| 鼠标移入 | 120ms 后舒展为 620×84：日期与问候、出行建议、今日完成进度 |
| 单击 | 展开 880×184：可以直接操作的事项卡（完成、专注 25 分钟等）、之后的任务、习惯打卡、更多 |
| 「更多」 | 进入 940×440 面板：今日任务勾选与快速添加、习惯打卡与专注时长、带秒的时钟、实况天气与明日预告 |
| 拖动胶囊 | 移动真实窗口，窗口不会被拖出屏幕；松手后重算锚点，之后展开仍以新位置居中，贴近屏幕边缘时展开与面板会自动挪到屏幕内 |
| `Esc` | 逐级回退：面板 → 展开 → 悬停 → 收起 |
| 面板顶栏的铃铛 / 锁形按钮 | 在面板内打开通知列表 / 锁定岛（锁定后 Esc 与点击外部都不收起）；底部的「打开今日计划」「问 AI」会打开或切回 DayMind 主窗 |

面板是主动点开的，**鼠标移开不会自动收起**（避免输入任务时闪回），只由 `Esc`、点击外部或「收起」结束。

## 与规格的对应

| `DYNAMIC_ISLAND_PROMPT.md` | 本实现 |
| --- | --- |
| `alwaysOnTop` + `'screen-saver'` | `main.js` 创建后调用 `setAlwaysOnTop(true, 'screen-saver')` |
| 默认穿透 + forward | `setIgnoreMouseEvents(true, { forward: true })`，切到 hover 时关闭 |
| 四态尺寸表 | `main.js` 的 `STATE_TABLE` 与 `islandUtils.ISLAND_STATES` 一致 |
| 单次 `setBounds` + 缓存锚点 | `applyState()` 每次只调一次；锚点仅在创建/拖拽结束/显示器变化时重算。岛要变大时窗口先一步到位，缩小时等岛体收缩完成后再贴合 |
| 窗口比内容大一些 | 左右各 `PAD_X = 20`、下方 `PAD_BOTTOM = 20`、顶部 `TOP_GAP = 12`，用来画投影，也是弹簧形变的回弹余量 |
| 3 通道 + 1 事件 IPC | `island:resize` / `island:passthrough` / `island:drag-start`（开始拖动）+ `island:state-changed`（另加 `island:drag-pulse`、`island:drag-end`、`island:cursor-over`、`island:open-app`） |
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

# 2) 用 token 启动冒烟：由小到大切四态再逐级收回，逐步核对窗口尺寸；不带 DAYMIND_SMOKE_TOKEN 时验证「未登录」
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


## 打包 Windows 安装包（SQLite 专用链路）

安装包是自包含的：内嵌 Next 服务的数据落在用户目录的 SQLite 文件中，不依赖本机 PostgreSQL / Redis。
主项目仍以 PostgreSQL 为默认开发数据源，打包流程在 `daymind-agent` 目录执行时会自动临时切换：

```bash
cd ..                    # 回到 daymind-agent
npm run prepare:desktop  # 只生成 SQLite 载荷与模板库（不调用 electron-builder），用于验证
npm run dist:desktop     # 完整构建 SQLite standalone + 模板库 + electron-builder 安装包
```

流程说明：

1. `prisma/sqlite/schema.prisma` 与 `prisma/sqlite/migrations/` 是打包专用 SQLite schema 与迁移历史
   （已包含推送订阅、分段提醒投递、桌面通知队列等新表）；
2. `scripts/package-desktop-sqlite.mjs` 临时生成 SQLite Prisma Client → `next build` → `prepare-desktop.mjs`
   用 SQLite 迁移生成 `build/desktop-payload/template/daymind.db` → 可选 electron-builder；
3. 结束后无论成功失败都会重新生成 PostgreSQL Client 并重跑正常构建，避免影响主项目 `npm run start:local`；
4. 打包产物的内嵌服务由 `desktop/server.js` 以用户目录 SQLite 文件启动，首次运行从模板库复制空库。

## 已知限制

- 未做开机自启（需要时再加 `app.setLoginItemSettings`）；托盘已提供「打开 DayMind / 显示隐藏岛 / 退出」；
- 多显示器以「窗口当前所在屏」为准；拖到副屏后展开会以副屏锚点重算；
- 主窗关闭会刷新岛，正在编辑的输入会被清空。
