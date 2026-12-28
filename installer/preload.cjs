const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tgInstaller', {
  getContext: () => ipcRenderer.invoke('installer:get-context'),
  pickDirectory: (currentPath) => ipcRenderer.invoke('installer:pick-directory', currentPath),
  startInstall: (opts) => ipcRenderer.invoke('installer:start-install', opts || {}),
  launchInstalledApp: (installDir) => ipcRenderer.invoke('installer:launch-app', installDir),
  openLogsDir: () => ipcRenderer.invoke('installer:open-logs-dir'),
  closeInstaller: () => ipcRenderer.invoke('installer:close'),
  startUninstall: (opts) => ipcRenderer.invoke('uninstaller:start', opts || {}),
  onProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_evt, payload) => callback(payload);
    ipcRenderer.on('installer:progress', handler);
    return () => ipcRenderer.removeListener('installer:progress', handler);
  },
});
