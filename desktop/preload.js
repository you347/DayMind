const { contextBridge, ipcRenderer } = require('electron');

/**
 * 唯一暴露面：四个通道 + 一个事件，与 DYNAMIC_ISLAND_PROMPT.md §1.6 对齐。
 * 不在 renderer 开 Node，也不透传 ipcRenderer。
 */
contextBridge.exposeInMainWorld('island', {
  resize: (state) => ipcRenderer.invoke('island:resize', { state }),
  passthrough: (enabled) => ipcRenderer.send('island:passthrough', Boolean(enabled)),
  drag: (dx, dy) => ipcRenderer.send('island:drag', { dx, dy }),
  dragEnd: () => ipcRenderer.send('island:drag-end'),
  openApp: () => ipcRenderer.send('island:open-app'),
  onStateChange: (cb) => {
    const handler = (_event, state) => cb(state);
    ipcRenderer.on('island:state-changed', handler);
    return () => ipcRenderer.removeListener('island:state-changed', handler);
  },
});
