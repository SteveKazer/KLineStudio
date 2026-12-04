# K线工坊 · KLineStudio

**语言 / Language:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

**[桌面版下载](https://github.com/SteveKazer/KLineStudio/releases)** — Windows x64/arm64、macOS x64/arm64、Linux x64/arm64。

桌面版是同一个 Web 构建外加的 [Tauri 2](https://tauri.app) 壳：整个工作台（图表引擎 + 界面）是纯 TypeScript，原生层只负责无边框窗口、单实例锁和安装包。构建由 GitHub Actions 完成，见下文[桌面构建](#桌面构建)。

> **从 Electron 版（v1.x）升级：** Electron 应用按源（`http://127.0.0.1:17823`）存数据，WebView 读不到。先打开旧版，用顶栏 ↓ 按钮导出工作区 JSON，再在 KLineStudio 里按 ↑ 导入。窗格、画线、自选、设置全部都在这个文件里。

这是给 [lightweight-charts](https://github.com/tradingview/lightweight-charts) v5 做的 TradingView 风格画线工具集：87 种工具，带 TradingView 出厂默认样式、标签、命中测试、放置与锚点规则（趋势线、通道、安德鲁音叉、斐波那契与江恩工具、形态、艾略特波浪、周期、预测与测量工具、基于成交量的工具、形状、文本与备注）。完整清单见 [docs/TOOLS.md](docs/TOOLS.md)。

> **本 fork 新增 —— 多通道：** `multi-channel` 由输入的 N 画出 N+1 条等宽平行线（`style.channelCount`，默认 2 → 三条线）。拖动两个端点定方向，中间手柄改通道宽度，下边缘整体平移。代码里用 `dm.add({ kind: "multi-channel", points, style: { channelCount: 5 } })`，或用 demo 工具栏的"通道 N"输入框。

> **本 fork 的 demo 工作台：** `npm install && npm run demo` 打开一个图表终端，包含东财风格的周期按钮（1m/2m/3m/5m/10m/15m/20m/30m、1h–4h、1d–5d、1w–3w、1mo/2mo/季/半年/年）、自定义周期输入、多标的窗格、倒看 K 线；缺口带 1–3 条，色带只覆盖后面 K 线**尚未**回补的部分（回补打薄：价格回到缺口内色带就变薄，标注的区间也跟着变成剩余未回补的部分，与带子始终一致，0.01 的缺口也保留 1px 细条）；经典 Floor Pivot 支撑压力（七条线：R3/R2/R1、轴心点、S1/S2/S3，基准比图表周期粗一级，永不挤成一条线——详见下文）；14 个可独立配置的指标（主图 MA/BOLL/EXPMA/SAR；副图 VOL/MACD/KDJ/RSI/BIAS/CCI/DMI/OBV/WR/PSY），MA 线最多 8 组独立周期；前复权/后复权（悬停有说明）；带当日涨跌与涨跌幅的收藏自选（点击载入图表，右键可移入其他分组或删除；分组可折叠、可拖动排序）；工具悬停/点击说明（可关闭；每行浮层显示该工具画出的形状小图，右侧悬停提示里标出点击次数）；默认深色主题，另有浅色/跟随系统，界面与图表一起重绘；细窄主题感知滚动条；完整中/英界面（默认跟随系统语言）；工作区 JSON 完整导入导出与 WebDAV 同步（桌面壳由 Rust 发请求，CORS 永不拦截；上传失败会报出确切 URL 和状态码；父目录缺失时自动 MKCOL 创建；自动同步开关——默认关闭——每次改动后推送工作区）。
> 选中的画线可从选择栏的铅笔按钮改样式（颜色、从线样中选线型、宽度）；通道类工具还有填充、背景色、透明度和通道数。画线按标的分开保存；副图指标不会盖住 K 线。每条枢轴线都带数字，纯文本印在自己那条线的上方左端（无底框无边框）；七条线挤在几个像素内时，标签按能放下的间距全部排开而不是跳过——挤一点的标签也好过没有。水平线的价格也这样印，不再盖住右侧价格轴。
> 导入导出、语言、快捷键开关在顶栏；数据源、WebDAV、GitHub 和联系我们放在设置里。自选栏可折叠，鼠标碰到左缘重新弹出；内置固定的收藏列表（搜索结果可加星）和一个聚合搜索框——输入代码或名称一次即查询所有市场，没有板块标签页。画线标签（形态名、统计文案、文本占位符）跟随所选语言，窗格标题显示标的和周期而不是"窗格 N"，每张图右上角显示标的完整中/英文名和加星按钮。表情和插图工具在此工作台中隐藏。工作台在 `demo/`，npm 包的公开 API 不变。
> **关于 → 检测更新**：手动按钮，外加自动更新开关（默认关闭），每次启动检查一次 GitHub 上最新的 `desktop-v*` release，有新版本时给出下载页链接。
>
> **数据源：** 全部为真实行情。内置标的只有三个 A 股指数（上证指数 / 深证成指 / 创业板指）；聚合搜索可解析任意东财标的。默认数据源是东财免费公开行情接口（无需 key，与 akshare 等开源客户端同源）。最小周期 **1 分钟**（免费接口 1m 只返回最近一个交易日；5m 及以上能取更远），价格轴始终按当前标的自己的 K 线自动缩放。不再有内置演示数据。**设置 → 数据源**可切到 `自定义 API`，填 HTTP 模板如 `https://your-api.com/kline?symbol={symbol}&period={period}&adjust={adjust}`。接口须返回 `[{time,open,high,low,close}, ...]`，`time` 为秒级 Unix 时间戳。接其他供应商只需改 `demo/provider.ts`。
>
> **AKShare 作为数据源：** AKShare（https://github.com/akfamily/akshare）是 Python 库而非 HTTP 服务，图表页面无法直接调用。`tools/akshare_bridge.py` 是约 230 行的封装（仅用标准库），暴露两个端点——`GET /health` 和 `GET /kline?symbol=&period=&adjust=&limit=`——返回与上面完全相同的 JSON 结构。在装了 Python 的机器上运行：
>
> ```bash
> pip install akshare
> python tools/akshare_bridge.py          # http://127.0.0.1:8765
> ```
>
> 然后在**设置 → 数据 → 数据源**选 `AKShare 本地服务`，保留或修改桥接地址，点**测试连接**。指数走 `ak.index_zh_a_hist`，个股走 `ak.stock_zh_a_hist`，AKShare 原生不提供的周期（2m、4h、3d、季线等）由更小的原生周期合并而成。桥没启动时加载器自动回落到东财/腾讯源并在状态栏提示，窗格不会空白。
>
> **支撑压力：** 经典 Floor Pivot——由一根 K 线算出的七条固定线，取枢轴粒度里**最后一根已收盘**的 K 线（`demo/support-resistance.ts`）：`P=(H+L+C)/3`、`R1=2P−L`、`R2=P+(H−L)`、`R3=H+2(P−L)`、`S1=2P−H`、`S2=P−(H−L)`、`S3=L−2(H−P)`。不做 20/30 日均线式平均，也不搜波段拐点。
>
> 基准粒度永远**比图表周期粗一级**，这正是关键：每个价位都是所测 K 线振幅的倍数，七条线天然只占约两个振幅的宽度。用上一根 5 分钟 K 线测 5 分钟图，七条线会挤成发丝；用上一根月 K 测月线图同样会挤成一团，因为单月振幅在跨数年的图上不值一提——"线全叠在一起"就是这么来的。所以分钟/小时线用上一交易日，日线用上一周，周线用上一月，月线用上一季，季/半年/年线用上一整年。没有基准选择器：粒度跟着图表走，不可能出现自相矛盾的配置。正在形成的 K 线永远不参与计算。标签是纯文本、印在各自线上方，无底框无边框，每一档都有——七条线只隔几个像素时，标签按能放下的间距排开而不是跳过。
>
> **桌面版为什么从 Rust 发请求：** 东财 `push2*` 系列和 `qt.gtimg.cn` 都不带 `Access-Control-Allow-Origin`，WebView 里的 `fetch` 在收到响应体之前就被拒（也就是曾经的 "Failed to fetch"）。因此 `demo/net.ts` 把所有请求都走 `kline_http_get` Tauri 命令（reqwest，无同源策略），只有普通浏览器标签页才用 `fetch`（那里本来就要受 CORS 约束）。当东财 CDN 彻底不可达——有些网络在 TLS 握手后立刻重置 `push2his`——加载器回落到腾讯源（`demo/tencent.ts`，日/周/月线加 1/5/15/30/60 分钟线，其他周期本地合并），再回落到本地缓存的 K 线，状态栏会说明是谁应答的。
>
> **WebDAV 同步为什么能用：** 同一个命令也是为工作区同步准备的。浏览器在服务器不带 `Access-Control-Allow-Origin` 时拒绝把跨源 `PROPFIND`/`PUT` 的应答交给页面，而 WebDAV 服务器（Nextcloud、坚果云、群晖）从来都不带——设置对话框以前只能如实报告这个拒绝然后作罢。`kline_http_request` 现在能从 Rust 以任意方法、任意请求头发请求，壳里没有预检也没有 CORS；`npm run demo` 运行期间，同一请求经开发服务器自身源转发（`/__webdav?url=…`），浏览器标签页也能用。纯静态页没有后端，那里仍然如实报告拒绝。
>
> 没有收盘价/开盘价线，也没有价格轴数值标签：十字光标下价格轴本来就会印价格，那条线只会在 K 线上再添一层乱。
>
> 画线选择栏只在你用光标工具**显式点中**某条线后出现，画完不弹；接近未中不选中，删除/隐藏画线或切换标的/窗格会清掉工具栏，右键菜单的**删除**标红。

> v0.2 与 v0.1 不兼容：0.1 的一堆工具类合并成一个跑在共享画线内核上的 `DrawingManager`。见 [CHANGELOG.md](CHANGELOG.md)。

## 安装

```bash
npm install lightweight-charts-drawing lightweight-charts
```

## 快速上手

```typescript
import { createChart, CandlestickSeries } from 'lightweight-charts';
import { DrawingManager } from 'lightweight-charts-drawing';

const chart = createChart(document.getElementById('chart')!, { autoSize: true });
const series = chart.addSeries(CandlestickSeries);
series.setData(bars); // 你的 OHLC 数据

const drawings = new DrawingManager(chart, series, { magnet: 'weak' });

// 装载工具：用户按 TradingView 的点击/拖拽规则放置。
drawings.setTool('fib-retracement');

// 或代码直接添加（未给的样式走 TradingView 出厂默认）。
drawings.add({ kind: 'trend-line', points: [
  { time: bars[10].time, price: bars[10].low },
  { time: bars[40].time, price: bars[40].high },
] });

// 保存 / 恢复（内核 Drawing 模型，导入时校验并迁移）。
localStorage.setItem('drawings', drawings.exportJSON());
drawings.importJSON(localStorage.getItem('drawings') ?? '[]');
```

## DrawingManager

`new DrawingManager(chart, series, options?)` 挂载一个 series primitive，负责绘制所有画线、放置预览、锚点以及画线的坐标轴标签。

选项：`bars`（带成交量的 K 线读取器；默认用 series 数据，通常没有成交量——此时成交量剖面无行、锚定 VWAP 等权计算）、`fontFamily`（默认图表字体）、`magnet`（`'off' | 'weak' | 'strong'`）、`magnetSource`（`(time) => { time, values } | null`：宿主为光标时间提供的磁吸候选，替代 series 的 OHLC；`null` 或无值则不吸附）、`interval`（按周期控制可见性，即 TradingView 的 Visibility 页）、`timeInfo`（日期标签的时区/日内格式）、`stayInDrawingMode`（即 TradingView 的 Keep drawing）、`keyboard`（默认 true；false 时不挂 window 键盘监听：按键动作全部关闭，但指针手势里的 Shift 和 Ctrl / Cmd 仍从指针事件读取）、`formatLabel`（可选的宿主格式化钩子，作用于每个画布标签）、`dragToPlace`（按下-拖动-松开即可放置前两个点；位移小于 3px 视为单击，所以点两下仍然有效；默认 `false`）、`clampToPane`（未完成的放置允许在窗格外按下并钳到窗格边缘；拖动的指针与放置预览都保持在窗格内；默认 `false`）、`interactive`（默认 `true`；`false` = 只读：画线照常绘制但不接收指针输入和按键动作（Escape、Delete / Backspace），也不拦截事件，图表可以直接从画线上平移过去；`setInteractive(false)` 同时清空选中与画到一半的画线）、`touchHitTolerance`（触摸/手写笔按压的命中容差 px，笔画两侧各占整个容差：16 = 32px 带，22 = 平台规范建议的 44px 触摸目标；不设 = 所有指针统一用鼠标的 6px 容差，鼠标永不放大）、`mouseHitTolerance`（鼠标按压的命中容差 px，默认 6；设成 2 之类可避免"差一点"误选线条导致宿主工具栏挂空）、`tapMaxDuration`（毫秒，默认 240：更长的触摸按住不会选中未选中的画线；`Infinity` = 不限时）、`secondFingerPinch`（默认 `false`：第二根手指取消放置后，图表保持按住直到所有手指抬起；`true` = 同时平移与捏合）。

### 标签与数字格式

`formatLabel?: (label: DrawingLabel) => string | null | undefined` 对每个画布标签调用一次，传入库默认的 `text` 和原始输入（价格、成交量、日期等）。返回要绘制的字符串；`undefined` 或 `null` 保留默认；`""` 画空。钩子之后才测量字符串，所以翻译过的标签能正确量出盒子。坐标轴标签仍走图表自己的 `priceFormatter` / `localization.timeFormatter`。
`setFormatLabel(fn)` 在运行中的实例上替换钩子并重绘（切换语言无需重建）；`setFormatLabel(undefined)` 恢复库默认。

`setNumberFormat({ formatNumber(value, digits, grouped), formatPercent(value, digits), formatVolume(value) })` 把画线绘制的所有数字（标尺与区间统计、仓位与预测标签、价格备注、通道/斐波那契/江恩价格、系数、形态比率、成交量）写成宿主的格式，例如 `"1 234,56"`、`"−5,81%"`、`"103,47 M"`。`grouped` 表示库英文文案里哪些地方按千分位分组。此设置是全局的（作用于所有实例）：改动后请调用 `redraw()`。`setNumberFormat(undefined)` 恢复英文格式；`ENGLISH_NUMBER_FORMAT` 就是那份默认值，供宿主只改其中一部分时使用。标签随后带着宿主的数字进入 `formatLabel`。

| `id` | 原始字段 |
|---|---|
| `price-range` | `change`、`percent`、`pips`、`digits`、`price0`、`price1` |
| `bars-range` | `bars` |
| `time-span` | `seconds` |
| `distance` | `distancePx` |
| `angle` | `degrees` |
| `volume` | `volume` |
| `position-target` / `position-stop` | `distance`、`percent`、`ticks`、`amount`、`pnl`、`digits` |
| `position-middle` | `pnl`、`closed`、`qty`、`ratio` |
| `forecast` | `change`、`percent`、`seconds`、`digits` |
| `forecast-date` | `time`、`timeZone`、`intraday` |
| `price` | `price`、`digits` |
| `fib-level` | `coeff`、`price`、`digits` |
| `pearson` | `r` |
| `gann-ratio` | `ratio` |

| 方法 | 说明 |
|---|---|
| `setTool(kind \| null, { glyph? })`、`tool()` | 装载 / 卸载工具（`kind` 见 docs/TOOLS.md） |
| `cancelPending()` | 取消画到一半的画线，工具保持装载 |
| `setMagnet(mode)`、`setInterval(i)`、`setStayInDrawingMode(on)`、`setFormatLabel(fn \| undefined)`、`setInteractive(on)`、`setTouchHitTolerance(px \| undefined)` | 各项设置 |
| `add(drawing)`、`update(drawing)`、`remove(id)`、`clear()`、`get(id)`、`drawings()` | 画线增删改查 |
| `setHidden(id, hidden)` | 隐藏 / 显示单条画线（写入画线的 `hidden` 标记并随之保存） |
| `setDrawingsVisible(visible)`、`drawingsVisible()` | 一键隐藏 / 显示所有画线（即 TradingView 的"隐藏全部画线"；不保存，画线原样保留） |
| `select(ids)`、`selection()` | 选中（Ctrl / Cmd 多选） |
| `bringToFront(id)`、`sendToBack(id)` | 层级 |
| `toggleAnchored(id)` | 即 TradingView 的"锚定画线"，对文本、便签与表格生效：图表滚动时画线保持窗格位置（`isAnchorable(kind)`） |
| `exportJSON()`、`importJSON(json)` | 保存 / 恢复 |
| `addImage({ name, width, height })` | 放置图片（图片由宿主放进缓存：`cacheImage` / `setImageReader`） |
| `setTableCellText(id, cell, text)`、`endTableEdit()`、`tableOp(id, op)`、`tableState()` | 表格单元格编辑（`tableEdit` 事件之后）与行 / 列操作 |
| `on(event, cb)` → 返回退订函数 | 事件 |
| `redraw()`、`destroy()` | 重绘 / 销毁 |

事件：`change`、`add`、`update`、`remove`、`selection`、`tool`、`visibility`（画线隐藏 / 重新显示）、`textEdit`（文本工具放置或双击：在给定窗格点打开宿主编辑器并 `update` 画线的 `text`）、`tableEdit`（点中选中表格的单元格：在给定单元格盒子上打开宿主编辑器）、`gestureEnd`（拖拽 / 放置结束，用于撤销分组；第二根手指、Escape 或触摸按压被取消导致放置放弃时同样触发）。

鼠标与键盘（TradingView 行为）：点击放置；笔刷 / 荧光笔按住拖动；双击（或点最后一个点）结束路径 / 折线；拖锚点、拖动选中画线的本体、Ctrl / Cmd 点击多选后成组拖动、Ctrl + 拖本体克隆；Shift = 45° 步进 / 正方形且磁吸关闭，Ctrl / Cmd 反转磁吸；Escape 依次放弃待放点 → 工具 → 选中；Delete 删除选中（锁定的画线保留）。
`keyboard: false` 时不挂键盘监听：没有 Escape 级联，也没有 Delete / Backspace 删除。Shift 和 Ctrl / Cmd 仍从手势的指针事件读取，所以吸附、轴锁定、磁吸反转、多选与克隆照常工作。

触摸与手写笔（TradingView 移动端行为）：按在选中的画线、它的锚点上，或装载了工具时按住，图表会保持按住直到手指抬起或浏览器取消指针。按在未选中的画线上则把手势还给图表：滑动平移，轻点（位移小于 10px 且 240ms 内抬起）选中。装载工具时，多点工具的第一点落在按处；后续点与单点工具跟手并在抬起处落点。第二根手指（捏合）取消未完成的画线或笔迹并保持工具装载；图表保持按住直到所有手指抬起，因此这次捏合不会缩放。其他区域图表照常平移与捏合。鼠标在按下时即放置与选中。

画线标记：`locked`（可选中，但不能拖动、不能 Delete）与 `hidden`（不绘制、不可命中、不可选中）。被隐藏的画线会离开选中集。所有画线都被隐藏时装载工具会让它们重新显示。

不属于画线逻辑的部分由宿主自己实现：撤销栈、存储、设置对话框、文本 / 表格编辑器、工具栏、右键菜单。

## 架构

```
src/core/      共享画线内核，无 UI、不依赖 lightweight-charts 运行时：
               工具模型 + TradingView 出厂默认（specs）、命中测试、
               放置与拖拽规则（interact）、存档迁移（serialize）、
               每个工具的中立渲染场景（scene）
src/runtime/   canvas 运行时：DrawingManager、场景 -> canvas 渲染器、
               图表 <-> 价格 / 时间桥（makeCoords）
```

内核与 [OpenTrader](https://github.com/deepentropy/opentrader) 共享，后者以 SVG 绘制同样的场景。npm 包只从 lightweight-charts 导入类型，图表库不会被重复打包。

## Demo

```bash
npm run demo        # 开发服务器，demo/
npm run build:demo  # 产出 dist-demo/
```

## 桌面构建

需要 [Rust](https://rustup.rs)（stable）、Node 22；Linux 还要 `libwebkit2gtk-4.1-dev`，Windows 还要 MSVC C++ 生成工具。

```bash
npm ci
npm run desktop:dev     # tauri dev，接 vite 开发服务器
npm run desktop:build   # tauri build -> src-tauri/target/release/bundle
```

壳在 `src-tauri/`：

| 文件 | 用途 |
| --- | --- |
| `tauri.conf.json` | 产品名 `KLineStudio`、标识 `com.klinestudio.app`、无边框 1440×900 窗口、`frontendDist: ../dist-demo` |
| `src/lib.rs` | 窗口命令（`kline_window`、`kline_is_maximized`）、单实例插件、opener 插件（用系统浏览器打开外链） |
| `capabilities/default.json` | 仅标题栏所需的窗口权限 + `opener:default` |

页面通过 `window.__TAURI__.core.invoke` 与壳通信（无 npm 依赖），检测到旧 Electron preload 时回落到 `window.klineDesktop`，因此同一构建可在浏览器、Electron 与 Tauri 下运行。

发布靠打 tag：`git tag desktop-v1.1.2 && git push --tags` 会构建六个包（Windows/macOS/Linux × x64/arm64）并附到 release 上。32 位 Windows、Linux `armv7l` 和 macOS `universal` 有意不构建。

## 许可证

MIT
