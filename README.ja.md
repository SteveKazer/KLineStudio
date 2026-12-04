# KLineStudio · K线工坊

**言語:** [中文](README.md) · [English](README.en.md) · **日本語** · [한국어](README.ko.md)

**[デスクトップ版ダウンロード](https://github.com/SteveKazer/KLineStudio/releases)** — Windows x64/arm64、macOS x64/arm64、Linux x64/arm64。

KLineStudio は [lightweight-charts](https://github.com/tradingview/lightweight-charts) v5 向けの
TradingView 風ペインティングツール群（87 種類）と、その上に構築したチャート
ターミナル（`demo/`）です。デスクトップ版は [Tauri 2](https://tauri.app) 製。

## チャートターミナルの機能

- **足種別** — 1m〜30m、1h〜4h、1d〜5d、1w〜3w、1mo/2mo/四半期/半年/年。任意の足数入力、複数ペイン、反転ローソク。
- **ギャップ（窓）** — 最大 3 本。帯は「その後のローソクが埋めていない残り」だけを描きます（上昇ギャップは上から、下降ギャップは下から細くなる）。表示数値も残りの未充足レンジに追従し、帯と常に一致します。0.01 のギャップでも 1px の帯で表示します。完全に埋まった窓は消えます。
- **サポート / レジスタンス** — 古典的ピボット（Floor Pivot）。1 本の確定足の H/L/C から 7 本の水準を一括計算：`P=(H+L+C)/3`、`R1=2P−L`、`R2=P+(H−L)`、`R3=H+2(P−L)`、`S1=2P−H`、`S2=P−(H−L)`、`S3=L−2(H−P)`。計測足は常に**表示足より一段大きい足種**（分足・時間足→前日、日足→先週、週足→先月、月足→四半期、四半期/半年/年足→前年）。「足が揃うと 7 本が 1 本に潰れる」問題をこれで回避しています。生成中の足は使いません。全水準にラベルを表示し、密集時は間隔を詰めてでも全件描画します。
- **インジケーター** — メイン：MA/BOLL/EXPMA/SAR、サブ：VOL/MACD/KDJ/RSI/BIAS/CCI/DMI/OBV/WR/PSY（各 8 本まで個別設定可能）。前複御・後複御対応。
- **ウォッチリスト** — 1 つの検索ボックスで全市場を横断検索、スター登録と騰落率表示、グループ折りたたみ・並べ替え。
- **ツール UI** — 各行にツールの形状プレビューを表示。行にホバーすると右側にクリック回数の説明を出します。
- **外観** — 既定はダーク。ライト / システム追従も選べ、スクロールバーもテーマ連動の細身スタイル。
- **WebDAV 同期** — デスクトップ版は Rust 側（`kline_http_request`）から直接通信するため CORS に阻まれません。アップロードは実行 URL と HTTP ステータスを表示し、親フォルダが無ければ MKCOL で自動作成します。**自動同期**（既定オフ）は変更のたびにワークスペースを送信します。
- **更新チェック** — 設定 → About に「更新を確認」ボタン。**自動更新**（既定オフ）を入れると起動時に GitHub の最新 `desktop-v*` リリースを 1 回確認し、新しければダウンロードページへ誘導します。

## データソース

既定は東方財富（East Money）の公開 API（キー不要、最小 1 分足）。内蔵シンボルは
A 株の主要 3 指数、検索で全銘柄を解決できます。設定 → データソースで
`Custom API`（`[{time,open,high,low,close}]` を返す HTTP テンプレート）か
**AKShare** に切り替え可能です。AKShare は Python 製ライブラリのため、同梱の
`tools/akshare_bridge.py`（標準ライブラリのみ・約 230 行）をローカルで起動して
`GET /kline?symbol=&period=&adjust=&limit=` として利用します：

```bash
pip install akshare
python tools/akshare_bridge.py          # http://127.0.0.1:8765
```

取得に失敗した場合は East Money → Tencent → キャッシュの順でフォールバックし、
ステータスバーにどれで応答したかを表示します。

## ライブラリとして使う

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
drawings.setTool('fib-retracement');          // ツールを武装
drawings.add({ kind: 'trend-line', points: [ /* ... */ ] });

drawings.exportJSON();  // 保存
drawings.importJSON('[]');                     // 復元
```

オプション・メソッド・イベントの詳細は [英語 README](README.en.md) と
[docs/TOOLS.md](docs/TOOLS.md) を参照してください。マウス操作は TradingView 準拠
（クリック配置、Shift で 45° 制限、Escape の段階的解除、Ctrl で複数選択、
タッチは 2 本指で配置キャンセル）。

## ビルド

```bash
npm run demo        # 開発サーバー
npm run build:demo  # dist-demo/
npm run desktop:dev # Tauri 開発
npm run desktop:build  # Tauri ビルド
```

デスクトップ版のリリースは `desktop-vX.Y.Z` タグで切り、6 走査
（Windows/macOS/Linux × x64/arm64）を同時ビルドします。

## License

MIT
