const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("widgetApi", {
  get: () => ipcRenderer.invoke("widget:get"),
  character: () => ipcRenderer.invoke("widget:character"),
  save: (v) => ipcRenderer.invoke("widget:settings", v),
  command: (v) => ipcRenderer.send("widget:command", v),
  playAction: (actionId) => ipcRenderer.send("widget:play-action", actionId),
  pointer: (v) => ipcRenderer.invoke("widget:pointer", v),
  hit: (v) => ipcRenderer.send("widget:hit", v),
  focusWindow: () => ipcRenderer.send("widget:focus"),
  audio: (v) => ipcRenderer.invoke("widget:audio", v),
  aiAsk: (payload) => ipcRenderer.invoke("widget:ai-ask", payload),
  aiTest: () => ipcRenderer.invoke("widget:ai-test"),
  aiMemoryClear: () => ipcRenderer.invoke("widget:ai-memory-clear"),
  subscribe: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:snapshot", h);
    return () => ipcRenderer.removeListener("widget:snapshot", h);
  },
  onPatrolPose: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:patrol-pose", h);
    return () => ipcRenderer.removeListener("widget:patrol-pose", h);
  },
  onStep: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:step", h);
    return () => ipcRenderer.removeListener("widget:step", h);
  },
  onReaction: (callback) => {
    const h = () => callback();
    ipcRenderer.on("widget:reaction", h);
    return () => ipcRenderer.removeListener("widget:reaction", h);
  },
  onAction: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:action", h);
    return () => ipcRenderer.removeListener("widget:action", h);
  },
  onAiReply: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:ai-reply", h);
    return () => ipcRenderer.removeListener("widget:ai-reply", h);
  },
  onForceRepaint: (callback) => {
    const h = () => callback();
    ipcRenderer.on("widget:force-repaint", h);
    return () => ipcRenderer.removeListener("widget:force-repaint", h);
  },
});
