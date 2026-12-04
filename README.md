# K线工坊 · KLineStudio

**语言 / Language:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

**[桌面版下载](https://github.com/SteveKazer/KLineStudio/releases)** — Windows x64/arm64、macOS x64/arm64、Linux x64/arm64。

The desktop app is a [Tauri 2](https://tauri.app) shell around the same web
build: the whole workbench (chart engine + UI) is plain TypeScript, and the
native layer only owns the frameless window, the single-instance lock and the
bundles. Builds are produced by GitHub Actions; see
[Desktop build](#desktop-build) below.

> **Upgrading from the Electron build (v1.x):** the Electron app stored data per
> origin (`http://127.0.0.1:17823`), which a WebView cannot read. Open the old
> app, use the ↓ button in the top bar to export the workspace JSON, then press
> ↑ in KLineStudio to import it. Everything (panes, drawings, watchlists,
> settings) travels in that file.

TradingView-style drawing tools for [lightweight-charts](https://github.com/tradingview/lightweight-charts) v5:
87 tools with TradingView's factory defaults, labels, hit tests, placement
and anchor rules (trend lines, channels, pitchforks, Fibonacci and Gann
tools, patterns, Elliott waves, cycles, forecasting and measuring tools,
volume-based tools, shapes, text and notes). List: [docs/TOOLS.md](docs/TOOLS.md).

> **Fork addition — multi-channel:** `multi-channel` draws N+1 equal-width
> parallel lines from an input N (`style.channelCount`, default 2 → three
> lines). Drag the two endpoints to set direction, the middle handle to change
> channel width, the lower edge to move the whole channel. Set N in code via
> `dm.add({ kind: "multi-channel", points, style: { channelCount: 5 } })`, or
> with the demo's "Channels N" toolbar input.

> **Fork demo workbench:** `npm install && npm run demo` opens a chart terminal
> with East Money style period buttons (1m/2m/3m/5m/10m/15m/20m/30m, 1h–4h,
> 1d–5d, 1w–3w, 1mo/2mo/quarter/half/year), a custom period input, multiple
> symbol panes, inverted K-line view, 1–3 gap bands whose band only covers the
> part later bars have *not* traded back over yet (回补打薄: the band thins as
> price comes back into it, the printed range stays the original gap, and a
> 0.01 gap still gets its 1 px sliver), classic floor-pivot support/resistance
> (seven lines: R3/R2/R1, 轴心点, S1/S2/S3, measured one grain coarser than the
> chart so they never collapse into one line — details below), 14 independently
> configurable indicators (MA/BOLL/
> EXPMA/SAR on the main chart; VOL/MACD/KDJ/RSI/BIAS/CCI/DMI/OBV/WR/PSY in
> separate bottom bands) with up to 8 individually periodised MA lines, forward
> and backward price adjustment with hover explanations, a single 收藏 list of
> starred symbols with today's change and change % (click to load its chart,
> right-click to move it to another group or delete it; groups fold from their
> header and can be dragged into a new order), tool hover/click
> explanations (switchable off; every flyout row shows what the tool draws as a
> small diagram and prints the click count in the right-hand hover tooltip),
> dark by default with light / follow-system options that
> repaint the chrome and the chart together, thin theme-aware scrollbars,
> complete zh/en UI (system language by default), full workspace
> JSON import/export and WebDAV sync (the desktop shell issues the requests
> from Rust so CORS never blocks them; a failed upload says the exact URL and
> status; missing parent folders are created with MKCOL automatically; an
> auto-sync toggle — off by default — pushes the workspace after every change).
> Any selected drawing can be restyled from
> the selection bar's pencil (colour, line style picked from stroke samples, width); channel
> tools additionally expose fill, background colour, transparency and channel
> count. Drawings are kept per symbol; sub-chart indicators never overlap the
> candles. Every pivot line gets its number, plain text just above its own line
> at the left edge (no box, no border); when seven lines land within a few
> pixels the tags are packed with whatever spacing fits instead of being
> skipped — a crowded label beats a missing one. Horizontal lines print their
> price the same way instead of covering the right-hand scale.
> Import/export, language and the keyboard-shortcut switch sit in the top bar;
> data source, WebDAV, GitHub and contact live in Settings. The watchlist folds
> away and reappears when the left edge is hovered; it has a pinned favourites
> list (star any result) and one aggregated search box — type a code or name
> once and it queries every market at once; there are no board tabs.
> Drawing labels (pattern names, stats wording, text placeholders) follow the
> selected language, pane headers show the symbol and period instead of a
> generic pane number, and each chart shows the symbol's full Chinese/English
> name with a star button in its top-right corner. The emoji and image-insert tools are hidden in this
> workbench. The workbench lives in `demo/`; the
> published package API is unchanged.
> **关于 → 检测更新**: a manual button, plus an auto-update switch (off by
> default) that checks GitHub's newest `desktop-v*` release once per launch and
> links to the download page when there is something newer.
>
> **Data source:** all prices are real. The only built-in symbols are the three
> A-share indices (上证指数 / 深证成指 / 创业板指); an aggregated search can
> resolve any East Money symbol. The default provider is East Money's free
> public quote API (no key; the same source used by open-source clients such as
> akshare). The smallest bar is **1 minute** (the free endpoint serves the
> latest session at 1m; 5m and above reach further back), and the price axis
> always autoscales from the selected symbol's own candles.
> There is no built-in demo/sample series any more. In **Settings → Data
> source** you can switch to `Custom API` and enter an HTTP template such as
> `https://your-api.com/kline?symbol={symbol}&period={period}&adjust={adjust}`.
> The endpoint must return `[{time,open,high,low,close}, ...]` with `time` as a
> Unix timestamp in seconds. Only `demo/provider.ts` need changing to plug in
> another vendor.
>
> **AKShare as a data source:** AKShare (https://github.com/akfamily/akshare)
> is a Python library, not an HTTP service, so a chart page cannot call it
> directly. `tools/akshare_bridge.py` is a ~230-line wrapper (standard library
> only) that exposes two endpoints — `GET /health` and
> `GET /kline?symbol=&period=&adjust=&limit=` — and returns exactly the JSON
> shape above. Run it on the machine that has Python:
>
> ```bash
> pip install akshare
> python tools/akshare_bridge.py          # http://127.0.0.1:8765
> ```
>
> Then in **Settings → Data → Data source** pick `AKShare 本地服务`, keep or
> change the bridge address, and press **Test connection**. Index codes use
> `ak.index_zh_a_hist`, stocks use `ak.stock_zh_a_hist`, and any period AKShare
> does not serve natively (2m, 4h, 3d, quarter…) is merged from the next
> smaller native period. If the bridge is not running the loader falls back to
> East Money / Tencent and the status bar says so, so the pane never goes
> blank.
>
> **Support / resistance:** classic floor pivots — seven fixed lines from one
> bar, the last *completed* bar of the pivot grain
> (`demo/support-resistance.ts`): `P=(H+L+C)/3`, `R1=2P−L`, `R2=P+(H−L)`,
> `R3=H+2(P−L)`, `S1=2P−H`, `S2=P−(H−L)`, `S3=L−2(H−P)`. Nothing is averaged
> over a 20- or 30-bar window and no swing points are searched.
>
> The grain is always **one step coarser than the chart**, and that is the
> whole trick: every level is a multiple of the measured bar's range, so seven
> lines are always about two ranges wide. Measure a 5-minute chart on the
> previous 5-minute bar and they collapse into a hairline; measure a monthly
> chart on the previous month and they collapse the same way, because a single
> month is nothing on a chart that spans years — that is what "the lines sit on
> top of each other" was. So minutes and hours measure the previous trading
> day, a daily chart the previous week, a weekly chart the previous month, a
> monthly chart the previous quarter, and a quarterly / half-year / yearly
> chart the previous whole year. There is no basis selector: the grain follows
> the chart, the only setting that cannot be put into a contradictory state.
> The bar still forming is never an input. Labels are plain text just above
> their line, no box and no border, and every level gets one — when the seven
> lines are only a few pixels apart the tags are packed with whatever spacing
> fits rather than skipped.
>
> **Why the desktop build fetches from Rust:** neither East Money's `push2*`
> hosts nor `qt.gtimg.cn` send `Access-Control-Allow-Origin`, so a webview
> `fetch` is rejected before the body arrives (the old "Failed to fetch").
> `demo/net.ts` therefore routes every request through the `kline_http_get`
> Tauri command (reqwest, no same-origin policy) and only uses `fetch` in a
> plain browser tab, where CORS applies. When East Money's CDN is unreachable
> at all — some networks reset `push2his` right after the TLS handshake — the
> loader falls back to Tencent (`demo/tencent.ts`, daily/week/month plus
> 1/5/15/30/60-minute bars, grouped locally for other counts), then to the
> cached candles, and the status bar says which one answered.
>
> **Why WebDAV sync works at all:** the same command was also needed for the
> workspace sync. A browser refuses to hand a cross-origin `PROPFIND` / `PUT`
> answer to the page unless the server sends `Access-Control-Allow-Origin`, and
> WebDAV servers (Nextcloud, 坚果云, Synology) never do — the settings dialog used
> to report that refusal and stop there. `kline_http_request` now issues any
> method with any headers from Rust, so the shell has no preflight and no CORS;
> while `npm run demo` is serving, the same request is relayed through the dev
> server's own origin (`/__webdav?url=…`) so the browser tab works too. A
> static page has no backend, and there the refusal is still reported honestly.
>
> There is no close / open price line and no axis value tag: the price scale
> already prints the price under the crosshair, and the line only added clutter
> on top of the candles.
>
> The drawing selection bar appears only
> after you explicitly click a line with the cursor tool, not after placement;
> a near miss is ignored, deleting/hiding the line or switching symbol/pane
> clears the toolbar, and the right-click menu marks **Delete** in red.

> Version 0.2 breaks the 0.1 API: the tool classes of 0.1 are replaced by one
> `DrawingManager` on a shared drawing core. See [CHANGELOG.md](CHANGELOG.md).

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

## DrawingManager

`new DrawingManager(chart, series, options?)` attaches one series primitive
that draws every drawing, the placement preview, the anchors and the
drawings' axis labels.

Options: `bars` (bar getter with volume; default the series data, which
usually has no volume: the volume profiles then show no rows and the
anchored VWAP uses equal weights), `fontFamily`
(default the chart font), `magnet` (`'off' | 'weak' | 'strong'`), `magnetSource`
(`(time) => { time, values } | null`: the host's magnet candidates for the cursor time, instead of the
series OHLC; `null` or no values = no snap), `interval`
(per-interval visibility, TV Visibility tab), `timeInfo` (time zone /
intraday of date labels), `stayInDrawingMode` (TV Keep drawing),
`keyboard` (default true; false adds no window key listener: the key actions are off, but Shift and Ctrl / Cmd of a pointer gesture are still read from the pointer events),
`formatLabel` (optional host formatter for every on-canvas label), `dragToPlace`
(place the first two points of a tool by press, drag, release; a movement under 3 px is a click,
so click-click still works; default `false`), `clampToPane`
(a pending placement accepts a press outside the pane and clamps it to the pane edge; the
pointer of a drag and the placement preview are kept inside the pane; default `false`), `interactive`
(default `true`; `false` = view-only: drawings paint but take no pointer input and no key action
(Escape, Delete / Backspace), and no event is stopped, so the chart pans over them;
`setInteractive(false)` also clears the selection and a half-placed drawing), `touchHitTolerance`
(hit slop in px for touch and pen presses, the whole slop on each side of a stroke: 16 = a 32 px
band, 22 = the 44 px touch target of the platform guidelines; unset = the mouse slop of 6 px for every
pointer; the mouse is never widened), `mouseHitTolerance` (hit slop in px for mouse presses, default
6; set to e.g. 2 so a near miss does not select a line and leave the host's toolbar open), `tapMaxDuration` (ms, default 240: a longer touch hold on an
unselected drawing does not select it; `Infinity` = no limit), `secondFingerPinch` (default `false`:
after a second finger cancels a placement, the chart stays held until every finger has lifted; `true`
= it pans and pinches at once).

### Labels and number format

`formatLabel?: (label: DrawingLabel) => string | null | undefined` is called
once per on-canvas label with the library's default `text` and the raw
inputs (prices, volumes, dates, …). Return the string to draw; `undefined`
or `null` keeps the default; `""` draws empty. Strings are measured after
the hook, so translated labels size their boxes. Axis labels stay on the
chart's own `priceFormatter` / `localization.timeFormatter`.
`setFormatLabel(fn)` replaces the hook on a live manager and repaints (switch
the language without rebuilding); `setFormatLabel(undefined)` restores the
library defaults.

`setNumberFormat({ formatNumber(value, digits, grouped), formatPercent(value, digits), formatVolume(value) })`
writes every number the drawings draw (ruler and range stats, position and forecast labels, price
notes and labels, channel / fib / Gann prices, coefficients, pattern ratios, volumes) in the host's
marks, for example `"1 234,56"`, `"−5,81%"`, `"103,47 M"`. `grouped` tells where the library's
English text groups thousands. It is global (all managers): call `redraw()` after a change.
`setNumberFormat(undefined)` restores the English text; `ENGLISH_NUMBER_FORMAT` is that format,
for a host changing only part of it. The labels then reach `formatLabel` with the host's numbers.

| `id` | Raw fields |
|---|---|
| `price-range` | `change`, `percent`, `pips`, `digits`, `price0`, `price1` |
| `bars-range` | `bars` |
| `time-span` | `seconds` |
| `distance` | `distancePx` |
| `angle` | `degrees` |
| `volume` | `volume` |
| `position-target` / `position-stop` | `distance`, `percent`, `ticks`, `amount`, `pnl`, `digits` |
| `position-middle` | `pnl`, `closed`, `qty`, `ratio` |
| `forecast` | `change`, `percent`, `seconds`, `digits` |
| `forecast-date` | `time`, `timeZone`, `intraday` |
| `price` | `price`, `digits` |
| `fib-level` | `coeff`, `price`, `digits` |
| `pearson` | `r` |
| `gann-ratio` | `ratio` |

| Method | |
|---|---|
| `setTool(kind \| null, { glyph? })`, `tool()` | arm / disarm a tool (`kind` from docs/TOOLS.md) |
| `cancelPending()` | cancel a half-placed drawing, the tool stays armed |
| `setMagnet(mode)`, `setInterval(i)`, `setStayInDrawingMode(on)`, `setFormatLabel(fn \| undefined)`, `setInteractive(on)`, `setTouchHitTolerance(px \| undefined)` | settings |
| `add(drawing)`, `update(drawing)`, `remove(id)`, `clear()`, `get(id)`, `drawings()` | drawings |
| `setHidden(id, hidden)` | hide / show one drawing without removing it (the drawing's `hidden` flag, saved with it) |
| `setDrawingsVisible(visible)`, `drawingsVisible()` | hide / show every drawing at once (TV "Hide all drawings"; not saved, the drawings are untouched) |
| `select(ids)`, `selection()` | selection (multi-select with Ctrl / Cmd) |
| `bringToFront(id)`, `sendToBack(id)` | z-order |
| `toggleAnchored(id)` | TV "Anchor drawing" for Text, Pin and Table: the drawing keeps its pane position when the chart scrolls (`isAnchorable(kind)`) |
| `exportJSON()`, `importJSON(json)` | save / restore |
| `addImage({ name, width, height })` | place an image (file put in the image cache by the host: `cacheImage` / `setImageReader`) |
| `setTableCellText(id, cell, text)`, `endTableEdit()`, `tableOp(id, op)`, `tableState()` | table cell editing (after a `tableEdit` event) and row / column operations |
| `on(event, cb)` → unsubscribe | events |
| `redraw()`, `destroy()` | |

Events: `change`, `add`, `update`, `remove`, `selection`, `tool`,
`visibility` (every drawing hidden / shown again),
`textEdit` (a text tool was placed or double-clicked: open your editor at
the given pane point and `update` the drawing's `text`), `tableEdit` (a click
on a cell of the selected table: open your editor over the given cell box),
`gestureEnd` (end of a drag / placement, for undo grouping; also when a placement is dropped
by a second finger, Escape or a cancelled touch press).

Mouse and keys (TradingView behaviour): placement by clicks, press-drag for
brush / highlighter, double-click (or a click on the last point) finishes a
path / polyline; anchor drags, body drag of a selected drawing, Ctrl / Cmd
click to multi-select and group drag, Ctrl + body drag clones; Shift = 45°
steps / square boxes and magnet off, Ctrl / Cmd inverts the magnet; Escape
drops pending points, then the tool, then the selection; Delete removes the
selection (locked drawings stay).
With `keyboard: false` the manager adds no key listener: no Escape cascade,
no Delete / Backspace removal. Shift and Ctrl / Cmd are read from the pointer
events of a gesture, so snap, axis lock, magnet inversion, multi-select and clone still work.

Touch and pen (TV mobile): a press on a selected drawing, its handles, or with an
armed tool holds the chart until the finger lifts or the browser cancels the pointer.
A press on an unselected drawing leaves the gesture to the chart: a swipe pans, a
tap (under 10 px of movement, lifted within 240 ms) selects it. With a tool armed, the first point of a
multi-point tool lands at the press; later points and one-point tools follow the
finger and land where it lifts. A second finger (a pinch) cancels the unfinished
drawing or brush stroke and keeps the tool armed; the chart stays held until every
finger has lifted, so that pinch does not zoom. Elsewhere the chart pans and
pinches as without the library. The mouse places and selects at the press.

Drawing flags: `locked` (selectable, but no drag and no Delete) and `hidden`
(not drawn, hit or selected). A drawing that gets hidden leaves the
selection. Arming a tool while every drawing is hidden shows them again.

The host keeps what is not drawing logic: undo stack, storage, settings
dialogs, text / table editors, toolbar, context menu.

## Architecture

```
src/core/      shared drawing core, no UI and no lightweight-charts runtime:
               tool model + TradingView factory defaults (specs), hit tests,
               placement and drag rules (interact), saved-drawing migration
               (serialize), renderer-neutral scenes per tool (scene)
src/runtime/   canvas runtime: DrawingManager, scene -> canvas renderer,
               chart <-> price / time bridge (makeCoords)
```

The core is shared with [OpenTrader](https://github.com/deepentropy/opentrader),
which draws the same scenes as SVG. The package imports only types from
lightweight-charts, so the chart library is not bundled twice.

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

The shell lives in `src-tauri/`:

| File | Purpose |
| --- | --- |
| `tauri.conf.json` | product name `KLineStudio`, identifier `com.klinestudio.app`, frameless 1440×900 window, `frontendDist: ../dist-demo` |
| `src/lib.rs` | window commands (`kline_window`, `kline_is_maximized`) and the single-instance plugin |
| `capabilities/default.json` | only the window permissions the title bar needs |

The page talks to the shell through `window.__TAURI__.core.invoke` (no npm
dependency), and falls back to `window.klineDesktop` when the old Electron
preload is present, so one build runs in a browser, Electron and Tauri.

Releases are cut by tags: `git tag desktop-v1.2.0 && git push --tags` builds
six bundles (Windows/macOS/Linux × x64/arm64) and attaches them to the release.
32-bit Windows, Linux `armv7l` and macOS `universal` are intentionally not
built.

## License

MIT
