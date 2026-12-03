/**
 * Pivot-point support/resistance, the way a precious-metal terminal draws it:
 * one pivot (轴心点) with a resistance above and a support below.
 *
 * The window matters more than the formula. Taking the high, low and close of
 * the *last* bar gives a range no wider than a single session, so on a 3,600
 * index every level landed inside 24 points and the seven lines were drawn on
 * top of each other. The window therefore starts at the last 20 bars and grows
 * to 60 / 120 / 250 until its range is at least 0.4% of the price — the
 * smallest span that keeps R1, P and S1 legibly apart on a 1,000 px pane.
 *
 * The classic floor-pivot formulas always satisfy R3 > R2 > R1 > P > S1 > S2 >
 * S3, so a label can sit exactly on its own line.
 */
import { LineStyle, type IChartApi, type ISeriesApi, type IPriceLine } from "lightweight-charts";
import type { Candle } from "./data";
import { t, type Lang } from "./i18n";
import { formatValue } from "./legend";

export type SRKind = "resistance" | "support" | "pivot";
export type SRLevel = { price: number; kind: SRKind; label: string; n: number };

/** Bars considered, smallest first. A window is kept once it is wide enough. */
const PIVOT_WINDOWS = [20, 60, 120, 250];
/** 0.4% of the price: below that R1/P/S1 collapse into one line. */
const MIN_RANGE_RATIO = 0.004;

export type PivotBasis = { high: number; low: number; close: number; bars: number };

/**
 * High, low and close of the window the levels are derived from: the last 20
 * bars, widened step by step until the range is big enough to be useful.
 */
export function pivotBasis(candles: Candle[]): PivotBasis | null {
  const total = candles.length;
  if (!total) return null;
  const close = Number(candles[total - 1].close);
  if (!Number.isFinite(close)) return null;
  const minRange = Math.abs(close) * MIN_RANGE_RATIO;

  let basis: PivotBasis | null = null;
  for (const span of PIVOT_WINDOWS) {
    const from = Math.max(0, total - span);
    let high = -Infinity;
    let low = Infinity;
    for (let i = from; i < total; i++) {
      const h = Number(candles[i].high);
      const l = Number(candles[i].low);
      if (Number.isFinite(h)) high = Math.max(high, h);
      if (Number.isFinite(l)) low = Math.min(low, l);
    }
    if (!Number.isFinite(high) || !Number.isFinite(low)) return null;
    basis = { high, low, close, bars: total - from };
    // Wide enough, or already looking at the whole series.
    if (high - low >= minRange || from === 0) break;
  }
  return basis;
}

const CN_ORDINALS = ["一", "二", "三"];

function levelLabel(kind: SRKind, n: number, lang: Lang): string {
  if (kind === "pivot") return t(lang, "pivotPoint");
  const key = kind === "resistance" ? "resistance" : "support";
  return lang === "zh"
    ? t(lang, key, { n: CN_ORDINALS[n - 1] ?? String(n) })
    : t(lang, key, { n: String(n) });
}

/**
 * Floor pivots: P = (H+L+C)/3, then the levels on each side. `perSide` keeps
 * only R1..Rn / S1..Sn.
 */
export function computeSupportResistance(candles: Candle[], perSide: number, lang: Lang): SRLevel[] {
  const basis = pivotBasis(candles);
  if (!basis) return [];
  const { high, low, close } = basis;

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
    // A dead-flat window collapses every level onto P; keep one label per price.
    if (out.some((seen) => Math.abs(seen.price - level.price) <= tolerance)) continue;
    out.push({
      price: level.price,
      kind: level.kind,
      n: level.n,
      label: levelLabel(level.kind, level.n, lang),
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
 * Their numbers are plain text sitting just above the line at the left edge —
 * no box, no border, and nothing over the price scale on the right.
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
   * One tag per level, sitting on top of its own line (bottom edge on the
   * line, like the pocket terminal). Levels are processed top to bottom and
   * the cursor only ever moves down, so a label can never jump above the line
   * that sits above it (the R2 / R3 mix-up).
   */
  private draw(): void {
    if (!this.levels.length) {
      this.layer.replaceChildren();
      return;
    }
    const height = this.layer.clientHeight;
    if (!height) return;
    const TAG = 14;
    let cursor = 0;
    const fragment = document.createDocumentFragment();
    for (const level of this.levels) {
      const y = this.series.priceToCoordinate(level.price);
      if (y == null || y < 0 || y > height) continue;
      // Bottom edge on the line: the number reads as a caption, not as a band
      // that hides the candles underneath.
      const top = Math.max(Math.round(y) - TAG + 1, cursor);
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
