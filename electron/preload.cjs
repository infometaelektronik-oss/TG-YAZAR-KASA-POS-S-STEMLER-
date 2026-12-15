const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tgDesktop', {
  isDesktopApp: true,
  platform: process.platform,
  arch: process.arch,
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  launchStagedInstaller: (stagedFilePath) => ipcRenderer.invoke('desktop:launch-staged-installer', stagedFilePath),
  openDataDir: () => ipcRenderer.invoke('desktop:open-data-dir'),
  openLogsDir: () => ipcRenderer.invoke('desktop:open-logs-dir'),
  relaunch: () => ipcRenderer.invoke('desktop:relaunch'),
});
