/*
 * Desktop shell for the K-line drawing workbench.
 * The packaged app contains only the built demo (no external dev server and
 * no bundled market data). A tiny loopback static server serves the assets so
 * ES modules load normally without file:// restrictions.
 */
const { app, BrowserWindow, Menu, shell } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");

if (process.env.KLINE_DEBUG_PORT) {
  app.commandLine.appendSwitch("remote-debugging-port", process.env.KLINE_DEBUG_PORT);
}

const isMac = process.platform === "darwin";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

let mainWindow = null;
let server = null;

function serve(root) {
  return new Promise((resolve, reject) => {
    const s = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      const file = path.resolve(root, "." + (urlPath === "/" ? "/index.html" : urlPath));
      if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
        res.end(data);
      });
    });
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => resolve(s));
  });
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 900,
    minHeight: 600,
    title: "K线工作台 · 画线工具",
    backgroundColor: "#0f0f0f",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false, // allow the page to call public quote APIs
      spellcheck: false,
    },
  });

  void mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith("http://127.0.0.1:")) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => { mainWindow = null; });
}

const template = [
  ...(isMac ? [{ role: "appMenu" }] : []),
  { role: "fileMenu" },
  { role: "editMenu" },
  { role: "viewMenu" },
  { role: "windowMenu" },
  {
    label: "帮助",
    submenu: [{
      label: "GitHub",
      click: () => void shell.openExternal("https://github.com/SteveKazer/lightweight-charts-drawing"),
    }],
  },
];
Menu.setApplicationMenu(Menu.buildFromTemplate(template));

app.whenReady().then(async () => {
  server = await serve(path.join(__dirname, "app"));
  createWindow(server.address().port);
  app.on("activate", () => { if (!mainWindow) createWindow(server.address().port); });
});

app.on("before-quit", () => { if (server) server.close(); });
app.on("window-all-closed", () => { if (!isMac) app.quit(); });
