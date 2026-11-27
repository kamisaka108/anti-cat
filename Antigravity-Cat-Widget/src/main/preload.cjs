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
  aiLogGet: (limit) => ipcRenderer.invoke("widget:ai-log-get", limit),
  aiBudgetReset: () => ipcRenderer.invoke("widget:ai-budget-reset"),
  nectarlinkStatus: () => ipcRenderer.invoke("widget:nectarlink-status"),
  nectarlinkTest: () => ipcRenderer.invoke("widget:nectarlink-test"),
  mobileSyncStatus: () => ipcRenderer.invoke("widget:mobile-sync-status"),
  mobileSyncScan: () => ipcRenderer.invoke("widget:mobile-sync-scan"),
  mobileSyncPickDir: () => ipcRenderer.invoke("widget:mobile-sync-pick-dir"),
  idleActivity: (payload) => ipcRenderer.invoke("widget:idle-activity", payload),
  aiMemoryClear: () => ipcRenderer.invoke("widget:ai-memory-clear"),
  aiMemoryGet: () => ipcRenderer.invoke("widget:ai-memory-get"),
  aiMemoryUpdate: (partial) => ipcRenderer.invoke("widget:ai-memory-update", partial),
  aiMemoryDeleteItem: (payload) => ipcRenderer.invoke("widget:ai-memory-delete-item", payload),
  aiMemoryUndo: (entry) => ipcRenderer.invoke("widget:ai-memory-undo", entry),
  alarmList: () => ipcRenderer.invoke("widget:alarm-list"),
  alarmAdd: (payload) => ipcRenderer.invoke("widget:alarm-add", payload),
  alarmRemove: (id) => ipcRenderer.invoke("widget:alarm-remove", id),
  alarmSnooze: (payload) => ipcRenderer.invoke("widget:alarm-snooze", payload),
  careAction: (payload) => ipcRenderer.invoke("widget:care-action", payload),
  quickChatClosed: () => ipcRenderer.send("widget:quick-chat-closed"),
  onOpenQuickChat: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:open-quick-chat", h);
    return () => ipcRenderer.removeListener("widget:open-quick-chat", h);
  },
  onAlarmFired: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:alarm-fired", h);
    return () => ipcRenderer.removeListener("widget:alarm-fired", h);
  },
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
  onHomecoming: (callback) => {
    const h = (_e, data) => callback(data);
    ipcRenderer.on("widget:homecoming", h);
    return () => ipcRenderer.removeListener("widget:homecoming", h);
  },
  onForceRepaint: (callback) => {
    const h = () => callback();
    ipcRenderer.on("widget:force-repaint", h);
    return () => ipcRenderer.removeListener("widget:force-repaint", h);
  },
  onPointerLeft: (callback) => {
    const h = () => callback();
    ipcRenderer.on("widget:pointer-left", h);
    return () => ipcRenderer.removeListener("widget:pointer-left", h);
  },
});
