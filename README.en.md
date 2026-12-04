# KLineStudio · K线工坊

**Language:** [中文](README.md) · **English** · [日本語](README.ja.md) · [한국어](README.ko.md)

**[Desktop downloads](https://github.com/SteveKazer/KLineStudio/releases)** — Windows x64/arm64, macOS x64/arm64, Linux x64/arm64.

The desktop app is a [Tauri 2](https://tauri.app) shell around the same web
build: the whole workbench (chart engine + UI) is plain TypeScript, and the
native layer only owns the frameless window, the single-instance lock, the HTTP
bridge and the bundles. Builds are produced by GitHub Actions; see
[Desktop build](#desktop-build) below.

TradingView-style drawing tools for [lightweight-charts](https://github.com/tradingview/lightweight-charts) v5:
87 tools with TradingView's factory defaults, labels, hit tests, placement
and anchor rules (trend lines, channels, pitchforks, Fibonacci and Gann
tools, patterns, Elliott waves, cycles, forecasting and measuring tools,
volume-based tools, shapes, text and notes). Full API reference:
[docs/TOOLS.md](docs/TOOLS.md) and the [Chinese README](README.md#drawingmanager).

> **Fork addition — multi-channel:** `multi-channel` draws N+1 equal-width
> parallel lines from an input N (`style.channelCount`, default 2 → three
> lines).

## The demo workbench

`npm install && npm run demo` opens a chart terminal:

- **Periods** — East Money style buttons (1m/2m/3m/5m/10m/15m/20m/30m, 1h–4h,
  1d–5d, 1w–3w, 1mo/2mo/quarter/half/year), a custom period input, multiple
  symbol panes, inverted K-line view.
- **Gaps** — up to 3 gap bands. The band covers only the part later bars have
  *not* traded back over yet: an up-gap thins from the top as price comes back
  down, a down-gap from the bottom (回补打薄). The printed range follows the
  band — it is the interval still left unfilled; a 0.01 gap still gets its
  1 px sliver. A fully traded-over gap disappears.
- **Support / resistance** — classic floor pivots, seven fixed lines from one
  bar: `P=(H+L+C)/3`, `R1=2P−L`, `R2=P+(H−L)`, `R3=H+2(P−L)`, `S1=2P−H`,
  `S2=P−(H−L)`, `S3=L−2(H−P)`. Nothing is averaged over a 20-bar window and no
  swing points are searched. The measured bar is always **one grain coarser
  than the chart** — minutes and hours measure the previous trading day, a
  daily chart the previous week, a weekly chart the previous month, a monthly
  chart the previous quarter, quarterly/half-year/yearly the previous whole
  year. Measure a chart on its own grain and the seven lines collapse into a
  hairline; one grain up is what keeps them readable. The bar still forming is
  never an input. Every level gets its number, plain text just above its line;
  when seven lines are a few pixels apart the tags are packed with whatever
  spacing fits instead of being skipped.
- **Indicators** — 14 independently configurable indicators (MA/BOLL/EXPMA/SAR
  on the main chart; VOL/MACD/KDJ/RSI/BIAS/CCI/DMI/OBV/WR/PSY in separate
  bottom bands) with up to 8 individually periodised MA lines. Forward and
  backward price adjustment with hover explanations.
- **Watchlist** — one aggregated search box (type a code or name, it queries
  every market at once), a pinned favourites list with today's change, groups
  that fold and reorder, right-click to move or delete.
- **Tools UI** — every flyout row shows a small diagram of what the tool draws;
  hovering the row shows the click count and gesture in a right-hand tooltip.
- **Appearance** — dark by default, light / follow-system options repaint the
  chrome and the chart together; thin theme-aware scrollbars everywhere.
- **WebDAV sync** — the desktop shell issues every request from Rust
  (`kline_http_request`), so CORS never blocks a WebDAV `PROPFIND` / `PUT`. An
  upload reports the exact URL and HTTP status; missing parent folders are
  created with MKCOL automatically; **auto sync** (off by default) pushes the
  workspace after every change. `npm run demo` relays through the dev server's
  own origin so a browser tab works too.
- **Check for updates** — Settings → About: a manual button, plus an
  auto-update switch (off by default) that checks GitHub's newest `desktop-v*`
  release once per launch and links to the download page when there is
  something newer.

## Data source

All prices are real. The only built-in symbols are the three A-share indices
(上证指数 / 深证成指 / 创业板指); an aggregated search can resolve any East
Money symbol. The default provider is East Money's free public quote API (no
key). The smallest bar is **1 minute**.

In **Settings → Data source** you can switch to `Custom API` (an HTTP template
returning `[{time,open,high,low,close}, ...]`, `time` a Unix timestamp in
seconds) or to **AKShare**: `tools/akshare_bridge.py` is a ~230-line
standard-library wrapper exposing `GET /health` and
`GET /kline?symbol=&period=&adjust=&limit=`. Run it on the machine that has
Python:

```bash
pip install akshare
python tools/akshare_bridge.py          # http://127.0.0.1:8765
```

If a source is unreachable the loader falls back East Money → Tencent → cached
candles and the status bar says which one answered.

## Why the desktop build fetches from Rust

Neither East Money's `push2*` hosts nor `qt.gtimg.cn` send
`Access-Control-Allow-Origin`, so a webview `fetch` is rejected before the body
arrives. `demo/net.ts` routes every request through the `kline_http_get` /
`kline_http_request` Tauri commands (reqwest, no same-origin policy) and only
uses `fetch` in a plain browser tab.

## Installation

```bash
npm install lightweight-charts-drawing lightweight-charts
```

## Quick start

```typescript
import { createChart, CandlestickSeries } from 'lightweight-charts';
import { DrawingManager } from 'lightweight-charts-drawing';

const chart = createChart(document.getElementById('chart')!, { autoSize: true });
const series = chart.addSeries(CandlestickSeries);
series.setData(bars); // your OHLC data

const drawings = new DrawingManager(chart, series, { magnet: 'weak' });

// Arm a tool: the user places it with the mouse (TV clicks / drag rules).
drawings.setTool('fib-retracement');

// Or add one in code (the tool's TradingView defaults fill the style).
drawings.add({ kind: 'trend-line', points: [
  { time: bars[10].time, price: bars[10].low },
  { time: bars[40].time, price: bars[40].high },
] });

// Save / restore (the core Drawing model, checked and migrated on import).
localStorage.setItem('drawings', drawings.exportJSON());
drawings.importJSON(localStorage.getItem('drawings') ?? '[]');
```

`new DrawingManager(chart, series, options?)` attaches one series primitive
that draws every drawing, the placement preview, the anchors and the axis
labels. Key options: `magnet` (`'off' | 'weak' | 'strong'`), `magnetSource`,
`interval` (per-interval visibility), `stayInDrawingMode`, `keyboard`
(default true), `formatLabel`, `dragToPlace`, `clampToPane`, `interactive`,
`touchHitTolerance`, `mouseHitTolerance`. Methods: `setTool`, `cancelPending`,
`add` / `update` / `remove` / `clear`, `setHidden`, `setDrawingsVisible`,
`select`, `bringToFront` / `sendToBack`, `exportJSON` / `importJSON`,
`setFormatLabel`, `setNumberFormat`, `on(event, cb)`, `redraw`, `destroy`.
Events: `change`, `add`, `update`, `remove`, `selection`, `tool`,
`visibility`, `textEdit`, `tableEdit`, `gestureEnd`.

Mouse and keys follow TradingView: click placement, press-drag for
brush/highlighter, double-click finishes a path, Ctrl/Cmd multi-select,
Ctrl + body drag clones, Shift = 45° steps, Escape cascades
(points → tool → selection), Delete removes. Touch and pen follow TV mobile:
a second finger cancels a placement instead of zooming.

## Architecture

```
src/core/      shared drawing core, no UI and no lightweight-charts runtime:
               tool model + TradingView factory defaults (specs), hit tests,
               placement and drag rules (interact), saved-drawing migration
               (serialize), renderer-neutral scenes per tool (scene)
src/runtime/   canvas runtime: DrawingManager, scene -> canvas renderer,
               chart <-> price / time bridge (makeCoords)
```

The package imports only types from lightweight-charts, so the chart library
is not bundled twice.

## Demo

```bash
npm run demo        # dev server, demo/
npm run build:demo  # dist-demo/
```

## Desktop build

Requires [Rust](https://rustup.rs) (stable), Node 22 and, on Linux,
`libwebkit2gtk-4.1-dev`. On Windows you also need the MSVC C++ build tools.

```bash
npm ci
npm run desktop:dev     # tauri dev against the vite dev server
npm run desktop:build   # tauri build -> src-tauri/target/release/bundle
```

The shell lives in `src-tauri/` (`tauri.conf.json`: product name `KLineStudio`,
frameless 1440×900 window, `frontendDist: ../dist-demo`; `src/lib.rs`: window
commands, the HTTP bridge and the single-instance plugin).

Releases are cut by tags: `git tag desktop-v1.2.0 && git push --tags` builds
six bundles (Windows/macOS/Linux × x64/arm64) and attaches them to the release.
32-bit Windows, Linux `armv7l` and macOS `universal` are intentionally not
built.

## License

MIT
