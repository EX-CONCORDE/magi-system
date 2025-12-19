const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  startDeliberation: (agenda) => ipcRenderer.send('start-deliberation', agenda),
  onUpdateLog: (callback) => ipcRenderer.on('update-log', (_event, value) => callback(value)),
  onUpdateDiscussion: (callback) => ipcRenderer.on('update-discussion', (_event, value) => callback(value)),
  onClearDiscussion: (callback) => ipcRenderer.on('clear-discussion', (_event) => callback()),
  onUpdateVotes: (callback) => ipcRenderer.on('update-votes', (_event, value) => callback(value)),
  onFinalDecision: (callback) => ipcRenderer.on('final-decision', (_event, value) => callback(value)),
  onUpdateStatus: (callback) => ipcRenderer.on('update-status', (_event, value) => callback(value)),
});