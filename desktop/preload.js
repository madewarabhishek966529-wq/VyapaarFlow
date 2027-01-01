const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('vyapaarDesktop', {
  isDesktop: true,
  platform: process.platform
});
