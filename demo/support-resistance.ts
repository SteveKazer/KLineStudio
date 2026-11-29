/** Pocket-metal style support/resistance levels derived from swing highs/lows. */
import { LineStyle, type IChartApi, type ISeriesApi, type IPriceLine } from "lightweight-charts";
import type { Candle } from "./data";
import { t, type Lang } from "./i18n";
import { formatValue } from "./legend";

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

/**
 * The levels themselves are price lines (dashed, full width); their numbers are
 * printed as tags on the LEFT edge of the pane, because the right edge belongs
 * to the price scale and the axis labels used to cover it.
 */
export class SupportResistanceLayer {
  private lines: IPriceLine[] = [];
  private levels: SRLevel[] = [];
  private readonly redraw: () => void;
  private readonly resize: ResizeObserver | null;

  constructor(
    private readonly layer: HTMLElement,
    private readonly chart: IChartApi,
    private readonly series: ISeriesApi<"Candlestick">,
  ) {
    this.redraw = () => this.draw();
    chart.timeScale().subscribeVisibleLogicalRangeChange(this.redraw);
    this.resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.draw());
    this.resize?.observe(layer);
  }

  update(candles: Candle[], count: number, visible: boolean, lang: Lang): void {
    this.clear();
    if (!visible || !candles.length) return;
    this.levels = computeSupportResistance(candles, count, lang);
    for (const level of this.levels) {
      const line = this.series.createPriceLine({
        price: level.price,
        color: level.resistance ? "#f23645" : "#089981",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        // No axis label: the tag on the left carries the number instead.
        axisLabelVisible: false,
        title: "",
      });
      this.lines.push(line);
    }
    this.draw();
    // The chart may not have laid out the new bars yet.
    requestAnimationFrame(this.redraw);
  }

  /** Place one tag per level, nudged down so two nearby levels never collide. */
  private draw(): void {
    if (!this.levels.length) {
      this.layer.replaceChildren();
      return;
    }
    const height = this.layer.clientHeight;
    if (!height) return;
    const used: Array<[number, number]> = [];
    const fragment = document.createDocumentFragment();
    for (const level of this.levels) {
      const y = this.series.priceToCoordinate(level.price);
      if (y == null || y < 2 || y > height - 2) continue;
      let top = Math.round(y) - 8;
      for (let guard = 0; guard < 20; guard++) {
        const clash = used.find(([a, b]) => top + 17 > a && top < b);
        if (!clash) break;
        top = clash[1] + 1;
      }
      if (top < 2 || top > height - 17) continue;
      used.push([top, top + 17]);
      const tag = document.createElement("div");
      tag.className = `sr-tag ${level.resistance ? "res" : "sup"}`;
      tag.style.top = `${top}px`;
      tag.textContent = `${level.label} ${formatValue(level.price)}`;
      fragment.append(tag);
    }
    this.layer.replaceChildren(fragment);
  }

  clear(): void {
    for (const line of this.lines) this.series.removePriceLine(line);
    this.lines = [];
    this.levels = [];
    this.layer.replaceChildren();
  }

  destroy(): void {
    this.clear();
    this.resize?.disconnect();
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.redraw);
  }
}
