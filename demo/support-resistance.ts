/**
 * Support and resistance, drawn the way a charting terminal does it.
 *
 * Two separate ideas are used here, because they answer different questions:
 *
 *  1. 波段拐点 (swing points) — the actual support/resistance *levels*.
 *     A bar is a swing low when its low is under the lows of the three bars on
 *     each side (three per side is the usual default), and a swing high when
 *     its high is above the highs on both sides. Only the last 50 bars are
 *     scanned, which at 5m/15m covers a few sessions and at 1d covers a couple
 *     of months. Nearby pivots are then merged into one cluster, so a level is
 *     "where price turned three times", not "one particular bar".
 *
 *  2. 枢轴点 (floor pivot) — a single reference line from the *previous
 *     completed* bar: P = (H+L+C)/3. This is what the pocket terminal prints as
 *     轴心点, and it must use the previous bar, not a 20-bar range: taking the
 *     range of 20 bars gives a weighted average of two months of prices, which
 *     is why our number (3606) was ~50 points away from the correct 3557.
 *
 * The swing levels are what gets drawn as 第一/第二/第三 压力 and 支撑; the pivot
 * is the grey reference line in between. A side with fewer confirmed turns is
 * topped up from the classic pivot ladder (R2/R3, S2/S3) so the panel always
 * has three lines per side. They cannot collapse onto each other: swing points
 * are real turning prices, and any level closer than 0.2% to another is
 * dropped rather than drawn as a second label on the same line.
 */
import { LineStyle, type IChartApi, type ISeriesApi, type IPriceLine } from "lightweight-charts";
import type { Candle } from "./data";
import { t, type Lang } from "./i18n";
import { formatValue } from "./legend";

export type SRKind = "resistance" | "support" | "pivot";
export type SRLevel = { price: number; kind: SRKind; label: string; n: number };

/** Bars on each side that must be lower / higher to confirm a turn. */
export const SWING_WING = 3;
/** How far back the swings are searched, in bars of the current period. */
export const SWING_LOOKBACK = 50;

/**
 * The same idea, sized to the period. 50 bars is two months on a daily chart
 * (good) but two days on 15m, where a single rally owns the whole window and
 * the "nearest" level ends up 2 points from the price. Short periods get the
 * shorter window traders actually use.
 */
export function swingLookback(period?: { unit?: string }): number {
  if (period?.unit === "m") return 25;
  if (period?.unit === "h") return 35;
  return SWING_LOOKBACK;
}
/**
 * Two turns closer than this fraction of the price belong to the same level.
 * 0.6% of a 3,600 index is ~22 points — the width of a real intraday shelf.
 */
export const CLUSTER_TOL_RATIO = 0.006;
/** Levels closer than this are the same line; only one label is drawn. */
const DEDUPE_RATIO = 0.002;

export type Swing = { index: number; price: number };
export type LevelCluster = { price: number; touches: number; last: number };

/**
 * Swing highs and lows over the last `lookback` bars. A bar needs `wing` bars
 * on both sides, so the newest `wing` bars can never be a confirmed turn.
 * Ties are broken to keep one pivot per flat top / bottom instead of a run of
 * duplicates: equal highs on the left belong to the earlier bar, equal highs
 * on the right to the later one.
 */
export function findSwings(
  candles: Candle[],
  wing = SWING_WING,
  lookback = SWING_LOOKBACK,
): { highs: Swing[]; lows: Swing[] } {
  const total = candles.length;
  const highs: Swing[] = [];
  const lows: Swing[] = [];
  if (total < wing * 2 + 1) return { highs, lows };
  const from = Math.max(wing, total - lookback);
  const to = total - wing - 1;

  for (let i = from; i <= to; i++) {
    const h = Number(candles[i].high);
    const l = Number(candles[i].low);
    if (!Number.isFinite(h) || !Number.isFinite(l)) continue;
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= wing; k++) {
      const left = candles[i - k];
      const right = candles[i + k];
      if (Number(left.high) >= h || Number(right.high) > h) isHigh = false;
      if (Number(left.low) <= l || Number(right.low) < l) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) highs.push({ index: i, price: h });
    if (isLow) lows.push({ index: i, price: l });
  }
  return { highs, lows };
}

/**
 * Greedy price clustering: walk the pivots from low to high and keep adding to
 * the open cluster while the gap stays inside `tolerance`. The cluster price is
 * the mean of its members, so a level sits in the middle of the turns that
 * formed it rather than on the first one.
 */
export function clusterLevels(points: Swing[], tolerance: number): LevelCluster[] {
  if (!points.length) return [];
  const sorted = [...points].sort((a, b) => a.price - b.price);
  const tol = Math.max(tolerance, 1e-9);
  const out: LevelCluster[] = [];
  let sum = sorted[0].price;
  let count = 1;
  let last = sorted[0].index;
  let anchor = sorted[0].price;

  for (let i = 1; i < sorted.length; i++) {
    const point = sorted[i];
    if (point.price - anchor <= tol) {
      sum += point.price;
      count++;
      last = Math.max(last, point.index);
      continue;
    }
    out.push({ price: sum / count, touches: count, last });
    sum = point.price;
    count = 1;
    last = point.index;
    anchor = point.price;
  }
  out.push({ price: sum / count, touches: count, last });
  return out;
}

/** High, low and close of the previous completed bar — the floor-pivot input. */
export type PivotBasis = { high: number; low: number; close: number; bars: number };

export function pivotBasis(candles: Candle[]): PivotBasis | null {
  const total = candles.length;
  if (!total) return null;
  // The last bar is the one being formed; the pivot is defined on the last
  // *finished* period. With a single bar there is nothing else to use.
  const index = total > 1 ? total - 2 : total - 1;
  const bar = candles[index];
  const high = Number(bar.high);
  const low = Number(bar.low);
  const close = Number(bar.close);
  if (![high, low, close].every(Number.isFinite) || high < low) return null;
  return { high, low, close, bars: 1 };
}

/** Classic floor pivots, used as the fallback and for the axis line. */
export function floorPivots(basis: PivotBasis): {
  pivot: number; r1: number; r2: number; r3: number; s1: number; s2: number; s3: number;
} {
  const { high, low, close } = basis;
  const pivot = (high + low + close) / 3;
  const range = high - low;
  return {
    pivot,
    r1: 2 * pivot - low,
    r2: pivot + range,
    r3: high + 2 * (pivot - low),
    s1: 2 * pivot - high,
    s2: pivot - range,
    s3: low - 2 * (high - pivot),
  };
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
 * The levels shown on the pane: up to `perSide` swing clusters on each side of
 * the last close, plus the floor pivot. A side with no confirmed swing falls
 * back to the classic R1 / S1 measured from the previous bar, so the pane is
 * never missing half of its pair.
 */
export function computeSupportResistance(
  candles: Candle[],
  perSide: number,
  lang: Lang,
  lookback = SWING_LOOKBACK,
): SRLevel[] {
  const basis = pivotBasis(candles);
  if (!basis) return [];
  const last = Number(candles[candles.length - 1].close);
  const ref = Number.isFinite(last) ? last : basis.close;
  // Tolerance follows the instrument, not just the price: 0.6% of a 3,600
  // index is 22 points, which on a 15-minute chart (whole range ~20 points)
  // would merge every turn into one level. The window's own range caps it.
  const recent = candles.slice(-lookback);
  const highs = recent.map((c) => Number(c.high)).filter(Number.isFinite);
  const lows = recent.map((c) => Number(c.low)).filter(Number.isFinite);
  const span = highs.length && lows.length ? Math.max(...highs) - Math.min(...lows) : NaN;
  const tolerance = Math.max(
    Math.abs(ref) * 0.001,
    Math.min(Math.abs(ref) * CLUSTER_TOL_RATIO, Number.isFinite(span) ? span * 0.12 : Infinity),
  );
  const pivots = floorPivots(basis);

  const swings = findSwings(candles, SWING_WING, lookback);
  const supports = clusterLevels(swings.lows, tolerance)
    .filter((c) => c.price < ref)
    .sort((a, b) => b.price - a.price);
  const resistances = clusterLevels(swings.highs, tolerance)
    .filter((c) => c.price > ref)
    .sort((a, b) => a.price - b.price);

  const limit = Math.max(1, Math.min(3, Math.floor(perSide) || 1));
  const gap = Math.max(Math.abs(ref) * DEDUPE_RATIO, 1e-6);

  /**
   * Three per side needs three confirmed turns, and a quiet window often has
   * only two. Widening the scan to 250 bars finds the older highs and lows
   * instead of leaving a side with a gap; the near window is searched first so
   * the closest levels keep their numbers.
   */
  const widen = (): { highs: number[]; lows: number[] } => {
    const wide = findSwings(candles, SWING_WING, Math.max(lookback * 5, 250));
    return {
      highs: clusterLevels(wide.highs, tolerance).filter((c) => c.price > ref)
        .sort((a, b) => a.price - b.price).map((c) => c.price),
      lows: clusterLevels(wide.lows, tolerance).filter((c) => c.price < ref)
        .sort((a, b) => b.price - a.price).map((c) => c.price),
    };
  };
  const needWide = resistances.length < limit || supports.length < limit;
  const wide = needWide ? widen() : { highs: [] as number[], lows: [] as number[] };
  const wideRes = resistances.length >= limit ? [] : wide.highs;
  const wideSup = supports.length >= limit ? [] : wide.lows;

  /**
   * Nearest levels first, one per price, at most `limit`.
   *
   * Swings fill the slots first — they are the turns a trader actually drew,
   * so a formula value must not push one off the chart. The pivot ladder only
   * tops up a side that has fewer confirmed turns. After the set is decided it
   * is re-sorted by distance, so 第二压力 is always closer than 第三压力 no
   * matter which source each level came from. `gap` drops a fallback that
   * landed on a swing, so a level is never drawn twice.
   */
  const buildSide = (swingPrices: number[], ladder: number[], above: boolean): number[] => {
    const chosen: number[] = [];
    const take = (price: number): void => {
      if (!Number.isFinite(price)) return;
      if (above ? price <= ref : price >= ref) return;
      // A level one tick away from the close is not a level: its line would
      // sit on top of the candles and its label would fight the price.
      if (Math.abs(price - ref) < gap) return;
      if (chosen.some((seen) => Math.abs(seen - price) <= gap)) return;
      chosen.push(price);
    };
    for (const price of [...swingPrices, ...ladder]) {
      if (chosen.length >= limit) break;
      take(price);
    }
    return chosen.sort((a, b) => (above ? a - b : b - a));
  };

  const resistances3 = buildSide(
    [...resistances.map((c) => c.price), ...wideRes],
    [pivots.r1, pivots.r2, pivots.r3],
    true,
  );
  const supports3 = buildSide(
    [...supports.map((c) => c.price), ...wideSup],
    [pivots.s1, pivots.s2, pivots.s3],
    false,
  );

  const raw: Array<{ price: number; kind: SRKind; n: number }> = [
    { price: pivots.pivot, kind: "pivot", n: 0 },
  ];
  for (let i = 0; i < limit; i++) {
    if (resistances3[i] !== undefined) {
      raw.push({ price: resistances3[i], kind: "resistance", n: i + 1 });
    }
    if (supports3[i] !== undefined) {
      raw.push({ price: supports3[i], kind: "support", n: i + 1 });
    }
  }

  const out: SRLevel[] = [];
  for (const level of raw) {
    if (!Number.isFinite(level.price)) continue;
    const price = level.price;
    const label = levelLabel(level.kind, level.n, lang);
    const duplicate = out.findIndex((seen) => Math.abs(seen.price - price) <= gap);
    if (duplicate >= 0) {
      // Two labels on one line read as one level with the wrong name. A swing
      // level is the one a trader drew, so it takes the place of the pivot.
      if (out[duplicate].kind === "pivot" && level.kind !== "pivot") {
        out[duplicate] = { price, kind: level.kind, n: level.n, label };
      }
      continue;
    }
    out.push({ price, kind: level.kind, n: level.n, label });
  }
  return out.sort((a, b) => b.price - a.price);
}

const RESISTANCE_COLOR = "#f23645";
const SUPPORT_COLOR = "#089981";
const PIVOT_COLOR = "#9aa0a6";
const TAG_HEIGHT = 12;

/**
 * The levels are price lines (dashed red / green, solid grey for the pivot).
 * Their numbers are plain text sitting just *above* the line at the left edge:
 * no box, no background, no border — nothing that would cover the line itself
 * or the candles behind it.
 */
export class SupportResistanceLayer {
  private lines: IPriceLine[] = [];
  private levels: SRLevel[] = [];
  /** Last close, only used to decide which label gets the space first. */
  private ref = 0;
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

  update(candles: Candle[], count: number, visible: boolean, lang: Lang, lookback = SWING_LOOKBACK): void {
    this.clear();
    if (!visible || !candles.length) return;
    const last = Number(candles[candles.length - 1]?.close);
    this.ref = Number.isFinite(last) ? last : 0;
    this.levels = computeSupportResistance(candles, count, lang, lookback);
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
   * One tag per level, with no box behind it.
   *
   * Each tag tries the space just above its line first, then just below it.
   * A candidate is accepted only if it overlaps no other tag and covers no
   * level line — that second rule is what the old filled boxes broke. When
   * both candidates fail the number is skipped; its line stays, and zooming
   * in frees the space again. Levels are walked top to bottom so the numbers
   * keep their price order.
   */
  private draw(): void {
    if (!this.levels.length) {
      this.layer.replaceChildren();
      return;
    }
    const height = this.layer.clientHeight;
    if (!height) return;

    const rows: Array<{ level: SRLevel; y: number }> = [];
    for (const level of this.levels) {
      const y = this.series.priceToCoordinate(level.price);
      if (y == null || y < 0 || y > height) continue;
      rows.push({ level, y });
    }
    // Nearest level first. When the three-per-side set is dense the pane
    // cannot hold every number, and the one a trader reads first is the level
    // next to the price — so it must not be the one that loses its slot.
    rows.sort((a, b) => Math.abs(a.level.price - this.ref) - Math.abs(b.level.price - this.ref));

    const placed: Array<{ top: number; bottom: number }> = [];
    const fragment = document.createDocumentFragment();
    for (const { level, y } of rows) {
      let top: number | null = null;
      for (const candidate of [Math.round(y) - TAG_HEIGHT - 1, Math.round(y) + 2]) {
        if (candidate < 0 || candidate + TAG_HEIGHT > height) continue;
        if (placed.some((box) => candidate < box.bottom && candidate + TAG_HEIGHT > box.top)) continue;
        if (rows.some((row) => candidate <= row.y && row.y < candidate + TAG_HEIGHT)) continue;
        top = candidate;
        break;
      }
      if (top === null) continue;
      placed.push({ top, bottom: top + TAG_HEIGHT });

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
