/** Pocket-metal style support/resistance levels derived from swing highs/lows. */
import { LineStyle, type ISeriesApi, type IPriceLine } from "lightweight-charts";
import type { Candle } from "./data";
import { t, type Lang } from "./i18n";

export type SRLevel = { price: number; resistance: boolean; label: string };

export function computeSupportResistance(candles: Candle[], max: number, lang: Lang): SRLevel[] {
  if (candles.length < 12) return [];
  const last = Number(candles[candles.length - 1].close);
  const recent = candles.slice(-180);
  const width = 3;
  const candidates: number[] = [];
  for (let i = width; i < recent.length - width; i++) {
    const window = recent.slice(i - width, i + width + 1);
    const high = Number(recent[i].high);
    const low = Number(recent[i].low);
    if (high >= Math.max(...window.map((c) => Number(c.high)))) candidates.push(high);
    if (low <= Math.min(...window.map((c) => Number(c.low)))) candidates.push(low);
  }
  candidates.sort((a, b) => a - b);
  const tolerance = Math.max(last * 0.003, 0.0001);
  const clusters: Array<{ sum: number; count: number }> = [];
  for (const price of candidates) {
    const prev = clusters[clusters.length - 1];
    if (prev && price - prev.sum / prev.count <= tolerance) {
      prev.sum += price;
      prev.count++;
    } else {
      clusters.push({ sum: price, count: 1 });
    }
  }
  const ranked = clusters
    .map((c) => ({ price: c.sum / c.count, touches: c.count, distance: Math.abs(c.sum / c.count - last) }))
    .sort((a, b) => b.touches - a.touches || a.distance - b.distance);
  // Pocket-metal style: keep a fixed number of resistance levels above the
  // last close and the same number of support levels below it. When swing
  // clusters are not enough, fill with the nearest traded high/low.
  const perSide = Math.max(1, Math.min(3, max));
  const above = ranked.filter((r) => r.price > last).slice(0, perSide);
  const below = ranked.filter((r) => r.price <= last).slice(0, perSide);
  const fill = (list: typeof ranked, prices: number[]) => {
    for (const price of prices) {
      if (list.length >= perSide) break;
      if (list.some((r) => Math.abs(r.price - price) <= tolerance)) continue;
      list.push({ price, touches: 0, distance: Math.abs(price - last) });
    }
  };
  fill(above, [...new Set(candles.map((c) => Number(c.high)))].filter((p) => p > last).sort((a, b) => a - b));
  fill(below, [...new Set(candles.map((c) => Number(c.low)))].filter((p) => p <= last).sort((a, b) => b - a));
  above.sort((a, b) => a.price - b.price);
  below.sort((a, b) => b.price - a.price);
  const label = (list: typeof ranked, resistance: boolean) => list.map((r, i) => ({
    price: r.price,
    resistance,
    label: t(lang, resistance ? "resistance" : "support", { n: i + 1 }),
  }));
  return [...label(above, true), ...label(below, false)];
}

export class SupportResistanceLayer {
  private lines: IPriceLine[] = [];

  constructor(private readonly series: ISeriesApi<"Candlestick">) {}

  update(candles: Candle[], count: number, visible: boolean, lang: Lang): void {
    this.clear();
    if (!visible) return;
    for (const level of computeSupportResistance(candles, count, lang)) {
      const line = this.series.createPriceLine({
        price: level.price,
        color: level.resistance ? "#f23645" : "#089981",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: level.label,
      });
      this.lines.push(line);
    }
  }

  clear(): void {
    for (const line of this.lines) this.series.removePriceLine(line);
    this.lines = [];
  }

  destroy(): void {
    this.clear();
  }
}
