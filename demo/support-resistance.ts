/**
 * Support and resistance, drawn the way a charting terminal draws it: classic
 * floor pivots (轴心点 / 枢轴点).
 *
 * Seven fixed lines come out of one single bar — the last *completed* bar of
 * the pivot period:
 *
 *     P  = (H + L + C) / 3
 *     R1 = 2P - L          S1 = 2P - H
 *     R2 = P + (H - L)     S2 = P - (H - L)
 *     R3 = H + 2(P - L)    S3 = L - 2(H - P)
 *
 * Nothing is averaged over 20 or 30 bars and no swing points are searched: a
 * 20-bar range is a weighted mean of two months of prices, which is why the old
 * pane printed a pivot ~100 points away from the terminal's.
 *
 * The bar being formed right now is not an input — "当天还没收盘的 K 不算".
 * On a daily chart during the session that means yesterday's finished bar; on a
 * weekly basis (what the pocket app is set to) it means last week's H/L/C.
 * Checked against the app on 2026-12-04: the previous week (11-24..11-28) has
 * H 3610.72 / L 3455.04 / C 3606.49, which gives exactly the numbers on its
 * chart — P 3557.42, R1 3659.79, R2 3713.10, R3 3815.47, S1 3504.11.
 */
import { LineStyle, type IChartApi, type ISeriesApi, type IPriceLine } from "lightweight-charts";
import type { Candle, PeriodSpec } from "./data";
import { t, type Lang } from "./i18n";
import { formatValue } from "./legend";

export type SRKind = "resistance" | "support" | "pivot";
export type SRLevel = { price: number; kind: SRKind; label: string; n: number };

/** The bar the pivots are measured on. */
export type PivotPeriod = "day" | "week" | "month";
/**
 * `auto` follows the chart: an intraday chart measures the previous *day*,
 * anything daily or longer measures its own bar. The pocket app instead keeps
 * a fixed weekly basis, which is why this is a setting rather than a rule.
 */
export type PivotPeriodChoice = "auto" | PivotPeriod;

export function resolvePivotPeriod(period: PeriodSpec, choice: PivotPeriodChoice = "auto"): PivotPeriod {
  if (choice !== "auto") return choice;
  if (period.unit === "w") return "week";
  if (period.unit === "mo") return "month";
  return "day";
}

/** 15:00 UTC+8, in seconds after the bar's opening timestamp. */
const SESSION_CLOSE = 7 * 3600;

/** Last moment of the month a bar opens in, at the same 15:00 close. */
function monthClose(time: number): number {
  const d = new Date(time * 1000);
  const nextMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
  return nextMonth - 86400 + SESSION_CLOSE;
}

/**
 * Whether the bar that opened at `time` has stopped changing. Only the newest
 * bar can still be forming, and only the newest bar needs this test.
 */
export function barClosed(time: number, period: PivotPeriod, now: number): boolean {
  if (period === "month") return now >= monthClose(time);
  const span = period === "week" ? 4 * 86400 : 0;
  return now >= time + span + SESSION_CLOSE;
}

/** High, low and close of the bar the pivots come from. */
export type PivotBasis = { high: number; low: number; close: number; time: number; period: PivotPeriod };

/**
 * The last finished bar. Walking backwards rather than assuming `length - 2`
 * keeps the answer right after the close (when the last bar *is* finished) and
 * after hours (when it is not) without a state machine.
 */
export function pivotBasis(
  candles: Candle[],
  period: PivotPeriod = "day",
  now = Date.now() / 1000,
): PivotBasis | null {
  for (let i = candles.length - 1; i >= 0; i--) {
    const bar = candles[i];
    const time = Number(bar.time);
    const high = Number(bar.high);
    const low = Number(bar.low);
    const close = Number(bar.close);
    if (!Number.isFinite(time) || ![high, low, close].every(Number.isFinite) || high < low) continue;
    if (i === candles.length - 1 && !barClosed(time, period, now)) continue;
    return { high, low, close, time, period };
  }
  return null;
}

/** The seven classic floor pivots. */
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

/** The pane's levels: R3 R2 R1 P S1 S2 S3, top to bottom. */
export function computeSupportResistance(basis: PivotBasis, lang: Lang): SRLevel[] {
  const p = floorPivots(basis);
  const rows: Array<{ price: number; kind: SRKind; n: number }> = [
    { price: p.r3, kind: "resistance", n: 3 },
    { price: p.r2, kind: "resistance", n: 2 },
    { price: p.r1, kind: "resistance", n: 1 },
    { price: p.pivot, kind: "pivot", n: 0 },
    { price: p.s1, kind: "support", n: 1 },
    { price: p.s2, kind: "support", n: 2 },
    { price: p.s3, kind: "support", n: 3 },
  ];
  const out: SRLevel[] = [];
  for (const row of rows) {
    if (!Number.isFinite(row.price)) continue;
    // A one-price bar (limit up / limit down, H = L = C) puts all seven values
    // on the same number: one line says it better than seven labels.
    if (out.some((seen) => Math.abs(seen.price - row.price) < 1e-6)) continue;
    out.push({ price: row.price, kind: row.kind, n: row.n, label: levelLabel(row.kind, row.n, lang) });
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
  /**
   * Dragging the price scale re-scales every level without touching the time
   * axis, so no range event fires and the tags would stay behind at their old
   * pixels. The library has no price-scale event, but a price scale move is
   * always followed by crosshair motion — comparing one level's coordinate
   * there is enough, and costs nothing while the mouse just moves.
   */
  private readonly followScale: () => void;
  private anchorY: number | null = null;
  private readonly resize: ResizeObserver | null;

  constructor(
    private readonly layer: HTMLElement,
    private readonly chart: IChartApi,
    private readonly series: ISeriesApi<"Candlestick">,
  ) {
    this.redraw = () => this.draw();
    this.followScale = () => {
      const anchor = this.levels[0];
      const y = anchor ? this.series.priceToCoordinate(anchor.price) : null;
      if (y !== null && this.anchorY !== null && Math.abs(y - this.anchorY) < 0.5) return;
      this.draw();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(this.redraw);
    chart.subscribeCrosshairMove(this.followScale);
    this.resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.draw());
    this.resize?.observe(layer);
  }

  /**
   * `basisBars` are the candles of the pivot period — the same array as
   * `candles` when the chart period already is that period — and `period` says
   * which bar of them to measure. An empty `basisBars` means the basis data
   * could not be loaded; drawing nothing beats drawing a pivot from the wrong
   * timeframe.
   */
  update(candles: Candle[], basisBars: Candle[], period: PivotPeriod, visible: boolean, lang: Lang): void {
    this.clear();
    if (!visible || !candles.length || !basisBars.length) return;
    const last = Number(candles[candles.length - 1]?.close);
    this.ref = Number.isFinite(last) ? last : 0;
    const basis = pivotBasis(basisBars, period);
    if (!basis) return;
    this.levels = computeSupportResistance(basis, lang);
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
   * in frees the space again. Levels are walked nearest-first so the number
   * a trader reads first is the one that keeps its slot.
   */
  private draw(): void {
    if (!this.levels.length) {
      this.layer.replaceChildren();
      return;
    }
    // The layer spans the whole chart, oscillator panes included; a level tag
    // belongs to the price pane and must not float over the volume bars.
    const paneHeight = this.chart.paneSize(0).height;
    const height = paneHeight > 0 ? Math.min(this.layer.clientHeight, paneHeight) : this.layer.clientHeight;
    if (!height) return;

    const rows: Array<{ level: SRLevel; y: number }> = [];
    for (const level of this.levels) {
      const y = this.series.priceToCoordinate(level.price);
      if (y == null || y < 0 || y > height) continue;
      rows.push({ level, y });
    }
    this.anchorY = this.series.priceToCoordinate(this.levels[0].price) ?? null;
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
    this.anchorY = null;
    this.layer.replaceChildren();
  }

  destroy(): void {
    this.clear();
    this.resize?.disconnect();
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.redraw);
    this.chart.unsubscribeCrosshairMove(this.followScale);
  }
}
