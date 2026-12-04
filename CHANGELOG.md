# Changelog

## Unreleased

### Fixed (fork, round 12c) — 1.1.3

- **缺口标注跟着带子走。** The gap band thins as later bars trade back into it
  (回补打薄), but the printed range still showed the original gap — a band
  narrowed to 12.00–12.10 labelled 12.00–12.50. The label now prints the
  still-unfilled interval, so the numbers and the drawn band always agree.
  When the gap is untouched the two are identical anyway.

### Fixed (fork, round 12b) — 1.1.2

- **移入子面板跑到了屏幕上方。** The submenu panel was positioned in menu
  coordinates but anchored to the row (`position: relative` offset parent), so
  subtracting `menu.offsetTop` shifted it up by the whole menu height. It is
  now measured against the row's own viewport rect — tops aligned, right of the
  row, clamped inside the viewport when the menu sits near the bottom edge.

### Fixed (fork, round 12) — 1.1.1

- **右键"移入"改为二级子菜单。** One row instead of one row per group; hovering
  it opens a panel to the right with every target group, capped and scrollable
  so a long group list can stretch the menu no more.
- **Settings → About 的 GitHub 链接在桌面端点了没反应。** A webview cannot
  spawn `target="_blank"` windows, so the anchor died silently — the shell now
  ships `tauri-plugin-opener` and the page routes the click to the system
  browser. 联系我们 temporarily mirrors the repo link.
- **倒看 K 线：支撑压力数字不再延迟。** Flipping the price scale moved the
  seven lines instantly but left the number tags at their pre-flip pixels until
  the next mouse move; the invert toggle now relayouts the tags right away.

### Changed (fork, round 11) — 1.1.0

- **Gap bands keep the original colour and shrink the right way.** 回补打薄 was
  never about opacity — it is geometry: the band now covers only the part later
  bars have not traded back over (an up-gap thins from the top, a down-gap from
  the bottom), while the printed range stays the original gap. The fill opacity
  is back at .22 / .15. A 0.01 gap still draws its 1 px sliver; a fully
  traded-over gap disappears.
- **Every pivot label is drawn.** Dense charts no longer skip tags that would
  graze a line: the seven numbers are packed with whatever spacing fits, a
  crowded label beats a missing one.
- **Click counts return as a hover tooltip.** Each flyout row shows the tool's
  shape; hovering the row shows `<b>N 次点击</b>` plus the gesture hint on the
  right.
- **Dark is the default face.** Fresh installs (and snapshots saved before the
  picker existed) open dark; anyone who wants 浅色 or 跟随系统 picks it again.
  Scrollbars are thin, rounded and theme-aware everywhere.
- **WebDAV upload finally lands the file.** A 409 (missing parent folder) now
  builds the chain with MKCOL and retries the PUT once; success reports the
  exact URL and HTTP status instead of a generic "saved"; a path ending in "/"
  is rejected with a hint. The dev-server relay forwards one fresh TCP
  connection per request — reusing the keep-alive socket leaked a PUT body
  into the next request line (a server saw `{...}MKCOL` and answered 501).
  **自动同步** (off by default) pushes the workspace after every change and
  stamps the last sync time.
- **Settings → About: 检测更新.** A manual button queries the newest
  `desktop-v*` GitHub release; **自动更新** (off by default) runs the same
  check once per launch. Version is 1.1.0 across package.json, tauri.conf.json
  and Cargo.toml.
- **README in four languages** (中文 / English / 日本語 / 한국어), Chinese
  first.

### Changed (fork, round 10)

- **The seven pivot lines finally stand apart on every period.** Each level is a
  multiple of the measured bar's range, so the set is always about two ranges
  wide: measuring a chart with its *own* bar squeezes the seven lines into a
  band — a monthly chart measured on one month is a hairline on a chart that
  spans years. The measured bar is now one grain coarser than the chart:
  minutes and hours use the previous trading day, daily uses the previous week,
  weekly the previous month, monthly the previous quarter, quarterly /
  half-year / yearly the previous whole year (`resolvePivotGrain`). Coarse bars
  are grouped from the daily series (`grainCandles`), so one extra request per
  symbol serves every grain, and a daily chart needs none at all.
- The **pivot basis dropdown is gone** (top bar, snapshot, settings). The grain
  now follows the chart, which is the one arrangement that cannot be put into a
  contradictory state — the old pinning let a monthly chart measure a single
  month, which is exactly how the lines ended up on top of each other.
- `barClosed` floors the bar's timestamp to its own bucket before comparing, so
  the "is this bar finished" answer no longer depends on which day the upstream
  API stamps its weekly / monthly bars on.
- **Tool menu rows show what each tool draws.** The right-hand column used to
  print "2 次点击"; every one of the 85 tools now carries a 44x24 diagram of its
  own geometry (`demo/tool-shapes.ts`) — a ray only runs right, an extended line
  both ways, a pitchfork shares one origin, a fib retracement only has levels.
  The click count moved to the tooltip and the status bar.
- **Gap bands are thinner**: the fill went from 22% to 9% opacity (7% in the
  light theme) and the label from #cdd2d8 to #b6bcc4. A 12-point gap on a daily
  chart is a wide rectangle; at 22% it read as a grey block sitting on the
  candles.

### Fixed (fork, round 10)

- **WebDAV is no longer blocked by CORS.** A webview `fetch` cannot call a
  WebDAV server: `PROPFIND` and `PUT` with an `Authorization` header need a
  preflight the server refuses, so the dialog reported "服务器没有允许浏览器跨域"
  and there was no way forward. WebDAV now goes through a new
  `kline_http_request` Tauri command (any method, any headers, optional body,
  header-name/value validated, http(s) only); `npm run demo` additionally relays
  the same request through its own origin (`/__webdav?url=…`), so the browser
  tab works too. The "no network" and "CORS" failures are now told apart.
- The README still advertised the removed **Close line** button; the paragraph
  is gone, along with the axis value tag it described.

### Tests (fork, round 10)

- `resolvePivotGrain` for all 20 preset periods, `grainCandles` for week /
  month / quarter / year buckets (including a month boundary), the "last closed
  coarse bar" rule, and `coversGrain` refusing a series too short for a yearly
  pivot. 371 unit tests in total.

### Fixed (fork, round 7)

- **The support/resistance lines no longer sit on top of each other.** The levels
  were derived from the high, low and close of the *last* bar, so on the SSE
  index a 24-point session produced seven lines inside 24 points. The window now
  starts at the last 20 bars and grows to 60 / 120 / 250 until its range reaches
  0.4% of the price, which separates R1, the pivot and S1 by 30–100 px on a
  1,000 px pane (a 1-minute chart settles on a whole session, a daily chart on a
  month).
- **Gap ranges are anchored at the band's top-left corner** instead of centred on
  the left edge, so the numbers no longer cover the candles that lead into the
  gap — East Money's placement.

### Changed (fork, round 7)

- Only the first resistance, the pivot and the first support are drawn (the
  "levels per side" control is gone): the extra levels added lines nobody read
  and made the pane busy. Labels read 第一压力 / 第一支撑 in Chinese and sit just
  above their line, like a pocket metal terminal.
- 4 new unit tests for the window (20-bar read, growth to 120, whole-series
  fallback, empty input); 352 in total.

### Fixed (fork, round 6)

- **The desktop build actually loads quotes.** Neither East Money's `push2*`
  hosts nor Tencent answer with CORS headers, so every request made by the
  webview was dropped before the body arrived ("Failed to fetch"). Requests now
  go through a new `kline_http_get` Tauri command (reqwest + rustls, no
  same-origin policy, 20 s timeout, http(s) only); a browser tab still uses
  `fetch`.
- **A dead quote CDN no longer means an empty chart.** If East Money fails the
  loader asks Tencent (`web.ifzq.gtimg.cn` daily/week/month, `ifzq.gtimg.cn`
  1/5/15/30/60-minute, unsupported counts merged locally, US tickers retried
  with the right exchange suffix), then the cached candles. The status bar says
  which source answered instead of hiding the switch.

### Changed (fork, round 6)

- **Settings → data source** shows whether the desktop network bridge is active;
  the custom-API template also goes through it, so a CORS-less endpoint works.
- `@tauri-apps/cli` is a dev dependency, so `npm run desktop:dev` works on a
  fresh clone instead of requiring a globally installed CLI.
- 38 new unit tests: transport selection and response shape, JSONP/JSON bodies,
  Tencent symbol/interval/time/row mapping, US suffix fallback, quote parsing,
  and the provider's eastmoney → tencent → cache contract.

### Changed (fork, round 5)

- **Gap bands match East Money.** No border, no badge: the price range is plain
  text written to the left of the band, and the band is exactly as tall as the
  gap (a 0.1 gap used to be inflated to 5 px).
- **Support / resistance uses pivot points.** P = (H+L+C)/3 from the last bar
  and the classic R1–R3 / S1–S3 levels, so the order is always
  R3 > R2 > R1 > P > S1 > S2 > S3. Labels are plain text centred on their own
  line and laid out strictly top to bottom, which removes the "压力 R2 above
  压力 R3" mix-up the swing clustering produced. No boxes, no borders.
- **Horizontal lines print their price on the line, at the left.** A new
  `priceAxisLabels` option on `DrawingManager` lets the host suppress the scale
  label; the workbench then draws the number as text on the line, so the right
  price scale is never covered.
- **Quote requests retry and fall back.** A reset connection ("Failed to fetch")
  is retried, then tried on the mirror hosts, and the last good candles for the
  symbol / period are kept in local storage so a failure shows the previous
  chart with a note instead of an empty pane.
- **Settings.** Close is an X in the top-right corner; the data-source row is
  readable in both themes; WebDAV has a 测试链接 button that reports success,
  authentication, CORS or an HTTP error next to the buttons.
- **Appearance.** 浅色 / 深色 / 跟随系统 repaints the chrome and every chart
  (background, grid, axes, crosshair); hover tooltips can be switched off.
- **Line style picker** shows a same-sized stroke sample right-aligned next to
  each name instead of a text-only dropdown.
- **Tool hints are fully localised** (幽灵线 / 路径 / 折线 showed English
  "clicks (min 2), double-click…" in the Chinese UI), and `t()` no longer eats
  placeholders it has no value for.

### Fixed (fork, round 4)

- **A filled gap now disappears.** Gap detection used to draw every jump and
  merely shorten its band, so gaps that price had already closed stayed on the
  chart forever. A gap is now dropped as soon as a later bar trades back across
  the whole band, the scan runs over the whole series (a fill outside the
  visible window still counts) and is cached per data change. Each price tag is
  printed level with its own band instead of being stacked away from it, so the
  number always belongs to the box next to it.
- **Oscillator legends no longer print two copies.** `clear()` only emptied the
  wrapper legend; the `.pane-legend` blocks appended to each pane element
  survived `removePane()`, so every period switch stacked another copy of the
  previous period's numbers on top of the live one (which read as "defaults
  overlapping real values"). The layer now owns and removes every legend node.
- **Watchlist quotes refresh every 5 s** instead of every 60 s, and a refresh
  repaints only the number cells, so the panel no longer rebuilds (or loses its
  scroll position) on every poll.
- **Watchlist panel**: groups fold from their header (caret + count), can be
  reordered with a long press and drag (收藏 stays pinned first), and the
  column scrolls with the wheel — `#watchlist` had no `min-height: 0`, so a
  flex child grew past the sidebar instead of scrolling. Deleting a row's × is
  always visible now.
- **Sidebar peek stays open.** Leaving the 6 px strip is not "leaving the
  panel" — the panel slides over it, which used to make it vanish the moment it
  appeared. Hover intent is now tracked by pointer position with a 620 ms
  grace period.
- **Prompts open next to their button** (新建分组, 重命名分组, 多通道线数量)
  instead of the middle of the screen, and their input no longer pops the
  browser's saved-name dropdown (`autocomplete="off"`).
- **Right-click on a drawing only offers 复制 / 删除.** 样式 moved to the
  selection bar's pencil; picking it from the menu used to clear the selection
  first, so the dialog opened on nothing.
- **分组右键菜单 says 移入 分组名** instead of 移入「分组名」.

### Fixed (fork, round 3)

- **Title bar shows the packaged app icon.** The `▤` glyph is replaced by
  `demo/public/app-icon.png` — the same artwork as the installer and window
  icon — and the page uses it as its favicon too.
- **Changing a drawing's colour / turning a channel's fill off now sticks.**
  The dialog is bound to the drawings it opened on instead of re-reading the
  selection later (a WebView focus change could empty it), colours are picked
  from an in-app swatch palette plus a hex field instead of the OS colour
  dialog, the 填充颜色 / 透明度 rows grey out while 填充通道 is off, and 应用
  saves the workspace explicitly.
- **Oscillator legends no longer overlap.** Each legend item is `flex: 0 0
  auto`, so a narrow pane wraps whole items to the next line instead of
  squeezing `DEA -55.06 MACD 112.94` on top of each other.
- **Support / resistance prices moved to the left edge.** The price lines no
  longer carry axis labels (they covered the price scale); their labels are
  now stacked tags inside the pane, on the left.
- **全屏 button removed** from the top bar (right of 收盘价线).
- **周期同步 really turns off.** Turning it off writes the on-screen lines to
  the current period only and deletes the shared bucket, and the pane no
  longer falls back to a symbol-only bucket when loading. Turning it on keeps
  the per-period buckets intact so turning it off again is not destructive.
  Legacy symbol-only snapshots are still migrated to every preset period.
- **Watchlist panel.** 指数组合 is now **收藏** and only holds starred symbols
  (no ＋ button there); rows show today's change amount and percent in red /
  green, put the star left of the delete button, and a **right-click menu**
  replaces the browser's own menu with 移入「分组」/ 标星 / 删除. The panel is
  a little wider (248px).
- **连续画线 sits between 删除 and 周期同步** in the drawing rail.

### Changed (fork)

- **Desktop shell moved from Electron to Tauri 2.** The repository is now
  **KLineStudio / K线工坊**. `src-tauri/` owns a frameless 1440×900 window, a
  single-instance lock and the bundles; the page keeps its self-drawn title
  bar and reaches the shell through `window.__TAURI__.core.invoke`, with the
  Electron preload still supported as a fallback.
- Release workflow builds **six** targets — Windows, macOS and Linux on x64
  and arm64. Windows 32-bit, Linux `armv7l` and macOS `universal` are gone;
  macOS x64 is cross-compiled on the arm64 runner.
- The style dialog previews live and has **恢复默认 / 取消 / 应用**: 取消 puts
  the original style back, 应用 keeps it.

### Added (fork)

- Every oscillator gets **its own pane** (`chart.addPane()`), with the candles
  alone when no indicator is on. Each pane's top-left legend shows the
  indicator name *and its parameters* (`MACD(12,26,9)`, `KDJ(9,3,3)`, …) plus
  the value at the hovered bar, updated as the crosshair moves.
- Indicator names learned from the live source are cached in
  `lwcd.symbols`, so watchlists and panes keep showing 名称 + 代码 after a
  restart; a bare code triggers a one-off lookup.
- In-app text/confirm dialogs (`demo/dialog.ts`). `window.prompt` does not
  exist in Electron and is unavailable in Tauri's WebView, which is why
  新建分组 and 多通道数 did nothing in the desktop build.

- Sidebar groups are back: the built-in **指数组合** starts with 上证指数 /
  深证成指 / 创业板指, and **＋** in the sidebar header creates more groups.
  Every group header has ＋ (add the chart's symbol), ✎ rename and × delete;
  the star on a chart toggles membership of 指数组合.
- **Period sync** button in the drawing rail (right under delete), off by
  default: off, every period keeps its own lines; on, one set of lines is
  shared by every period of the same symbol. Saved with the workspace.
- Settings is a two-column dialog: 常规 / 快捷键 / 数据源 / WebDAV / 关于 on the
  left, the matching fields on the right. The shortcuts tab lists every
  drawing key and switches them on or off **without reloading the page**
  (`DrawingManager.setKeyboard`).
- The whole workspace (panes, drawings, indicators, groups, data source,
  switches) autosaves to `localStorage` and is restored on the next start,
  including in the desktop app, whose loopback port is now fixed so the
  storage origin stays the same.
- Indicator legend at the chart's top-left: names plus the value at the
  crosshair bar for MA / BOLL / EXPMA / SAR / VOL / MACD / KDJ / RSI / BIAS /
  CCI / DMI / OBV / WR / PSY. Volume is the real East Money volume (`f56`),
  not a synthetic series.
- Gaps are drawn as light grey-white dashed bands over the gap, extending to
  where price fills them, each labelled with its price range.
- Real data column `volume` in the East Money and custom-API candles.

### Fixed (fork)

- The empty selection bar no longer leaves a dark blob on the canvas:
  `.selbar { display:flex }` used to defeat the `hidden` attribute. The bar is
  shown only while a line is actually selected and disappears on a click on
  empty space, a period/symbol change or a data reload.
- Right-click on empty space cancels a pending placement and disarms the
  tool instead of opening an empty menu.
- Each pane header now carries the full symbol name + star next to its close
  button, and the duplicated "000001 · 1日" label is gone; the symbol picker
  shows the code only.
- The desktop window is frameless with a self-drawn title bar and no native
  File / Edit / View menu.
- A second launch focuses the running window instead of starting a rival
  instance that would grab another port and therefore another storage origin.
- **重置工作区** really resets now: it clears every `lwcd.*` key (not just the
  workspace) and the unload save is suppressed during the reload, so the old
  panes, drawings and switches no longer come back from memory.
- Channel colour and fill finally obey the dialog: `sceneParallelChannel` /
  `sceneMultiChannel` painted the background unconditionally, and the factory
  `levels[].color` shadowed `style.color`, so a channel stayed blue and kept
  its fill no matter what was picked. Fill now honours `fillBackground`, and
  the drawing colour wins over the factory level colours.
- **周期同步** keeps the drawings when it is switched off: the shared list is
  copied into every period bucket instead of only the period on screen, and
  turning it on merges the per-period buckets, so lines no longer vanish after
  a timeframe change.
- The crosshair uses `CrosshairMode.Normal`, so its centre follows the pointer
  instead of snapping to the nearest bar's open/high/low/close.
- The 周期同步 rail icon is redrawn (two chasing arrows around a centre dot).

### Added

- `DrawingManager.setKeyboard(on)`: attach / detach the window key listener at
  runtime, so a host can offer a shortcuts switch without a page reload.

### Added (fork, earlier)

- The three A-share indices are the only built-in symbols (`demo/symbols.ts`):
  上证指数 (1.000001), 深证成指 (0.399001), 创业板指 (0.399006), with full
  zh/en names shown at each chart's top-right beside a star button. The symbol
  selector and the pane header also show names, not bare codes.
- Aggregated search: one query over the whole East Money source (JSONP
  suggestions) instead of clicking a market/board tab first; the market tabs
  and all stock-list browser code were removed.
- The watchlist is now a single "指数组合" of starred symbols. Old demo picks
  (SPY, AAPL, BTCUSD ...) are dropped when saved settings are read.

- Real market data only (`demo/eastmoney.ts`, `demo/provider.ts`): the free
  East Money public API (no key, also used by open-source clients) resolves
  A shares, Hong Kong, US stocks and Chinese futures down to 1-minute bars
  via aggregated JSONP name/code suggestions.
  The bundled demo CSV, simulated candles and `demo` provider were removed;
  price scales autoscale from each symbol's own real candles.
- Top-bar **Close line** switch shows the last close price line and label on
  every pane; off by default and saved in snapshots / local preferences.

### Fixed (fork)

- The drawing selection bar no longer appears just because a tool placed a
  line. `DrawingManager` gained `selectAfterPlacement` (default `true` for
  library compatibility); the demo sets it to `false` and clears the selection
  when a drawing tool is armed. An explicit click still selects the line.
- A near miss no longer opens the toolbar: `mouseHitTolerance` narrows the
  mouse hit slop (demo: 2 px); clicking outside the chart clears any stale
  selection from every pane. The toolbar now follows the line's selected state
  alone: deleting or hiding the line, switching symbol or switching pane all
  clear it. The right-click menu keeps Copy and Delete, with Delete in bright red.

- Workbench symbol search: live East Money names and market prefixes, recent
  picks, star-to-favourite and add-to-group from the result row
  (`demo/symbols.ts`). The old hard-coded catalogue is gone.
- Drawing label localisation: the demo supplies a `formatLabel` hook so pattern
  names (`Left Shoulder` / `Head` / `Right Shoulder`), status words, stats
  wording and text-tool placeholders follow the UI language on every pane and
  after a live language switch (`demo/labels.ts`).
- Pane headers show `symbol · period` (with the pane number in the tooltip)
  instead of a misleading default pane name.

- Demo chart workbench: East Money style period switcher (24 presets plus
  custom period), multiple symbol panes with an independent active chart,
  inverted K-line (price-scale mirror), 1–3 recent gap boxes, hover/click tool
  explanations, zh/en UI with system-language default, workspace JSON
  import/export and WebDAV sync. `tsconfig.demo.json` type-checks the demo.
- Workbench pro features: watchlist groups (create/rename/delete groups and
  symbols; clicking a symbol loads its chart into the active pane), configurable
  MA/VOL/MACD/KDJ/RSI with editable periods, automatic support/resistance price
  lines, none/forward/backward price adjustment with hover explanations,
  fullscreen button, and API-template data source (`demo/provider.ts`).
  Workspace snapshots are version 2 and carry watchlists and data-source config
  (version 1 snapshots still import). All controls, titles, tool names, group
  names and hints follow the system language; emoji and image insertion were
  removed from the workbench toolbar.
- Workbench UI follow-up: drawings are stored per symbol (`drawingsBySymbol` in
  snapshots); volume/MACD/KDJ/RSI occupy dedicated bottom bands instead of
  overlapping the candles; support/resistance shows up to three levels per side
  with nearest high/low fallback. The top bar keeps only common controls —
  language, data source, WebDAV, import/export, GitHub, contact and keyboard
  options moved into Settings. The watchlist can be collapsed and revealed by
  hovering the left edge. Every pane can be closed; clicking a watchlist symbol
  then opens a default pane. The multi-channel count is entered when the tool
  is selected instead of in the top bar.
- `multi-channel` tool: N equal-width channels drawn as N+1 parallel lines
  (`style.channelCount`, default 2 → three lines). Reuses the parallel channel's
  3-click placement and 6 drag anchors (endpoints set direction, middle handle
  sets channel width, lower edge moves the whole channel); hit tests see every
  line. The demo asks for N when the tool is selected and injects it through
  the standard `setDefaultStyleOverride` hook before placement.
- Drawing/style workbench: every selected drawing can be restyled (colour, line
  style, width) from the selection bar or the right-click menu; channel tools
  (parallel/multi/disjoint/fib) also expose fill, background colour,
  transparency and, for multi-channel, N. The indicator manager now covers 14
  indicators with per-indicator parameters and up to eight independently
  enabled MA lines. Import/export, language and the keyboard-shortcut switch
  were moved to the top bar.

### Search and localisation fixes

- Search panel stays open when starring a result or choosing a group; Escape
  closes the group picker; the group picker scrolls when many groups exist.
- Recent-symbol persistence no longer throws when browser storage is blocked.

### Fixed

- Multi-channel rendering now inherits colour/width/dash from the drawing style
  instead of hard-coded factory levels, so restyling actually changes the lines.
- Indicator fixes: flat markets report RSI 50 instead of 100; DMI's ADX starts
  at the first valid bar instead of being diluted by leading zeroes; an empty
  data set restores the main price scale; null snapshot parameters fall back to
  defaults; hidden levels keep their factory colour when restyling.
- Level, grid and box tools (#40): a mouse press inside them no longer always grabs the drawing.
  These tools hit-tested their whole bounding box as the body, so the chart could not be dragged
  between their lines, the fill switches had no effect on hits, and the box hid the lines of the
  drawings under it.
  - Fib retracement, trend-based fib extension, fib circles, Gann box, Gann square and Gann square
    fixed (like the fib channel): the drawn level, grid, fan and arc lines and the fib trend line
    are the body; the gaps are a background hit while the fill is on (Gann box: the price-level
    bands with Background, the time-level bands with the vertical fill), else nothing. A mouse press
    between the lines pans the chart, selected or not.
  - Price range, date range, date and price range, long and short position (like the rectangle):
    the drawn lines (price / time lines, distance lines, the border when drawn, entry / target /
    stop lines) are the body; the box is a background hit, the body while selected. The ranges'
    box hits only while filled; the position zones are always filled.
  - Fib retracement and extension levels past the anchors (1.618 and up) and fib circle rings past
    ratio 1 are now grabbable: they were outside the old box. The date range box follows
    `extendTop` / `extendBottom`.
  - Touch: a touch in a gap still grabs the drawing while the fill is on; with the fill off it no
    longer does, and a line under the drawing now wins the touch (#30).

## 0.11.1 (19/11/2026)

### Added

- Touch tap duration (#39): `DrawingManager` option `tapMaxDuration` (ms, default 240, the
  lightweight-charts long tap). A touch or pen press on an unselected drawing selects it only when it
  lifts within that time, so a long press (a host's context menu) no longer selects as well.
  `Infinity` restores the 0.11.0 behaviour.
- Second finger (#39): `DrawingManager` option `secondFingerPinch` (default false). A second finger
  still cancels an unfinished touch placement, but the chart now stays held (no pan, no pinch) until
  every finger has lifted, so the pinch that cancelled no longer zooms the chart. A second finger
  during a drag also keeps the chart held past the first lift. `true` gives the chart pan and pinch
  back at once (0.11.0).

### Changed

- `gestureEnd` (#39) also fires when a placement is dropped without a drawing: by a second finger, by
  Escape on pending points, or by a touch press of a placement that the browser cancels or that lifts
  outside the pane, when no point is left pending.

### Documentation

- `touchHitTolerance` (#39) is the whole slop on each side of a stroke, not an amount added to the
  6 px mouse slop: 16 hits within 16 px (a 32 px band), 22 gives the 44 px touch target of the
  platform guidelines.

## 0.11.0 (19/11/2026)

### Added

- Touch hit tolerance (#33): `DrawingManager` option `touchHitTolerance` (px, e.g. 16; also
  `setTouchHitTolerance()`) widens hit testing for touch and pen presses only: handles, strokes,
  text boxes, markers and table edges grow by the difference over the 6 px mouse slop. The drawing
  that the mouse slop hits still wins over one only the wide slop reaches. Off by default; the mouse
  is unchanged. `hitTestKind` takes the slop as an optional last argument for hosts that hit-test
  themselves.

### Changed

- Touch and pen, selection (#35): a press on an unselected drawing no longer holds the chart. A
  swipe that starts on it pans the chart; a tap (released within 10 px of the press)
  selects it at the release. A selected drawing and its handles still drag at once. Mouse unchanged.
- Touch and pen, placement (#37): the first point of a multi-point tool still lands at the press;
  later points and one-point tools (text included) follow the finger and are placed where it lifts
  (pointercancel places nothing). A second finger cancels the unfinished drawing, the pending points
  or the brush stroke, gives the chart its pinch back and keeps the tool armed. Mouse unchanged.
- Handles: a press within range of several anchors grabs the nearest one, not the first in index
  order (a short line's far end, a small rectangle's edge midpoint, a brush's end).

## 0.10.1 (16/11/2026)

### Fixed

- Selected rectangle, circle and ellipse (#32): the fill of the selected shape is its body
  (`{ hit: "body" }`), so a mouse press inside it keeps the selection and drags it, and a right-click
  there is the drawing's. Unselected, the fill still lets a mouse press through to the chart (#31).
  The other filled tools keep a background-only fill.

## 0.10.0 (16/11/2026)

### Changed

- Filled areas, mouse (#31): the `DrawingManager` ignores a mouse or pen press on a fill (no hover,
  selection, drag or double-click), so a drag inside a filled rectangle, circle, channel or pattern
  pans the chart; the outline, text and handles select and move the drawing. A touch on a fill still counts as the drawing's body. `pickTopmostHit(items, test,
  { fills: false })` drops the fill hits for hosts that hit-test themselves (the default keeps them).
- Filled areas (#30): a press inside a fill is a background hit (`{ hit: "body", background: true }`, TV
  MOVEPOINT_BACKGROUND). It ranks below the handles, strokes and text of every drawing, so a filled
  rectangle on top no longer hides the trend line under it; `pickTopmostHit(items, test)` (exported)
  applies that order for hosts that hit-test themselves. Background hits: rectangle, circle, ellipse,
  triangle, rotated rectangle, sector, parallel channel, pitchforks, fib channel, closed polyline,
  XABCD / cypher / triangle pattern fills.

### Fixed

- Rectangle, circle, ellipse, triangle, rotated rectangle, sector and the XABCD / cypher / triangle
  pattern fills (#30): with Background off the interior no longer hits (a press passes through to the
  chart); the border still hits. The outline of these shapes now hits with the stroke tolerance.

## 0.9.0 (10/11/2026)

### Added

- `setNumberFormat({ formatNumber, formatPercent, formatVolume })` (#29): a host number format for
  every number the drawings draw (ruler and range stats, position and forecast labels, price notes
  and labels, channel / fib / Gann prices, coefficients, pattern ratios, Pearson's r, volumes), so a
  host can write "1 234,56", "−5,81%", "103,47 M". `setNumberFormat(undefined)` restores the English
  text; `getNumberFormat()`, `ENGLISH_NUMBER_FORMAT` and the `NumberFormat` type are exported.
  Without a format nothing changes (tests pin the English text).

## 0.8.0 (09/11/2026)

### Added

- `formatLabel` label `caption` (#26): the fixed words the scenes draw reach the hook before they are measured:
  the head and shoulders point names (`Left Shoulder`, `Head`, `Right Shoulder`), the position forecast's
  `SUCCESS` / `FAILURE` banner and the faint placeholder of an empty text drawing (`Add text`, `Note`, …).
  The text-tool layouts (`textToolLayout`, `noteLayout`, `pinLayout`, `commentLayout`, `calloutLayout`,
  `toolText`, `annText`) and scenes (`sceneTextTool`, `scenePin`, `sceneTextNote`, `sceneComment`,
  `sceneCallout`, `sceneHeadAndShoulders`, `sceneLabeledPolyline`) take an optional last `coords` argument for
  it; hit tests pass theirs, so a translated placeholder is hit where it is drawn. Without a hook nothing changes.

## 0.7.0 (08/11/2026)

### Added

- `keyboard` option (`DrawingManagerOptions`): `false` adds no window key listener, so Delete / Backspace / Escape never change drawings or the selection (hosts with their own key policy).
- `DrawingManager.cancelPending()`: cancels a half-placed drawing and its preview, keeps the armed tool (a host calls it when another tool or the cursor is chosen mid-placement).
- `formatLabel` option (`DrawingManagerOptions`, also `Coords.formatLabel`):
  host text for every on-canvas label (field names, numbers, dates) with raw
  values; `DrawingLabel` / `LabelFormatter` types exported. Without it the
  labels are unchanged.
- `DrawingManager.setFormatLabel(fn)` swaps the label hook after construction and
  repaints (live language switch); `setFormatLabel(undefined)` restores the defaults.
- Every label the `formatLabel` hook receives carries `kind` (the drawing's tool)
  and `drawingId` (`"__preview__"` while placing), so a host can tell which drawing
  a label belongs to. `LabelContext` type exported.
- `formatLabel` row-level label `stats-row` for each stats-box row of the trend-line family
  and the range tools (`text` = library join, `row`, `parts` = the piece labels); return
  `undefined` to keep the join. Position and forecast labels already carry all raw values and
  stay one label (rule and table in the code API reference).
- `magnetSource` option: the host supplies the magnet candidates (`{ time, values }` or
  `null`) for the cursor's time instead of the series OHLC. A host with several panes
  feeds one time grid through `bars` but needs per-pane candidates (for example an
  indicator line value). The point takes the returned bar time and the exact price;
  `null`, an empty list or a throwing source means no snap.
- `dragToPlace` option: press places point 1 and release places point 2 of a tool with two
  or more fixed points; a movement under 3 px is a click, so click-click still works.
  Default `false` keeps the current placement. With `keyboard: false`, Shift / Ctrl / Cmd
  are read from the drag's pointer events (the release included).
- `clampToPane` option: with a point pending, a press outside the pane is accepted and lands
  on the nearest pane edge (as in TradingView). The pointer of a handle or body drag, a
  `dragToPlace` release and the placement preview are kept inside the pane; a body drag can
  still move the drawing's other anchors past the edge. Default `false` keeps the current
  behaviour (outside presses are ignored).
- `interactive` option and `setInteractive(on)`: a view-only manager paints its drawings
  but takes no pointer input (no placement, selection, drag, hover, double-click) and no
  key action (Escape, Delete / Backspace), and stops no event, so the chart pans and zooms
  over them. `setInteractive(false)` also clears the selection and a half-placed drawing.
  Useful for a read-only or phone view and for a host with several managers where only
  one is armed.

### Fixed

- With `keyboard: false`, Shift and Ctrl / Cmd are read from the pointer events (`shiftKey`, `ctrlKey` / `metaKey`) of every handled `pointerdown` / `pointermove`, so angle snap, axis lock and the magnet inversion still work; the placement preview follows the modifiers of the latest `pointermove`. With `keyboard: true` or omitted, only key presses drive them, exactly as in 0.6.3.
- Touch: a held gesture (drawing drag, placement, brush) ended by `pointercancel`
  left the chart's pan / zoom off and stopped the drag; it now releases on cancel,
  keeps `touchmove` for the drag, and a second finger no longer places points.
- A time inside the still-open last bar (e.g. a 1 minute point seen on the daily chart
  of the same day) was drawn part-way into the future instead of on that bar. Without
  a host calendar, times after the last bar now sit on whole future bars, and an x in
  the future gives the open time of its nearest future bar.
  Future points saved by earlier versions at a fraction of a bar now sit on the whole bar
  that holds them (up to one bar to the left).
- A manager on a series whose pane was added in the same frame threw `Value is undefined`
  from `chart.paneSize()` during the primitive's view update (the pane is in the chart model
  before its widget exists), which broke the host's series / pane update. The pane is now
  treated as empty until it has a size.

## 0.6.3 (02/11/2026)

### Added

- Agent guide for coding agents: `skills/lightweight-charts-drawing/` (SKILL.md,
  references, examples tested in CI) and `AGENTS.md`, shipped in the package (#7).

## 0.6.2 (15/10/2026)

### Changed

- Drawing points are on whole bars, as in the reference app: a time between
  two bars (a point drawn on another interval, a time in a gap between
  sessions) is drawn on the bar that holds it, the last bar opening at or
  before it (`timeToX`, `timeToBarIndex`, `timeToXFallback`); it was
  interpolated between the two bars. The stored time is kept, so the point
  comes back to its own bar on its own interval.
- Drags follow the reference line tool rules: a point that stays on its bar
  keeps its stored time (price-only anchor drags and body moves), a point
  moved to another bar takes that bar's open time (`applyDrag`,
  `translateDrawing`).

### Added

- `FutureAxis.pastSlots` / `pastTime` (optional): bars before the first
  loaded bar on the host's trading calendar (whole bars both ways); without
  them, calendar time with the median bar interval as before.
- `FutureAxis.timeKey` (optional): where a time sits when the bar that holds
  it is looked for (a host maps a daily bar time to its session open).
- `FutureAxis` exported from the package entry.
- Unit tests (`npm test`, vitest).

## 0.6.1 (15/10/2026)

### Added

- `makeCoords(..., getFuture)` (optional 6th argument, `FutureAxis`): bars
  after the last bar on the symbol's trading calendar, given by the host
  (`slots(time, lastTime)`, `time(k, lastTime)`). With it a point placed after
  the last bar takes the open time of its nearest future bar, a future time is
  drawn on the future bar that holds it (`timeToX`, `xToTime`,
  `timeToBarIndex`, `barIndexToTime`, `timeToXFallback`). Without it, calendar
  time with the median bar interval as before.

## 0.6.0 (13/10/2026)

### Added

- `Coords.lowerTimeframe` (optional): bars of the chart symbol on a lower
  timeframe (`bars(resolution, from)`, `barEnd(time)`, `seconds`). The fixed
  range and anchored volume profiles are built from them (timeframe by the
  span of the range: the first of 1, 5, 15, 30, 60, 240 minutes or 1 day
  giving fewer than 5000 bars) and fall back to the chart bars without it.
- Core `kinds/vbp-engine`: the volume profile engine (rows, allocation,
  direction, POC, value area, lower-timeframe choice) shared with the
  OpenTrader profile studies.

### Changed

- Volume profiles follow the reference rules: high / low rounded to the tick,
  "Number Of Rows" picks the ticks per row whose row count is closest to the
  input (rows may pass the high), "Ticks Per Row" rows sit on multiples of the
  row size, a doji's direction comes from the previous close, the value area
  adds the larger neighbour row only while it fits in the value area volume,
  and the POC of equal rows is the one closest to the middle.

## 0.5.1 (08/10/2026)

### Added

- Core `vwapLast(drawing, bars)` (`src/core/kinds/data-series`): the anchored
  VWAP and its deviation at the last bar of any bars of the symbol, not only
  a chart's. `vwapLastValue` is unchanged.

## 0.5.0 (08/10/2026)

### Added

- `DrawingManager.setHidden(id, hidden)`: hide / show one drawing without
  removing it (the drawing's `hidden` flag, saved with it).
- `DrawingManager.setDrawingsVisible(visible)` / `drawingsVisible()` and the
  `visibility` event: hide / show every drawing at once (TradingView "Hide
  all drawings"). Not saved, the drawings are untouched. Hiding disarms the
  tool; arming a tool shows the drawings again.
- Demo: hide all button, hide button in the selection bar.

### Fixed

- A drawing that stops being shown (`hidden`, per-interval visibility) leaves
  the selection and the hover: Delete could remove a drawing that was not
  drawn.

## 0.4.0 (02/10/2026)

### Added

- `fibLevelAt` is exported from the package entry.

### Changed

- `VERSION` is read from `package.json` at build time (vite `define`), so it
  cannot stay behind the package version again.

## 0.3.0 (02/10/2026)

### Added

- `fibLevelAt(d, pts, cursor, w, coords)` (`src/core/scene/fib.ts`): the fib
  retracement / trend-based extension level line under the cursor (within
  6 px): its index in the level list, y, x-range and level text x. For hosts
  that edit a level's text on the chart. Not exported from the package entry.

### Changed

- Anchored VWAP: an unset `fillBackground` draws the band #1 fill (TradingView
  factory: on, transparency 95). Before, only `fillBackground: true` drew it.
- Triangle pattern, head and shoulders: an unset `transparency` is the factory
  85 (was 80), and transparency 100 draws no fill (was a 0.15 opacity
  fallback).

### Fixed

- `VERSION` matches the package version (it stayed at 0.2.4 in 0.2.5).

## 0.2.5 (01/10/2026)

### Added

- Volume profiles (fixed range, anchored): `DrawingStyle.vp`
  (`VolumeProfileStyle`) with the study settings: rows layout (number of
  rows / ticks per row) and row size, volume (Up/Down, Total, Delta), value
  area volume, extend right (fixed range), histogram visibility, row values,
  width (% of the box), placement, up / down and value area colours, VAH /
  VAL / POC lines, developing POC and VA lines, histogram box colour.
  Defaults: `volumeProfileDefaults(kind)`, merged settings:
  `volumeProfileStyle(kind, style)`.

### Changed

- Pitchfan: each level is drawn with its own width and line style.
- Info line: `extendLeft` / `extendRight` continue the line to the pane edges.
- Highlighter: drawn at its width (no 12 px minimum).

## 0.2.4 (01/10/2026)

### Added

- `Drawing.owner` / `NewDrawing.owner`: id of the study whose pane the drawing
  lives in (absent = the main series pane). For hosts with several panes.
- `magnetSnap(dp, coords, mode, snapToIndicators, ohlc = true)`: `ohlc = false`
  snaps only to the indicator values (a pane without the main series).

### Changed

- Vertical line: factory `extendLine: true` (the line runs through every pane).

## 0.2.3 (01/10/2026)

### Changed

- The drawing core folder is `src/core` (was `src/tv`). Internal only: the
  package entry and its exports are unchanged.

### Fixed

- Long / short position: the stop and target handles are hit where they are
  drawn (entry x). The hit test used the middle of the box, so dragging a
  drawn stop or target square moved the whole drawing.

## 0.2.2 (28/09/2026)

### Changed

- Shift gestures follow TradingView Desktop 3.4.1 (new `tv/interact/shift.ts`):
  - 45° snap = TV `snapPoint45Degree`: horizontal keeps the bar and takes
    the reference price, vertical keeps the price and takes the reference
    bar, a diagonal is rounded to a whole bar.
  - New Shift rules: arrow marker, fib circles, fib speed resistance fan,
    price note, note, rotated rectangle (45°); parallel channel, flat
    top/bottom, disjoint channel (2nd point / anchor 1 only); ellipse (circle,
    finished after 2 clicks); rectangle (square rounded to a bar, the preview
    too, and the middle anchors); Gann box (fixed increments, was a square);
    Gann square anchor drag (keeps the price-per-bar ratio).
  - Shift + body drag moves only horizontally or vertically (past 10 px).
  - Removed Shift rules TV does not have: pitchfork family, pitchfan,
    triangle, trend-based fib extension (45°), bar pattern and fixed range
    volume profile (square).
  - Runtime magnet: Shift turns it off only after the first point or while
    dragging an anchor.
  - Ellipse anchor 0 / 1 drag keeps the minor radius (TV).

## 0.2.1 (26/09/2026)

### Fixed

- `DrawingManager.on(...)`: the first call in a TypeScript file failed with
  TS2590 ("Expression produces a union type that is too complex to
  represent"), also with the published 0.2.0 types. `on` now has one
  overload per event.
- Pin: a press on its anchor (the marker tip) missed about half of the time
  (the tip is on the edge of the marker box). The anchor is now hit first,
  as for the comment and note tools.

### Demo

- TradingView-style left toolbar with the tools under TradingView's groups
  and sections (generated with docs/TOOLS.md by `docs/tools_md.py`), an
  emoji group for the font icon, magnet (weak / strong), keep drawing and
  remove all; a selection bar (Anchor drawing, remove); an inline editor for
  text tools and table cells; export / import as JSON files (the export
  wrote to localStorage before); no event log panel.

## 0.2.0 (26/09/2026)

A new library built on a shared drawing core (`src/tv`) that is also used by
[OpenTrader](https://github.com/deepentropy/opentrader), with a canvas
runtime (`src/runtime`). Breaking: the 0.1 API is removed.

### Breaking changes

- The 0.1 runtime is removed: `Drawing` and every tool class (`TrendLine`,
  `FibRetracement`, …) with their pane views, the 0.1 `DrawingManager`
  (`attach`, `addDrawing`, `selectDrawing`, …), `InteractionHandler`,
  `ToolRegistry` / `getToolRegistry` / `TOOL_DEFINITIONS`, the geometry and
  canvas helpers, `PreviewRenderer`.
- New drawing model: a drawing is plain data `{ id, kind, points: [{ time,
  price }], style, … }` (types `Drawing`, `NewDrawing`, `DrawingStyle`) with
  TradingView field names and factory defaults. The 0.1 JSON format
  (`{ type, anchors, style: { lineColor, … }, options }`) is not read by
  `importJSON`.
- Tool names follow TradingView / OpenTrader:

  | 0.1 | 0.2 |
  |---|---|
  | fib-extension | trend-based-fib-extension |
  | fib-time-extension | trend-based-fib-time |
  | fib-arcs | fib-speed-resistance-arcs |
  | fib-speed-fan | fib-speed-resistance-fan |
  | forecast | position-forecast |
  | andrews-pitchfork | pitchfork |
  | date-price-range | date-and-price-range |
  | bars-pattern | bar-pattern |
  | text-annotation | text |
  | projection | sector |

- `anchored-text` is removed. TradingView has retired its Anchored text tool
  in favour of the Text tool with "Anchor drawing" on
  (`toggleAnchored`).
- `fancy-canvas` is no longer a dependency (types only, at build time).

### New

- `DrawingManager(chart, series, options)`: one series primitive draws every
  drawing, the placement preview, the anchors (TradingView style) and the
  drawings' price / time axis labels.
  - Placement by TradingView's rules: clicks, 1-click tools, press-drag for
    brush / highlighter, polyline / path / ghost feed finished by a
    double-click or a click on the last point, the data TradingView computes
    at placement (position levels, bar-pattern snapshot, ghost-feed seed,
    curve controls, trend angle, Gann square), text tools ask the host for
    an editor (`textEdit` event).
  - Hover, multi-select (Ctrl / Cmd), anchor / body / group drags with each
    tool's anchor rules, Ctrl + drag clone, magnet (weak / strong, Shift /
    Ctrl modifiers), Shift 45° / square constraints, Escape / Delete, z-order,
    per-interval visibility, locked drawings, cursors.
  - "Anchor drawing" for Text, Pin and Table (`toggleAnchored`).
  - Table cell editing (`tableEdit` event, `setTableCellText`, `tableOp`),
    images (`addImage` + the image cache hooks).
  - JSON export / import of the drawing model (`exportJSON`, `importJSON`
    with schema check and point-model migration).
- 86 tools with TradingView factory defaults, labels and hit tests
  ([docs/TOOLS.md](docs/TOOLS.md)): lines, channels, pitchforks, Fibonacci
  and Gann tools, chart patterns, Elliott waves, cycles, forecasting and
  measuring tools (positions, ranges, forecast, bar pattern, ghost feed),
  volume-based tools (anchored VWAP, fixed range / anchored volume
  profile), shapes, text and notes, table, image, font icon.
- For hosts that draw their own way: `sceneOf` (renderer-neutral scene of a
  drawing), `drawScene` (canvas), `hitTestKind`, `drawingAxisLabels`,
  `finishPlacement` / `applyDrag` (interaction rules), `makeCoords` (chart ↔
  price / time bridge), `parseDrawings` / `migrateDrawing`.
- The package imports nothing from lightweight-charts at run time (types
  only), so a host keeps a single lightweight-charts copy.

### Notes

- The volume-based tools need bars with a volume: pass them with the
  `bars` option (series data usually has none).
- Checks behind this release: the renderers
  match OpenTrader's on 430 golden fixtures, the canvas renderer matches the
  SVG output on 774 fixtures (0.05 % of drawn pixels differ, text
  anti-aliasing), and all 86 tools pass a real-mouse survey (place, select,
  anchor drag, body drag, delete) in the demo.

## 0.1.1 (26/02/2026)

- Description without "professional"; screenshots and the outdated
  changelog removed from the README and docs.

## 0.1.0

- First release: tool classes with canvas pane views, `DrawingManager`,
  tool registry, demo on GitHub Pages.
