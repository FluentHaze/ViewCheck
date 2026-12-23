const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("viewcheck", {
  state: () => ipcRenderer.invoke("vc:state"),
  guideComplete: () => ipcRenderer.invoke("vc:guide-complete"),
  updateState: () => ipcRenderer.invoke("vc:update-state"),
  updateAction: (action) => ipcRenderer.invoke("vc:update-action", action),
  onUpdate: (callback) => {
    const listener = (_e, state) => callback(state);
    ipcRenderer.on("vc:update", listener);
    return () => ipcRenderer.removeListener("vc:update", listener);
  },
  saveProject: (p) => ipcRenderer.invoke("vc:save-project", p),
  run: (id) => ipcRenderer.invoke("vc:run", id),
  cancel: () => ipcRenderer.invoke("vc:cancel"),
  baseline: (projectId, runId) =>
    ipcRenderer.invoke("vc:baseline", projectId, runId),
  image: (runId, view) => ipcRenderer.invoke("vc:image", runId, view),
  compare: (runId, baseId, view) =>
    ipcRenderer.invoke("vc:compare", runId, baseId, view),
  export: (runId, baseId) => ipcRenderer.invoke("vc:export", runId, baseId),
  onProgress: (callback) => {
    const listener = (_e, p) => callback(p);
    ipcRenderer.on("vc:progress", listener);
    return () => ipcRenderer.removeListener("vc:progress", listener);
  },
});
