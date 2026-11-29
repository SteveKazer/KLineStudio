/*
 * Desktop shell for the K-line drawing workbench.
 * The packaged app contains only the built demo (no external dev server and
 * no bundled market data). A tiny loopback static server serves the assets so
 * ES modules load normally without file:// restrictions.
 *
 * The window is frameless: the page draws its own title bar and window
 * buttons (minimise / maximise / close) so the app never shows a native
 * File / Edit / View menu. The server port is fixed, because localStorage is
 * scoped to the origin (host + port): a random port on every launch would
 * throw the saved drawings away.
 */
const { app, BrowserWindow, Menu, ipcMain, shell } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");

if (process.env.KLINE_DEBUG_PORT) {
  app.commandLine.appendSwitch("remote-debugging-port", process.env.KLINE_DEBUG_PORT);
}

const isMac = process.platform === "darwin";
const PREFERRED_PORT = 17823;
const PORT_TRIES = 8;

/*
 * One window only. A second instance would fail to bind the fixed port, fall
 * back to another one, and end up with a different origin — i.e. a workspace
 * that looks empty even though the first window still has everything.
 */
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

let mainWindow = null;
let server = null;
let serverPort = 0;

function listen(s, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => { s.removeListener("listening", onListening); reject(err); };
    const onListening = () => { s.removeListener("error", onError); resolve(s.address().port); };
    s.once("error", onError);
    s.once("listening", onListening);
    s.listen(port, "127.0.0.1");
  });
}

/** Serve on a stable port (so localStorage survives a restart); fall back to the next ones. */
async function serve(root) {
  const create = () => http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const file = path.resolve(root, "." + (urlPath === "/" ? "/index.html" : urlPath));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
      res.end(data);
    });
  });

  for (let i = 0; i < PORT_TRIES; i++) {
    const s = create();
    try {
      const port = await listen(s, PREFERRED_PORT + i);
      server = s;
      serverPort = port;
      return;
    } catch {
      s.close();
    }
  }
  // Last resort: any free port (the session still works, only this launch's
  // saved state starts fresh).
  const s = create();
  serverPort = await listen(s, 0);
  server = s;
}

function sendWindowState() {
  if (!mainWindow) return;
  mainWindow.webContents.send("kline:maximized", mainWindow.isMaximized());
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 900,
    minHeight: 600,
    title: "K线工作台 · 画线工具",
    backgroundColor: "#0f0f0f",
    frame: false,
    titleBarStyle: isMac ? "hidden" : "default",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false, // allow the page to call public quote APIs
      spellcheck: false,
    },
  });

  void mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  mainWindow.once("ready-to-show", () => {
    if (!mainWindow) return;
    mainWindow.show();
  });
  mainWindow.on("maximize", sendWindowState);
  mainWindow.on("unmaximize", sendWindowState);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith("http://127.0.0.1:")) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => { mainWindow = null; });
}

function wireWindowIpc() {
  ipcMain.on("kline:window", (_event, action) => {
    if (!mainWindow) return;
    if (action === "minimize") mainWindow.minimize();
    else if (action === "maximize") {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === "close") mainWindow.close();
  });
}

if (primary) app.whenReady().then(async () => {
  // No native menu bar: the workbench brings its own controls.
  Menu.setApplicationMenu(null);
  wireWindowIpc();
  await serve(path.join(__dirname, "app"));
  createWindow(serverPort);
  app.on("activate", () => { if (!mainWindow) createWindow(serverPort); });
});

// A second launch focuses the running window instead of opening a new origin.
app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.on("before-quit", () => { if (server) server.close(); });
app.on("window-all-closed", () => { if (!isMac) app.quit(); });
