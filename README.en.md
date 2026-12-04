# KLineStudio · K线工坊

**Language:** [中文](README.md) · **English** · [日本語](README.ja.md) · [한국어](README.ko.md)

**[Desktop downloads](https://github.com/SteveKazer/KLineStudio/releases)** — Windows / macOS / Linux (x64 + arm64).

A TradingView-style drawing-tools library for [lightweight-charts](https://github.com/tradingview/lightweight-charts) v5, plus a ready-to-use A-share charting workbench (KLineStudio).

## Highlights

**Drawing library** (npm package)
- 87 tools with TradingView factory defaults and placement / anchor rules: trend lines, channels, pitchforks, Fibonacci, Gann, patterns, waves, forecasting and measuring, shapes, text and more (list: [docs/TOOLS.md](docs/TOOLS.md))
- Magnet, per-interval visibility, multi-select / clone / z-order, lock and hide, undo-friendly events
- Translatable on-canvas labels (`formatLabel`), localisable number formats (`setNumberFormat`)
- Full mouse / touch / pen interaction; `keyboard: false` hands all keys to the host
- JSON import / export with version migration; imports only lightweight-charts types, no double bundling

**Workbench** (`demo/`, the desktop app)
- Full East Money period set, multi-symbol panes, inverted K-line view; 14 indicators; forward / backward adjustment
- Gap bands that thin as they are traded back over (the label follows the remaining interval); classic floor-pivot support / resistance (seven lines, one grain coarser)
- Watchlist with groups (right-click to move) and aggregated search; free East Money quotes, custom API and an AKShare bridge
- zh / en UI, dark / light themes, workspace JSON import / export, WebDAV sync, update check

## Quick start

```bash
npm install lightweight-charts-drawing lightweight-charts
```

```typescript
import { createChart, CandlestickSeries } from 'lightweight-charts';
import { DrawingManager } from 'lightweight-charts-drawing';

const chart = createChart(document.getElementById('chart')!, { autoSize: true });
const series = chart.addSeries(CandlestickSeries);
series.setData(bars); // your OHLC data

const drawings = new DrawingManager(chart, series, { magnet: 'weak' });
drawings.setTool('fib-retracement');   // placed with TradingView mouse rules

// or add one in code
drawings.add({ kind: 'trend-line', points: [
  { time: bars[10].time, price: bars[10].low },
  { time: bars[40].time, price: bars[40].high },
] });

// save / restore
drawings.importJSON(localStorage.getItem('drawings') ?? '[]');
```

## Running locally

```bash
npm run demo        # workbench dev server
npm run desktop:dev # Tauri desktop development (requires Rust)
```

> Upgrading from the Electron build (v1.x): export the workspace JSON with the ↓ button in the old app, import it with ↑ in KLineStudio — everything travels in that file. See [docs/WORKBENCH.md](docs/WORKBENCH.md).

## Docs

- [docs/TOOLS.md](docs/TOOLS.md) — the 87 tools and their click rules
- [docs/API.md](docs/API.md) — full `DrawingManager` reference (options / methods / events / interaction details)
- [docs/WORKBENCH.md](docs/WORKBENCH.md) — workbench details: data sources, the AKShare bridge, gap and pivot algorithms, the desktop shell, WebDAV
- [CHANGELOG.md](CHANGELOG.md) — release notes (bilingual zh/en from 1.1.4 on)

## License

MIT
