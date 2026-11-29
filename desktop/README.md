# KLine Workbench desktop app

Electron shell around the built `demo/` workbench. No dev server and no
bundled market data — quotes come from the configured public data source.

The window is frameless: the page draws its own title bar with minimise /
maximise / close, and there is no native File / Edit / View menu. The loopback
server listens on a fixed port (17823, then 17824… if that is taken) because
`localStorage` is scoped to the origin — a random port on every launch would
throw away the saved drawings, indicators and watchlists.

## Build locally

From the repository root:

```bash
npm install
npm run build:demo -- --base ./   # relative asset paths for file:// loading
cd desktop
npm install
npm run dist                      # all configured platforms currently buildable here
```

Per-platform commands: `npm run dist:win`, `npm run dist:mac`, `npm run dist:linux`.
Installers are written to `desktop/release/`.

## Published builds

Pushing a tag matching `desktop-v*` triggers
`.github/workflows/desktop-release.yml`, which builds and uploads:

| OS | Architectures | Formats |
|---|---|---|
| Windows | x86 (ia32), x64, arm64 | NSIS installer, plus x64 portable |
| macOS | x64, arm64, universal | DMG |
| Linux | x64, arm64, armv7l | AppImage, tar.xz |

Electron is pinned to 43.x: Electron 44 removed Windows ia32 and Linux armv7l
builds. Linux 32-bit x86 is not offered by Electron; use x64 on Linux.

Builds are unsigned. On Windows use **More info → Run anyway**; on macOS
right-click the app and choose **Open**. All downloaded quote data is real;
the only built-in symbols are 上证指数 / 深证成指 / 创业板指.
