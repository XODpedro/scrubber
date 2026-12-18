'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (ch) => (cb) => { const f = (_e, d) => cb(d); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };

contextBridge.exposeInMainWorld('scrub', {
  meta: () => ipcRenderer.invoke('app:meta'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  pick: () => ipcRenderer.invoke('file:pick'),
  read: (p) => ipcRenderer.invoke('file:read', p),
  pasteImage: () => ipcRenderer.invoke('clipboard:image'),
  scan: (img) => ipcRenderer.invoke('scan', img),
  redetect: () => ipcRenderer.invoke('redetect'),
  save: (bytes, name, fromPath) => ipcRenderer.invoke('export:save', bytes, name, fromPath),
  copy: (bytes) => ipcRenderer.invoke('export:copy', bytes),
  show: (p) => ipcRenderer.invoke('show', p),
  openUrl: (u) => ipcRenderer.invoke('open:url', u),
  pathFor: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },
  onProgress: on('scan-progress'), onOpenPath: on('open-path'),
});
