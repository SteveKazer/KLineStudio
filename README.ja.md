# KLineStudio · K线工坊

**言語:** [中文](README.md) · [English](README.en.md) · **日本語** · [한국어](README.ko.md)

**[デスクトップ版ダウンロード](https://github.com/SteveKazer/KLineStudio/releases)** — Windows / macOS / Linux（x64 + arm64）。

[lightweight-charts](https://github.com/tradingview/lightweight-charts) v5 向け TradingView 風ドローイングツールライブラリと、すぐに使える中国 A 株チャートワークベンチ（KLineStudio）。

## ハイライト

**ドローイングライブラリ**（npm パッケージ）
- 87 種類のツール、TradingView のデフォルトスタイルと配置ルール（一覧：[docs/TOOLS.md](docs/TOOLS.md)）
- マグネット、足種別表示、複数選択 / 複製 / 重ね順、ロック・非表示
- ラベル翻訳（`formatLabel`）と数値書式のローカライズ（`setNumberFormat`）
- マウス / タッチ / ペン対応；JSON 入出力（移行付き）

**ワークベンチ**（`demo/`、デスクトップ版の中身）
- 東財の全足種 + 複数ペイン + 逆順ローソク；14 種のインジケーター；前 / 後復権
- ギャップ帯は埋まった分だけ細くなり、表示数値も残り区間に追従；Floor Pivot 支撑・抵抗（7 本、粒度は自動で一段粗い）
- お気に入り + グループ（右クリックで移動）+ 統合検索；東財の無料相場、カスタム API、AKShare ブリッジ対応
- 中 / 英 UI、ダーク / ライトテーマ、JSON 入出力、WebDAV 同期、更新チェック

## クイックスタート

```bash
npm install lightweight-charts-drawing lightweight-charts
```

```typescript
import { createChart, CandlestickSeries } from 'lightweight-charts';
import { DrawingManager } from 'lightweight-charts-drawing';

const chart = createChart(document.getElementById('chart')!, { autoSize: true });
const series = chart.addSeries(CandlestickSeries);
series.setData(bars);

const drawings = new DrawingManager(chart, series, { magnet: 'weak' });
drawings.setTool('fib-retracement');
drawings.importJSON(localStorage.getItem('drawings') ?? '[]');
```

## ドキュメント

- [docs/TOOLS.md](docs/TOOLS.md) — 87 ツールの一覧
- [docs/API.md](docs/API.md) — `DrawingManager` 完全リファレンス
- [docs/WORKBENCH.md](docs/WORKBENCH.md) — ワークベンチ詳細（データソース / ギャップ / ピボット / デスクトップシェル）
- [CHANGELOG.md](CHANGELOG.md)

## ライセンス

MIT
