# 灵动岛（Dynamic Island）实现说明

> 组件：`app/components/DynamicIsland.tsx` · 纯逻辑：`app/components/islandUtils.ts`
> 规格来源：`eIsland-main/DYNAMIC_ISLAND_PROMPT.md`（采用文末「纯 Web 变体」）
> 挂载点：`AppShell`，桌面端 `md` 以上显示，移动端隐藏

## 1. 为什么是 Web 变体

DayMind 是 Next.js Web 应用，没有 Electron 窗口层，因此不涉及 `BrowserWindow`、
`setBounds`、IPC 与多显示器锚点。规格中与之相关的章节（§1.1/1.4/1.6/3/4）整体不适用，
其余视觉与交互契约保留：

| 桌面版契约 | 本实现 |
| --- | --- |
| 窗口尺寸由主进程切换 | 岛体自身 `width/height` + CSS transition |
| `setIgnoreMouseEvents` 点击穿透 | 外层容器 `pointer-events-none`，岛体 `pointer-events-auto` |
| `island:resize` IPC | 直接改内联尺寸，无 IPC |
| 窗口比内容大 8–12px | 不需要（无真实窗口裁剪） |

## 2. 四态与尺寸（唯一数据源：`ISLAND_STATES`）

| 状态 | 尺寸 | 进入延时 | 离开延时 |
| --- | --- | --- | --- |
| `idle` | 260×42 | — | — |
| `hover` | 500×60 | 120ms | 220ms |
| `expanded` | 860×150 | 0 | 320ms |
| `panel` | 860×400 | 0 | 320ms |

- 形变：`transition-[width,height,border-radius] 420ms cubic-bezier(0.22,1,0.36,1)`
- 内容切换：`animate-in fade-in slide-in-from-top-1 150ms`
- `prefers-reduced-motion` 下关闭过渡

## 3. 承载的 DayMind 能力

| 区域 | 能力 |
| --- | --- |
| idle | 下一项任务 + 倒计时；专注中显示剩余时间；到点任务高亮 |
| hover | 今日完成率进度条 |
| expanded | 下一项任务、待办前三、习惯快捷打卡、25 分钟专注、「更多」 |
| panel | 今日任务勾选、习惯打卡 + 近 7 天点阵、近 7 天完成度微图、快速添加任务、专注状态、问 AI / 打开今日计划 |

## 4. 岛自身的能力（规格 §9 的扩展）

1. **水平拖拽**：`pointerdown/move/up` 计算偏移，松手持久化到 `localStorage`，窗口尺寸变化时自动夹回可视范围；拖拽超过 3px 不触发展开。
2. **锁定**：面板右上角切换，锁定后鼠标离开/点击外部/`Esc` 都不收起；状态持久化。
3. **Esc 逐级回退**：`panel → expanded → hover → idle`（`escapeTarget`）。
4. **点击外部收起**：`document.pointerdown` 判断是否在岛内。
5. **层级记忆**：收起后再次点击，直接回到上次的 `expanded` 或 `panel`。
6. **到点高亮**：`reminderAt` 落在「到点前 1 分钟 ~ 到点后 2 分钟」时，idle 文案变成「⏰ 任务 到点了」并显示脉冲点。
6. **专注联动**：专注进行中 idle 每秒刷新剩余时间，面板可一键结束。

## 5. 与规格的三处有意偏差

| 规格 | 本实现 | 原因 |
| --- | --- | --- |
| 背景 `rgba(0,0,0,0.82)` | 实色 `#0A0C10` | 规格面向桌面壁纸；浮在信息密集的 Web 应用上，透明会让底层按钮/文字透上来 |
| 点击依赖 `onClick` | 未拖动的 `pointerup` 视为点击 | `setPointerCapture` 后 click 命中目标不稳定；同时要取消待触发的 hover 定时器，否则展开后会被降回 hover |
| 只允许 4 个状态 | 仍是 4 个状态，「到点」用内容高亮而非新增状态 | 避免状态表与窗口尺寸逻辑分叉 |
| `expanded`/`panel` 鼠标离开 320ms 收起 | 只有 `hover` 随离开回落，`expanded`/`panel` 由 `Esc`、点击外部或「收起」结束 | 规格面向演示；实际输入任务时鼠标移开就会闪回收起态，体验很差 |
| 收起后重新点击从 `hover` 开始 | 记住上次打开层级，直接回到 `expanded`/`panel` | 避免「一收起就回到最初状态」的割裂感 |
| `expanded`/`panel` 鼠标离开 320ms 收起 | 只有 `hover` 随离开回落，`expanded`/`panel` 由 `Esc`、点击外部或「收起」结束 | 规格面向演示；实际输入任务时鼠标移开就会闪回收起态，体验很差 |
| 收起后重新点击从 `hover` 开始 | 记住上次打开层级，直接回到 `expanded`/`panel` | 避免「一收起就回到最初状态」的割裂感 |

## 6. 可访问性

- 容器 `role="region"` + `aria-label="DayMind 灵动岛"`，`tabIndex=0`
- 键盘：`Enter`/`Space` 展开，`Esc` 逐级收起
- 任务/习惯按钮使用 `aria-pressed` 表达完成/打卡状态
- 错误信息 `role="alert"`
- 悬停展开有 120ms 延时，避免鼠标路过误触发

## 7. 桌面壳（Electron）

`desktop/` 提供真正的系统级悬浮窗，加载 `app/island` 路由（同一套 `islandUtils`）：

| 契约 | 落点 |
| --- | --- |
| 透明置顶 | `BrowserWindow({ transparent, alwaysOnTop })` + `setAlwaysOnTop(true,'screen-saver')` |
| 默认穿透 | `setIgnoreMouseEvents(true,{forward:true})`；hover 时关闭 |
| 尺寸表 | `desktop/main.js` 的 `STATE_TABLE`，窗口 = 内容 + 24px（每边 12px 余量） |
| 锚点 | `anchorCenterX/anchorTopY` 只在创建、拖拽结束、显示器变化时重算 |
| IPC | `island:resize/passthrough/drag/drag-end/open-app` + `island:state-changed` |
| 登录 | 壳内主窗与岛共用 `persist:daymind` 分区；未登录时岛自动关闭穿透以便点「登录」 |

自检：`DAYMIND_SMOKE_TOKEN=$(node scripts/dev-session.mjs) npm --prefix desktop run smoke`
会依次切四态并输出 `.smoke-*.png` 与 `alwaysOnTop/visible` 断言。

## 8. 已知边界

- 移动端不渲染（屏幕宽度不足，860×400 面板会占满视口）；
- 习惯数据缓存 60 秒，展开面板时按需刷新；
- 与 `ReminderWatcher` 并行：系统通知仍由后者负责，灵动岛只做视觉高亮，不重复播报。
