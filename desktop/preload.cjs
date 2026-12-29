const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('raccordDesktop', {
  platform: process.platform,
  onOpen: cb => { ipcRenderer.on('open', (_e, f) => cb({ name: String(f.name), url: String(f.url) })); ipcRenderer.send('ready') },
})
