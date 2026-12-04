# 工作台说明（K线工坊 demo/）· Workbench Notes

> 工作台在 `demo/`，npm 包的公开 API 不变。库的 API 见 [API.md](API.md)，87 种工具清单见 [TOOLS.md](TOOLS.md)。

## 快速开始

```bash
npm install && npm run demo        # 开发服务器
npm run build:demo                 # 产出 dist-demo/
```

## 主要功能

- 东财风格周期按钮（1m–30m、1h–4h、1d–5d、1w–3w、1mo/2mo/季/半年/年）+ 自定义周期输入；多标的窗格；倒看 K 线。
- 14 个可独立配置的指标：主图 MA/BOLL/EXPMA/SAR；副图 VOL/MACD/KDJ/RSI/BIAS/CCI/DMI/OBV/WR/PSY；MA 线最多 8 组独立周期。副图指标不遮 K 线。
- 前复权 / 后复权，悬停有说明。
- 收藏自选：当日涨跌与涨跌幅，点击载入图表，右键"移入"二级子菜单换分组或删除；分组可折叠、可拖动排序。聚合搜索框一次查询所有市场；自选栏可折叠，碰左缘弹出。
- 画线按标的分开保存；选中画线可改样式（颜色 / 线型 / 宽度），通道类还有填充、背景、透明度、通道数；工具悬停说明可关闭，右侧提示带点击次数。
- 默认深色主题，另有浅色 / 跟随系统，界面与图表一起重绘；细窄主题感知滚动条；完整中 / 英界面（默认跟随系统）。
- 工作区 JSON 导入导出 + WebDAV 同步（见下文）；**关于 → 检测更新**手动按钮 + 自动更新开关（默认关闭），检查 GitHub 最新 `desktop-v*` release。

## 数据源

- 全部为真实行情，无内置演示数据。内置标的只有三个 A 股指数（上证指数 / 深证成指 / 创业板指），聚合搜索可解析任意东财标的。
- 默认源：东财免费公开行情接口（无需 key，与 akshare 同源）。最小周期 **1 分钟**（免费接口 1m 只返回最近一个交易日，5m 及以上更远）；价格轴始终按当前标的自身 K 线自动缩放。
- **设置 → 数据源** 可切到 `自定义 API`，填 HTTP 模板，如
  `https://your-api.com/kline?symbol={symbol}&period={period}&adjust={adjust}`；
  接口须返回 `[{time,open,high,low,close}, ...]`，`time` 为秒级 Unix 时间戳。接其他供应商只需改 `demo/provider.ts`。

## AKShare 本地桥

AKShare 是 Python 库而非 HTTP 服务，页面无法直接调用。`tools/akshare_bridge.py`（约 230 行，仅标准库）暴露 `GET /health` 与 `GET /kline?symbol=&period=&adjust=&limit=`，返回上述相同 JSON：

```bash
pip install akshare
python tools/akshare_bridge.py          # http://127.0.0.1:8765
```

设置 → 数据 → 数据源选 `AKShare 本地服务`，点**测试连接**。指数走 `ak.index_zh_a_hist`，个股走 `ak.stock_zh_a_hist`；AKShare 没有的周期（2m、4h、3d、季线等）由更小的原生周期合并。桥没启动时自动回落东财 / 腾讯源，状态栏有提示。

## 缺口带（回补打薄）

- 相邻两根 K 线不重叠即缺口，最多显示 3 条；后面 K 线**尚未**回补的部分才画色带：上跳缺口从上往下薄，下跳从下往上薄。完全回补即消失。
- **标注跟随带子**：左侧数字印的是剩余未回补区间，与色带永远一致；缺口未被回补时即原始区间。0.01 的缺口也保留 1px 细条，不被撑成 5px。

## 支撑压力（Floor Pivot）

- 由一根 K 线算七条固定线：`P=(H+L+C)/3`、`R1=2P−L`、`R2=P+(H−L)`、`R3=H+2(P−L)`、`S1=2P−H`、`S2=P−(H−L)`、`S3=L−2(H−P)`。取**最后一根已收盘**的 K 线（`demo/support-resistance.ts`），不做均线式平均，不搜波段拐点。
- 基准粒度永远**比图表周期粗一级**（分钟/小时线用上一交易日，日线用上一周，周线用上一月，月线用上一季，季/半年/年线用上一年），七条线天然只占约两个振幅宽度，永不挤成一条线。没有基准选择器；正在形成的 K 线不参与计算。
- 每一档都有纯文本数字，印在自己那条线上方左端，无底框无边框；七条线只隔几个像素时标签按能放下的间距排开而不是跳过。水平线价格同理，不占价格轴。

## 桌面壳（Tauri 2）

- 桌面版是同一个 Web 构建外加的 Tauri 2 壳：原生层只负责无边框窗口（1440×900）、单实例锁和安装包；页面经 `window.__TAURI__.core.invoke` 与壳通信，旧 Electron preload 仍在时回落 `window.klineDesktop`，同一构建可跑浏览器 / Electron / Tauri。
- 壳文件：`tauri.conf.json`（产品名 `KLineStudio`、标识 `com.klinestudio.app`、`frontendDist: ../dist-demo`）；`src/lib.rs`（窗口命令 `kline_window` / `kline_is_maximized`、单实例插件、opener 插件——外链交系统浏览器打开）；`capabilities/default.json`（标题栏权限 + `opener:default`）。

## 为什么从 Rust 发请求

- 东财 `push2*` 与 `qt.gtimg.cn` 都不带 `Access-Control-Allow-Origin`，WebView 的 `fetch` 在收到响应体前即被拒（曾经的 "Failed to fetch"）。`demo/net.ts` 因此把所有行情请求走 `kline_http_get` Tauri 命令（reqwest，无同源策略）；只有普通浏览器标签页才用 `fetch`。
- 东财 CDN 彻底不可达时（部分网络在 TLS 握手后立刻重置 `push2his`），回落腾讯源（`demo/tencent.ts`，日/周/月 + 1/5/15/30/60 分钟线，其他周期本地合并），再回落本地缓存，状态栏说明应答方。
- WebDAV 同步同理：浏览器对跨源 `PROPFIND`/`PUT` 要求服务器带 CORS 头，而 WebDAV 服务器（Nextcloud、坚果云、群晖）从不带。`kline_http_request` 从 Rust 以任意方法 / 请求头发请求；`npm run demo` 期间经开发服务器源转发（`/__webdav?url=…`）。上传失败报出确切 URL 与状态码，父目录缺失自动 MKCOL；自动同步开关默认关闭。

## 从 Electron 版（v1.x）迁移

Electron 应用按源（`http://127.0.0.1:17823`）存数据，WebView 读不到。在旧版用顶栏 ↓ 导出工作区 JSON，再在 KLineStudio 按 ↑ 导入；窗格、画线、自选、设置全部都在这个文件里。

## 发布

```bash
git tag desktop-v1.1.3 && git push --tags   # 构建六个包（win/mac/linux × x64/arm64）并附到 release
```

32 位 Windows、Linux `armv7l`、macOS `universal` 有意不构建。
