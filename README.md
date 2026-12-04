# K线工坊 · KLineStudio

**语言 / Language:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

**[桌面版下载](https://github.com/SteveKazer/KLineStudio/releases)** — Windows / macOS / Linux（x64 + arm64）。

一个基于 [lightweight-charts](https://github.com/tradingview/lightweight-charts) v5 的 TradingView 风格画线工具库，外加一个开箱即用的 A 股行情工作台（K线工坊）。

## 亮点

**画线库**（npm 包）
- 87 种工具，TradingView 出厂默认样式与放置 / 锚点规则：趋势线、通道、音叉、斐波那契、江恩、形态、波浪、预测与测量、形状、文本等（清单见 [docs/TOOLS.md](docs/TOOLS.md)）
- 磁吸、按周期可见性、多选 / 克隆 / 层级、锁定与隐藏、撤销友好的事件流
- 画布标签可翻译（`formatLabel`），数字格式可本地化（`setNumberFormat`）
- 鼠标 / 触摸 / 手写笔完整交互；`keyboard: false` 可完全接管按键
- JSON 导入导出，含版本迁移；只 import lightweight-charts 类型，不重复打包

**工作台**（`demo/`，即桌面版）
- 东财全周期 + 多标的窗格 + 倒看 K 线；14 个指标；前 / 后复权
- 缺口带回补打薄（标注跟随剩余区间）；Floor Pivot 支撑压力（七线，粒度自动粗一级）
- 收藏自选 + 分组（右键移入）+ 聚合搜索；东财免费行情，支持自定义 API 与 AKShare 本地桥
- 中英界面、深 / 浅色主题、JSON 导入导出、WebDAV 同步、检测更新

## 快速上手

```bash
npm install lightweight-charts-drawing lightweight-charts
```

```typescript
import { createChart, CandlestickSeries } from 'lightweight-charts';
import { DrawingManager } from 'lightweight-charts-drawing';

const chart = createChart(document.getElementById('chart')!, { autoSize: true });
const series = chart.addSeries(CandlestickSeries);
series.setData(bars); // 你的 OHLC 数据

const drawings = new DrawingManager(chart, series, { magnet: 'weak' });
drawings.setTool('fib-retracement');   // 用户按 TradingView 规则放置

// 或代码直接添加
drawings.add({ kind: 'trend-line', points: [
  { time: bars[10].time, price: bars[10].low },
  { time: bars[40].time, price: bars[40].high },
] });

// 保存 / 恢复
drawings.importJSON(localStorage.getItem('drawings') ?? '[]');
```

## 本地运行

```bash
npm run demo        # 工作台开发服务器
npm run desktop:dev # Tauri 桌面开发（需要 Rust）
```

> 从 Electron 版（v1.x）升级：在旧版顶栏 ↓ 导出工作区 JSON，再在本版 ↑ 导入，数据全部带走。详见 [docs/WORKBENCH.md](docs/WORKBENCH.md)。

## 文档

- [docs/TOOLS.md](docs/TOOLS.md) — 87 种工具清单与点击规则
- [docs/API.md](docs/API.md) — `DrawingManager` 完整 API（选项 / 方法 / 事件 / 交互细节）
- [docs/WORKBENCH.md](docs/WORKBENCH.md) — 工作台细节：数据源、AKShare 桥、缺口与支撑压力算法、桌面壳、WebDAV
- [CHANGELOG.md](CHANGELOG.md) — 变更记录（自 1.1.4 起中英双语）

## 许可证

MIT
