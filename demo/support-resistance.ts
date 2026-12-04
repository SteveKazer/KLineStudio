/**
 * Support and resistance, drawn the way a charting terminal draws it: classic
 * floor pivots (轴心点 / 枢轴点).
 *
 * Seven fixed lines come out of one single bar — the last *completed* bar of
 * the pivot grain:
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
 * ── Which bar, on which chart ────────────────────────────────────────────────
 * Every level is a multiple of the measured bar's range, so the whole set is
 * always about two ranges wide. Measure a 5-minute chart on the previous
 * *5-minute* bar and the seven lines collapse into a 1-pixel hairline; measure
 * a monthly chart on the previous *month* and they collapse the same way,
 * because a single month is nothing on a chart that spans years. That is what
 * "the lines sit on top of each other" was.
 *
 * So each chart is measured one grain **up** — never its own bar:
 *
 *     1/2/3/5/10/15/20/30m, 1-4h, any custom minute/hour  ->  day
 *     1d  (and 2-5d)                                       ->  week / month
 *     1w  (2-3w)                                           ->  month / quarter
 *     1mo / 2mo                                            ->  quarter
 *     quarter (3mo) / half (6mo) / year                    ->  year
 *
 * One grain up is what keeps the set readable: on a daily chart the levels are
 * spread over a week, on a weekly chart over a month, on a yearly chart over a
 * year. The last bar of *that* grain is used, and the bar being formed right
 * now is not an input — "当天还没收盘的 K 不算".
 *
 * There is no "measure on the daily bar / weekly bar / monthly bar" switch any
 * more: the grain follows the chart, which is the only setting that cannot be
 * put into a contradictory state.
 */
import { LineStyle, type IChartApi, type ISeriesApi, type IPriceLine } from "lightweight-charts";
import type { Candle, PeriodSpec } from "./data";
import { t, type Lang } from "./i18n";
import { formatValue } from "./legend";

export type SRKind = "resistance" | "support" | "pivot";
export type SRLevel = { price: number; kind: SRKind; label: string; n: number };

/** The grain the measured bar belongs to. */
export type PivotGrain = "day" | "week" | "month" | "quarter" | "year";

const DAY = 86400;

export function resolvePivotGrain(period: PeriodSpec): PivotGrain {
  switch (period.unit) {
    case "m":
    case "h":
      return "day";
    case "d":
      return period.count <= 1 ? "week" : "month";
    case "w":
      return period.count <= 1 ? "month" : "quarter";
    default:
      // Monthly charts measure the previous quarter; a quarterly chart and
      // everything longer measure the previous whole year.
      return period.count < 3 ? "quarter" : "year";
  }
}

/** Start of the grain bucket `time` falls in, floored in UTC. */
export function grainStart(time: number, grain: PivotGrain): number {
  const d = new Date(time * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (grain === "day") return Date.UTC(y, m, d.getUTCDate()) / 1000;
  if (grain === "week") {
    // Monday-based, like every trading calendar.
    const back = (d.getUTCDay() + 6) % 7;
    return Date.UTC(y, m, d.getUTCDate() - back) / 1000;
  }
  if (grain === "month") return Date.UTC(y, m, 1) / 1000;
  if (grain === "quarter") return Date.UTC(y, m - (m % 3), 1) / 1000;
  return Date.UTC(y, 0, 1) / 1000;
}

/** Start of the bucket right after the one that starts at `start`. */
function grainNext(start: number, grain: PivotGrain): number {
  const d = new Date(start * 1000);
  if (grain === "day") return start + DAY;
  if (grain === "week") return start + 7 * DAY;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  if (grain === "month") return Date.UTC(y, m + 1, 1) / 1000;
  if (grain === "quarter") return Date.UTC(y, m + 3, 1) / 1000;
  return Date.UTC(y + 1, 0, 1) / 1000;
}

/** 15:00 UTC+8, in seconds after midnight UTC of the bar's date. */
const SESSION_CLOSE = 7 * 3600;

/**
 * The moment a bucket stops changing: 15:00 Beijing on the last trading day of
 * the bucket. A week's last trading day is Friday, a month's is the last
 * calendar day, a quarter's and a year's are likewise. Using the *floored*
 * bucket start rather than the bar's own stamp means this works no matter
 * which day the upstream API stamps its weekly / monthly bars on.
 */
export function bucketClose(start: number, grain: PivotGrain): number {
  const tail = grain === "day" ? 1 : grain === "week" ? 3 : 1;
  return grainNext(start, grain) - tail * DAY + SESSION_CLOSE;
}

/** Whether the bucket that `time` falls in has stopped changing. */
export function barClosed(time: number, grain: PivotGrain, now: number): boolean {
  return now >= bucketClose(grainStart(time, grain), grain);
}

/**
 * Coarser bars built from daily ones: week / month / quarter / year candles
 * with the bucket's first day as their timestamp, the first open, the extreme
 * high and low, the last close and the summed volume.
 */
export function grainCandles(daily: Candle[], grain: PivotGrain): Candle[] {
  if (grain === "day") return daily;
  const out: Candle[] = [];
  let bucket = Number.NaN;
  let open = 0;
  let high = 0;
  let low = 0;
  let close = 0;
  let volume = 0;
  const flush = (): void => {
    if (!Number.isFinite(bucket)) return;
    const candle: Candle = { time: bucket as Candle["time"], open, high, low, close };
    if (volume) candle.volume = volume;
    out.push(candle);
  };
  for (const bar of daily) {
    const time = Number(bar.time);
    const o = Number(bar.open);
    const h = Number(bar.high);
    const l = Number(bar.low);
    const c = Number(bar.close);
    if (![time, o, h, l, c].every(Number.isFinite) || h < l) continue;
    const start = grainStart(time, grain);
    if (start !== bucket) {
      flush();
      bucket = start;
      open = o;
      high = h;
      low = l;
      close = c;
      volume = Number(bar.volume) || 0;
    } else {
      high = Math.max(high, h);
      low = Math.min(low, l);
      close = c;
      volume += Number(bar.volume) || 0;
    }
  }
  flush();
  return out;
}

/**
 * Whether a daily series reaches back far enough to measure the previous
 * bucket of `grain` completely. A 400-bar cache covers the week, month and
 * quarter grains; a yearly pivot needs about 500 sessions, and measuring it on
 * a shorter series would report a high and low the year never had.
 */
export function coversGrain(daily: Candle[], grain: PivotGrain, now = Date.now() / 1000): boolean {
  const first = Number(daily[0]?.time);
  if (!Number.isFinite(first)) return false;
  const previous = grainStart(grainStart(now, grain) - DAY, grain);
  return first <= previous;
}

/** High, low and close of the bar the pivots come from. */export type PivotBasis = { high: number; low: number; close: number; time: number; grain: PivotGrain };

/**
 * The last finished bar. Walking backwards rather than assuming `length - 2`
 * keeps the answer right after the close (when the last bar *is* finished) and
 * after hours (when it is not) without a state machine.
 */
export function pivotBasis(
  candles: Candle[],
  grain: PivotGrain = "day",
  now = Date.now() / 1000,
): PivotBasis | null {
  for (let i = candles.length - 1; i >= 0; i--) {
    const bar = candles[i];
    const time = Number(bar.time);
    const high = Number(bar.high);
    const low = Number(bar.low);
    const close = Number(bar.close);
    if (!Number.isFinite(time) || ![high, low, close].every(Number.isFinite) || high < low) continue;
    if (i === candles.length - 1 && !barClosed(time, grain, now)) continue;
    return { high, low, close, time, grain };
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
   * `basisBars` are the candles of the pivot grain (already grouped by
   * `grainCandles`) and `grain` says which bar of them to measure. An empty
   * `basisBars` means the basis data could not be loaded; drawing nothing beats
   * drawing a pivot from the wrong timeframe.
   */
  update(candles: Candle[], basisBars: Candle[], grain: PivotGrain, visible: boolean, lang: Lang): void {
    this.clear();
    if (!visible || !candles.length || !basisBars.length) return;
    const basis = pivotBasis(basisBars, grain);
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
   * Each tag sits just above its line (below it when the line hugs the top of
   * the pane). Levels never get skipped: when seven lines land within a few
   * pixels of each other the tags are packed with whatever spacing fits, even
   * if that means the texts graze each other — a crowded label beats a missing
   * one, and zooming in spreads them out again.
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
    rows.sort((a, b) => a.y - b.y);

    // Pack top to bottom. The step shrinks when the pane cannot offer every
    // tag its full height, but it never turns negative.
    const avail = height - TAG_HEIGHT;
    const step = rows.length > 1
      ? Math.min(TAG_HEIGHT + 1, Math.max(0, avail / (rows.length - 1)))
      : TAG_HEIGHT + 1;
    const tops: number[] = [];
    for (const { y } of rows) {
      let top = Math.round(y) - TAG_HEIGHT - 1;
      if (top < 0) top = Math.round(y) + 2;
      const prev = tops.length ? tops[tops.length - 1] : Number.NEGATIVE_INFINITY;
      if (top < prev + step) top = prev + step;
      tops.push(top);
    }
    // The pack may have run past the bottom of the pane; slide the whole stack
    // back up so the last tag stays inside.
    const overflow = tops.length ? tops[tops.length - 1] - avail : 0;
    if (overflow > 0) for (let i = 0; i < tops.length; i++) tops[i] = Math.max(0, tops[i] - overflow);

    const fragment = document.createDocumentFragment();
    rows.forEach(({ level }, i) => {
      const tag = document.createElement("div");
      tag.className = `sr-tag ${level.kind === "resistance" ? "res" : level.kind === "support" ? "sup" : "pivot"}`;
      tag.style.top = `${Math.round(tops[i])}px`;
      tag.textContent = `${level.label} ${formatValue(level.price)}`;
      fragment.append(tag);
    });
    this.layer.replaceChildren(fragment);
  }

  /**
   * Re-layout the tags in place, without re-creating the price lines. The
   * invert toggle flips the price scale and the lines with it instantly, but
   * no scroll, resize or crosshair event follows — without this the numbers
   * would sit at their pre-flip pixels until the mouse happened to move.
   */
  refresh(): void {
    if (this.levels.length) this.draw();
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
