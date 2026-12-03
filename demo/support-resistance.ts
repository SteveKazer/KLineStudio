/**
 * Pivot-point support/resistance, the way a precious-metal terminal draws it:
 * one pivot (轴心点) from the last bar, three levels above and three below.
 *
 * The previous version clustered swing highs/lows, which produced levels with
 * no fixed relationship to each other: R2 could end up above R3 and the labels
 * had to be nudged around, so the numbers stopped matching their lines. The
 * classic floor-pivot formulas always satisfy R3 > R2 > R1 > P > S1 > S2 > S3,
 * so a label can sit exactly on its own line.
 */
import { LineStyle, type IChartApi, type ISeriesApi, type IPriceLine } from "lightweight-charts";
import type { Candle } from "./data";
import { t, type Lang } from "./i18n";
import { formatValue } from "./legend";

export type SRKind = "resistance" | "support" | "pivot";
export type SRLevel = { price: number; kind: SRKind; label: string; n: number };

/**
 * Floor pivots from the last completed bar: P = (H+L+C)/3, then the three
 * levels on each side. `perSide` keeps only R1..Rn / S1..Sn.
 */
export function computeSupportResistance(candles: Candle[], perSide: number, lang: Lang): SRLevel[] {
  if (candles.length < 2) return [];
  const last = candles[candles.length - 1];
  const high = Number(last.high);
  const low = Number(last.low);
  const close = Number(last.close);
  if (![high, low, close].every(Number.isFinite)) return [];

  const p = (high + low + close) / 3;
  const range = high - low;
  const raw: Array<{ price: number; kind: SRKind; n: number }> = [
    { price: p, kind: "pivot", n: 0 },
    { price: 2 * p - low, kind: "resistance", n: 1 },
    { price: p + range, kind: "resistance", n: 2 },
    { price: high + 2 * (p - low), kind: "resistance", n: 3 },
    { price: 2 * p - high, kind: "support", n: 1 },
    { price: p - range, kind: "support", n: 2 },
    { price: low - 2 * (high - p), kind: "support", n: 3 },
  ];

  const limit = Math.max(1, Math.min(3, Math.floor(perSide) || 3));
  const out: SRLevel[] = [];
  const tolerance = Math.max(Math.abs(close) * 0.0002, 1e-6);
  for (const level of raw) {
    if (level.kind !== "pivot" && level.n > limit) continue;
    if (!Number.isFinite(level.price)) continue;
    // A dead-flat bar collapses every level onto P; keep one label per price.
    if (out.some((seen) => Math.abs(seen.price - level.price) <= tolerance)) continue;
    out.push({
      price: level.price,
      kind: level.kind,
      n: level.n,
      label: level.kind === "pivot"
        ? t(lang, "pivotPoint")
        : t(lang, level.kind === "resistance" ? "resistance" : "support", { n: level.n }),
    });
  }
  // Top of the pane first, so the labels can be laid out without reordering.
  return out.sort((a, b) => b.price - a.price);
}

const RESISTANCE_COLOR = "#f23645";
const SUPPORT_COLOR = "#089981";
const PIVOT_COLOR = "#9aa0a6";

/**
 * The levels are price lines (dashed red / green, solid grey for the pivot).
 * Their numbers are plain text sitting ON the line at the left edge — no box,
 * no border, and nothing over the price scale on the right.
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
        color: level.kind === "resistance" ? RESISTANCE_COLOR
          : level.kind === "support" ? SUPPORT_COLOR : PIVOT_COLOR,
        lineWidth: 1,
        lineStyle: level.kind === "pivot" ? LineStyle.Solid : LineStyle.Dashed,
        // No axis label: the text on the left carries the number instead.
        axisLabelVisible: false,
        title: "",
      });
      this.lines.push(line);
    }
    this.draw();
    // The chart may not have laid out the new bars yet.
    requestAnimationFrame(this.redraw);
  }

  /**
   * One tag per level, vertically centred on its own line. The levels are
   * processed top to bottom and the cursor only ever moves down, so a label
   * can never jump above the line that sits above it (the R2 / R3 mix-up).
   */
  private draw(): void {
    if (!this.levels.length) {
      this.layer.replaceChildren();
      return;
    }
    const height = this.layer.clientHeight;
    if (!height) return;
    const TAG = 14;
    let cursor = 2;
    const fragment = document.createDocumentFragment();
    for (const level of this.levels) {
      const y = this.series.priceToCoordinate(level.price);
      if (y == null || y < 0 || y > height) continue;
      const top = Math.max(Math.round(y - TAG / 2), cursor);
      if (top > height - TAG) continue;
      cursor = top + TAG;
      const tag = document.createElement("div");
      tag.className = `sr-tag ${level.kind === "resistance" ? "res" : level.kind === "support" ? "sup" : "pivot"}`;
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
