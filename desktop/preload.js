/* Bridge for the frameless window: the page draws the title bar, this exposes
 * minimise / maximise / close without giving the page any Node access. */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("klineDesktop", {
  platform: process.platform,
  minimize: () => ipcRenderer.send("kline:window", "minimize"),
  toggleMaximize: () => ipcRenderer.send("kline:window", "maximize"),
  close: () => ipcRenderer.send("kline:window", "close"),
  onMaximizeChange: (cb) => {
    ipcRenderer.on("kline:maximized", (_event, maximized) => cb(!!maximized));
  },
});
