const { contextBridge, ipcRenderer } = require('electron');

/**
 * 唯一暴露面：窗口尺寸、鼠标穿透、拖动（开始、即时对齐、结束）、光标位置核对、打开主窗口，外加一个状态事件。
 * 不在 renderer 开 Node，也不透传 ipcRenderer。
 */
contextBridge.exposeInMainWorld('island', {
  resize: (state) => ipcRenderer.invoke('island:resize', { state }),
  passthrough: (enabled) => ipcRenderer.send('island:passthrough', Boolean(enabled)),
  /** 开始拖动：按住点在窗口内的位置。之后窗口由主进程跟随系统光标，页面不再上报位移 */
  dragStart: (x, y) => ipcRenderer.send('island:drag-start', { x, y }),
  /** 拖动中每收到一次指针移动就调用一次：请主进程立刻把窗口对齐到系统光标 */
  dragPulse: () => ipcRenderer.send('island:drag-pulse'),
  dragEnd: () => ipcRenderer.send('island:drag-end'),
  /** 系统光标此刻是否落在窗口内的这块区域上（待机时页面里的进入、离开事件不可信，以它为准） */
  cursorOver: (rect) => ipcRenderer.invoke('island:cursor-over', rect),
  openApp: () => ipcRenderer.send('island:open-app'),
  onStateChange: (cb) => {
    const handler = (_event, state) => cb(state);
    ipcRenderer.on('island:state-changed', handler);
    return () => ipcRenderer.removeListener('island:state-changed', handler);
  },
});
