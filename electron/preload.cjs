const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tgDesktop', {
  isDesktopApp: true,
  isDesktop: true,
  platform: process.platform,
  arch: process.arch,
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  getPlatformInfo: () => ipcRenderer.invoke('desktop:get-info'),
  launchStagedInstaller: (stagedFilePath) => ipcRenderer.invoke('desktop:launch-staged-installer', stagedFilePath),
  openDataDir: () => ipcRenderer.invoke('desktop:open-data-dir'),
  openLogsDir: () => ipcRenderer.invoke('desktop:open-logs-dir'),
  retryBoot: () => ipcRenderer.invoke('desktop:retry-boot'),
  relaunch: () => ipcRenderer.invoke('desktop:relaunch'),
  restartApp: () => ipcRenderer.invoke('desktop:relaunch'),
  updaterCheck: () => ipcRenderer.invoke('desktop:updater-check'),
  updaterDownload: () => ipcRenderer.invoke('desktop:updater-download'),
  updaterInstall: () => ipcRenderer.invoke('desktop:updater-install'),
  onAutoUpdateEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:auto-update-event', handler);
    return () => ipcRenderer.removeListener('desktop:auto-update-event', handler);
  },
  getCustomerDisplayStatus: () => ipcRenderer.invoke('desktop:get-customer-display-status'),
  openCustomerDisplay: (opts) => ipcRenderer.invoke('desktop:open-customer-display', opts || {}),
  closeCustomerDisplay: () => ipcRenderer.invoke('desktop:close-customer-display'),
  setCustomerDisplayConfig: (cfg) => ipcRenderer.invoke('desktop:set-customer-display-config', cfg || {}),
  syncCustomerDisplay: (payload) => ipcRenderer.send('desktop:sync-customer-display', payload),
  onCustomerDisplayUpdate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:customer-display-update', handler);
    return () => ipcRenderer.removeListener('desktop:customer-display-update', handler);
  },
});
