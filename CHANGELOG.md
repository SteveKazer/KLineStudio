# Changelog

> 变更记录只覆盖本 fork（KLineStudio / K线工坊）的改动；上游
> lightweight-charts-drawing 的历史见原仓库。**自 1.1.4 起条目中英双语。**
> Entries cover this fork only; the upstream history lives in the original
> repository. **Bilingual zh/en from 1.1.4 on.**

## 1.1.6

### Added

- **K 线文件导入/导出。** 设置 → 数据新增导入与导出：CSV/TSV/xlsx/JSON，列头按
  日期/开/高/低/收/量（或英文）名称匹配，否则按东财顺序解析；导入行与本地 K 线库
  合并（新数据覆盖重叠时间戳），当前品种的全部历史（含导入）一键导出 CSV。
  数据源再怎么缩短都无所谓——导入一次就永久留在本地。
  **K-line file import/export** in 设置 → 数据. CSV/TSV/xlsx/JSON merge into the
  local store (fetched bars never overwrite older local-only bars), and the
  current symbol's full history exports to CSV in one click.
- **自选导入。** 侧栏头部新增 ⇩ 按钮：东财客户端导出的 xlsx/csv（有 代码 或
  名称 列即可）自动匹配——代码优先（沪/深/港规则直解），名称兜底走搜索，
  结果进一个以文件名命名的新分组，未识别的行在状态栏汇报。
  **Watchlist import** from an east-money exported xlsx/csv via the sidebar
  ⇩ button: codes first (SH/SZ/HK rules), names via search fallback; matches
  land in a new group named after the file.
- **设置里显示数据存储路径。** 便携版数据随 exe 走（`exe目录\data`，首次运行
  自动迁移旧数据），安装版显示实际目录。**The data folder is shown in
  Settings → 数据**; the portable build now keeps its data next to the exe
  (one-time migration from the old location on first run).

### Fixed

- **自选价格列固定两位小数并右对齐。** **Watchlist prices keep two decimals,
  right-aligned as a column.**
- **自选悬浮提示显示品种全称。** "打开 1.000888 的 K 线" → "打开 上证指数
  (000001) 的 K 线"。**Row tooltips print 名称 (代码)** instead of the raw
  secid.
- **单窗口不再显示蓝色描边。** 蓝框只用于多窗口时区分当前窗格。
  **The accent border only shows with two or more panes** — its job is to
  distinguish the active pane, pointless with a single one.

## 1.1.5

### Fixed

- **K 线数据不再丢失。** 根因有三：数据源统一截断到最后 2000 根；东财 CDN
  被重置时静默切到腾讯（日K只有 640 根，约两年半）；本地兜底缓存只留 400 根。
  现在日K及以上周期保留数据源返回的全部历史，并新增持久化 K 线库
  （`lwcd.klines.v1`，按 品种/周期/复权 单独保存）：每次成功加载都与本地
  合并（新数据覆盖重叠时间戳，本地独有老数据保留）——腾讯短表或断网都不再
  让图变短、画线作废。**K-line history no longer shrinks.** Sources used to
  be capped at 2000 bars, the Tencent fallback carries only 640 daily bars,
  and the offline cache kept 400. Daily-and-above now keeps the full history,
  merged into a persistent per-symbol store (`lwcd.klines.v1`, keyed by
  symbol/period/adjust): fetched bars overwrite overlapping stamps, local-only
  older bars survive, so a short answer or a dead CDN can never truncate the
  chart again.
- **指标设置对话框右上角补了关闭 ✕。** **The indicator settings dialog has
  a close ✕ in its top-right corner.**

### Changed

- **均线参数双列布局。** 左列 MA1–4、右列 MA5–8，对话框不再被竖排八行拉长。
  **MA parameters flow in two columns** (MA1–4 left, MA5–8 right).
- **周期条移入窗格头部。** 摆在品种切换右侧，年线后新增"自定义"按钮展开
  自定义输入行。**The period strip sits inside the pane header**, right of
  the symbol switcher, with a 自定义/Custom toggle revealing the custom
  input row after 年线.
- **品种切换显示名称 (代码)，并带搜索框。** 下拉换成按钮 + 可搜索列表，
  多品种时在顶部输入名称或代码即时过滤。**The symbol switcher prints
  "名称 (代码)" and gained a searchable dropdown** — type a name or code to
  filter when the list grows.

## 1.1.4

### Fixed

- **通道填充色跟随线颜色。** 切换线颜色时，通道/带子的填充色一起变；
  单独改背景色仍然只改填充。**Channel fill follows the line colour** —
  switching the stroke recolours the band; a deliberate 背景色 edit still
  sets the fill on its own.
- **端点圆圈跟随线颜色。** 选中/悬停时的锚点圆圈之前固定 TV 蓝，现在与
  画线同色。**Endpoint handles follow the line colour** instead of a fixed
  TV blue.
- **自动更新按安装形态分流。** 便携版检测更新后直接给出便携包下载链接，
  安装版保持跳转发布页。Rust 端新增 `kline_app_kind`（以安装目录是否存在
  `uninstall.exe` 判断）。**Update check splits portable vs installer:** the
  portable exe links its own asset directly, the installer keeps the
  release-page jump.
- **悬浮日期改为中国习惯。** 轴与十字线标签一致：日线 2021年8月23日，
  盘中 2021年8月23日 09:31（轴刻度同步改为 年/月/日/时刻）。
  **Dates print in Chinese style** on both the axis and the crosshair label.
- **签名说明。** 安装包暂时不做代码签名：Windows SmartScreen 提示时点
  "更多信息 → 仍要运行"。**Signing is deferred**; SmartScreen's
  "More info → Run anyway" is expected for now.

### Added

- **悬浮 K 线 OHLC 读数（东财样式）。** 图表左上角显示 开 / 高 / 低 / 收 /
  涨跌幅，跟随十字线，离开后显示最新一根；每项相对昨收着色。
  **East Money-style OHLC readout** at the chart's top-left, following the
  crosshair and falling back to the latest bar.
- **自选面板实时价格列。** 每行在涨跌幅左边显示最新价，面板加宽到 288px。
  **Latest-price column** in the watchlist, left of the change stack; the
  panel widened to 288px.

### Changed

- **选中工具条可拖动。** 按住空白处拖走，不再遮挡正在编辑的线。
  **The selection toolbar is draggable** by its frame, so it never covers
  the line being edited.
- **指标 / 支撑压力切换移到窗口底部。** 每个窗格底部一条指标栏
  （指标｜恢复默认｜各指标开关｜支撑压力｜更多），顶栏对应控件移除；
  "更多"打开参数对话框。**Indicator and 支撑压力 toggles moved to a
  bottom bar** per pane, east-money style.
- **周期切换横向排布在窗口上方。** 下拉框换成横向按钮条（1分…年线），
  自定义周期仍在条尾。**Periods are a horizontal button strip** under the
  pane header instead of a dropdown.

### Fixed (fork, round 12c) — 1.1.3

- **缺口标注跟着带子走。** 色带回补打薄后，左侧数字仍印原始缺口区间——
  带子缩到 12.00–12.10，数字却写 12.00–12.50。现在标注印的是剩余未回补
  区间，数字与色带永远一致；缺口未被回补时两者本就相同。
  **The gap label follows the band.** The printed range showed the original
  gap even after the band thinned (回补打薄). It now prints the
  still-unfilled interval, so the numbers and the drawn band always agree;
  for an untouched gap the two are identical anyway.

### Fixed (fork, round 12b) — 1.1.2

- **"移入"子面板跑到了屏幕上方。** 子面板在 CSS 上锚定在"移入"行，JS 却按
  菜单坐标再减 `menu.offsetTop`，等于相对行又上移整个菜单高度。现在改用
  行自身的视口矩形计算——顶部对齐、贴行右侧，菜单贴近屏幕底部时自动上收。
  **The move-to submenu flew to the top of the screen.** The panel was
  anchored to the row but positioned in menu coordinates, shifting it up by
  the whole menu height. It is now measured against the row's own viewport
  rect — tops aligned, right of the row, clamped when the menu nears the
  bottom edge.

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

