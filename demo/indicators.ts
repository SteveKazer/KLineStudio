/** Chart indicators with editable parameters. Separates calculation from drawing. */
import { HistogramSeries, LineSeries, type IChartApi, type ISeriesApi, type SeriesType } from "lightweight-charts";
import type { Candle } from "./data";
import type { Lang } from "./i18n";
// legend.ts only imports types from this module, so there is no runtime cycle.
import { formatValue, formatVolume } from "./legend";

export const MAX_MA_LINES = 8;

export type MaLine = { enabled: boolean; period: number };

export type IndicatorConfig = {
  ma: { enabled: boolean; lines: MaLine[] };
  boll: { enabled: boolean; period: number; mult: number };
  expma: { enabled: boolean; fast: number; slow: number };
  sar: { enabled: boolean; step: number; max: number };
  volume: { enabled: boolean };
  macd: { enabled: boolean; fast: number; slow: number; signal: number };
  kdj: { enabled: boolean; period: number; k: number; d: number };
  rsi: { enabled: boolean; period: number };
  bias: { enabled: boolean; period: number };
  cci: { enabled: boolean; period: number };
  dmi: { enabled: boolean; period: number };
  obv: { enabled: boolean };
  wr: { enabled: boolean; period: number };
  psy: { enabled: boolean; period: number };
};

export const MAIN_INDICATORS = ["ma", "boll", "expma", "sar"] as const;
export const SUB_INDICATORS = ["volume", "macd", "kdj", "rsi", "bias", "cci", "dmi", "obv", "wr", "psy"] as const;

export type ParamDef = { key: string; labelKey: string; min: number; max: number; float?: boolean };
export type IndicatorMeta = {
  key: keyof IndicatorConfig;
  nameKey: string;
  slot: "main" | "sub";
  params: ParamDef[];
  special?: "ma";
};

/** Drives the settings dialog so every indicator gets its own parameter row. */
export const INDICATOR_META: IndicatorMeta[] = [
  { key: "ma", nameKey: "ma", slot: "main", params: [], special: "ma" },
  { key: "boll", nameKey: "boll", slot: "main", params: [
    { key: "period", labelKey: "periodParam", min: 2, max: 250 },
    { key: "mult", labelKey: "sigma", min: 1, max: 10 },
  ] },
  { key: "expma", nameKey: "expma", slot: "main", params: [
    { key: "fast", labelKey: "fast", min: 2, max: 200 },
    { key: "slow", labelKey: "slow", min: 3, max: 400 },
  ] },
  { key: "sar", nameKey: "sar", slot: "main", params: [
    { key: "step", labelKey: "step", min: 0.01, max: 0.2, float: true },
    { key: "max", labelKey: "maxStep", min: 0.1, max: 0.9, float: true },
  ] },
  { key: "volume", nameKey: "volume", slot: "sub", params: [] },
  { key: "macd", nameKey: "macd", slot: "sub", params: [
    { key: "fast", labelKey: "fast", min: 2, max: 200 },
    { key: "slow", labelKey: "slow", min: 3, max: 400 },
    { key: "signal", labelKey: "signal", min: 2, max: 100 },
  ] },
  { key: "kdj", nameKey: "kdj", slot: "sub", params: [
    { key: "period", labelKey: "periodParam", min: 2, max: 100 },
    { key: "k", labelKey: "kValue", min: 2, max: 50 },
    { key: "d", labelKey: "dValue", min: 2, max: 50 },
  ] },
  { key: "rsi", nameKey: "rsi", slot: "sub", params: [{ key: "period", labelKey: "periodParam", min: 2, max: 200 }] },
  { key: "bias", nameKey: "bias", slot: "sub", params: [{ key: "period", labelKey: "periodParam", min: 2, max: 250 }] },
  { key: "cci", nameKey: "cci", slot: "sub", params: [{ key: "period", labelKey: "periodParam", min: 2, max: 250 }] },
  { key: "dmi", nameKey: "dmi", slot: "sub", params: [{ key: "period", labelKey: "periodParam", min: 2, max: 250 }] },
  { key: "obv", nameKey: "obv", slot: "sub", params: [] },
  { key: "wr", nameKey: "wr", slot: "sub", params: [{ key: "period", labelKey: "periodParam", min: 2, max: 250 }] },
  { key: "psy", nameKey: "psy", slot: "sub", params: [{ key: "period", labelKey: "periodParam", min: 2, max: 250 }] },
];

const MA_COLORS = ["#f5a623", "#2962ff", "#b07cff", "#00bcd4", "#ff6b6b", "#8bc34a", "#ff4081", "#795548"];

function defaultMaLines(period?: number): MaLine[] {
  const base = Math.max(2, Math.min(500, period ?? 5));
  const values = [base, base * 2, base * 4, 30, 60, 120, 250, 500];
  return Array.from({ length: MAX_MA_LINES }, (_, i) => ({
    enabled: i < 3,
    period: Math.max(2, Math.min(500, values[i])),
  }));
}

export function defaultIndicators(): IndicatorConfig {
  return {
    ma: { enabled: true, lines: defaultMaLines() },
    boll: { enabled: false, period: 20, mult: 2 },
    expma: { enabled: false, fast: 12, slow: 50 },
    sar: { enabled: false, step: 0.02, max: 0.2 },
    volume: { enabled: true },
    macd: { enabled: true, fast: 12, slow: 26, signal: 9 },
    kdj: { enabled: false, period: 9, k: 3, d: 3 },
    rsi: { enabled: false, period: 14 },
    bias: { enabled: false, period: 12 },
    cci: { enabled: false, period: 14 },
    dmi: { enabled: false, period: 14 },
    obv: { enabled: false },
    wr: { enabled: false, period: 14 },
    psy: { enabled: false, period: 12 },
  };
}

export function normalizeIndicators(value: unknown): IndicatorConfig {
  const d = defaultIndicators();
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const group = (key: string): Record<string, unknown> => {
    const g = raw[key];
    return g && typeof g === "object" ? (g as Record<string, unknown>) : {};
  };
  const num = (v: unknown, fb: number, min: number, max: number, float = false): number => {
    if (v == null || v === "") return fb;
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    const clamped = Math.max(min, Math.min(max, n));
    return float ? Math.round(clamped * 100) / 100 : Math.floor(clamped);
  };
  const enabled = (key: string, fb: boolean): boolean => {
    const v = group(key).enabled;
    return typeof v === "boolean" ? v : fb;
  };
  const param = (key: string, name: string, fb: number, min: number, max: number, float = false): number =>
    num(group(key)[name], fb, min, max, float);

  const maRaw = group("ma");
  let lines = defaultMaLines();
  const maRows = maRaw.lines as unknown;
  if (Array.isArray(maRows)) {
    lines = Array.from({ length: MAX_MA_LINES }, (_, i) => {
      const row = maRows[i] as Record<string, unknown> | undefined;
      return {
        enabled: typeof row?.enabled === "boolean" ? row.enabled : d.ma.lines[i].enabled,
        period: num(row?.period, d.ma.lines[i].period, 2, 500),
      };
    });
  } else if (maRaw.period !== undefined) {
    // Legacy v2 snapshot: one MA period driving three lines.
    lines = defaultMaLines(num(maRaw.period, 5, 2, 250));
  }

  return {
    ma: { enabled: enabled("ma", d.ma.enabled), lines },
    boll: {
      enabled: enabled("boll", d.boll.enabled),
      period: param("boll", "period", d.boll.period, 2, 250),
      mult: param("boll", "mult", d.boll.mult, 1, 10),
    },
    expma: {
      enabled: enabled("expma", d.expma.enabled),
      fast: param("expma", "fast", d.expma.fast, 2, 200),
      slow: param("expma", "slow", d.expma.slow, 3, 400),
    },
    sar: {
      enabled: enabled("sar", d.sar.enabled),
      step: param("sar", "step", d.sar.step, 0.01, 0.2, true),
      max: param("sar", "max", d.sar.max, 0.1, 0.9, true),
    },
    volume: { enabled: enabled("volume", d.volume.enabled) },
    macd: {
      enabled: enabled("macd", d.macd.enabled),
      fast: param("macd", "fast", d.macd.fast, 2, 200),
      slow: param("macd", "slow", d.macd.slow, 3, 400),
      signal: param("macd", "signal", d.macd.signal, 2, 100),
    },
    kdj: {
      enabled: enabled("kdj", d.kdj.enabled),
      period: param("kdj", "period", d.kdj.period, 2, 100),
      k: param("kdj", "k", d.kdj.k, 2, 50),
      d: param("kdj", "d", d.kdj.d, 2, 50),
    },
    rsi: { enabled: enabled("rsi", d.rsi.enabled), period: param("rsi", "period", d.rsi.period, 2, 200) },
    bias: { enabled: enabled("bias", d.bias.enabled), period: param("bias", "period", d.bias.period, 2, 250) },
    cci: { enabled: enabled("cci", d.cci.enabled), period: param("cci", "period", d.cci.period, 2, 250) },
    dmi: { enabled: enabled("dmi", d.dmi.enabled), period: param("dmi", "period", d.dmi.period, 2, 250) },
    obv: { enabled: enabled("obv", d.obv.enabled) },
    wr: { enabled: enabled("wr", d.wr.enabled), period: param("wr", "period", d.wr.period, 2, 250) },
    psy: { enabled: enabled("psy", d.psy.enabled), period: param("psy", "period", d.psy.period, 2, 250) },
  };
}

type Nullable = Array<number | null>;

function sma(values: number[], period: number): Nullable {
  const out: Nullable = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (const value of values) { prev = value * k + prev * (1 - k); out.push(prev); }
  return out;
}

function stddev(values: number[], period: number): Nullable {
  const out: Nullable = [];
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) { out.push(null); continue; }
    const window = values.slice(i - period + 1, i + 1);
    const mean = window.reduce((a, b) => a + b, 0) / period;
    out.push(Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / period));
  }
  return out;
}

function rsi(values: number[], period: number): Nullable {
  const out: Nullable = [];
  if (values.length <= period) return values.map(() => null);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    gain += Math.max(0, diff);
    loss += Math.max(0, -diff);
  }
  gain /= period; loss /= period;
  const calc = () => (gain === 0 && loss === 0 ? 50 : loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  for (let i = 0; i < values.length; i++) {
    if (i < period) { out.push(null); continue; }
    if (i > period) {
      const diff = values[i] - values[i - 1];
      gain = (gain * (period - 1) + Math.max(0, diff)) / period;
      loss = (loss * (period - 1) + Math.max(0, -diff)) / period;
    }
    out.push(calc());
  }
  return out;
}

function kdj(candles: Candle[], period: number, kSmooth: number, dSmooth: number): { k: Nullable; d: Nullable; j: Nullable } {
  const kArr: Nullable = [];
  const dArr: Nullable = [];
  const jArr: Nullable = [];
  let prevK = 50;
  let prevD = 50;
  for (let i = 0; i < candles.length; i++) {
    if (i < period - 1) { kArr.push(null); dArr.push(null); jArr.push(null); continue; }
    const slice = candles.slice(i - period + 1, i + 1);
    const high = Math.max(...slice.map((c) => Number(c.high)));
    const low = Math.min(...slice.map((c) => Number(c.low)));
    const rsv = high === low ? 50 : ((Number(candles[i].close) - low) / (high - low)) * 100;
    prevK = ((kSmooth - 1) * prevK + rsv) / kSmooth;
    prevD = ((dSmooth - 1) * prevD + prevK) / dSmooth;
    kArr.push(prevK); dArr.push(prevD); jArr.push(3 * prevK - 2 * prevD);
  }
  return { k: kArr, d: dArr, j: jArr };
}

/** Parabolic SAR: two series so rising/falling phases can use distinct colours. */
function sar(candles: Candle[], step: number, max: number): { up: Nullable; down: Nullable } {
  const up: Nullable = [];
  const down: Nullable = [];
  if (!candles.length) return { up, down };
  let rising = true;
  let sarValue = Number(candles[0].low);
  let ep = Number(candles[0].high);
  let af = step;
  for (let i = 0; i < candles.length; i++) {
    sarValue += af * (ep - sarValue);
    const high = Number(candles[i].high);
    const low = Number(candles[i].low);
    if (rising) {
      if (low < sarValue) { rising = false; sarValue = ep; ep = low; af = step; }
      else if (high > ep) { ep = high; af = Math.min(max, af + step); }
    } else {
      if (high > sarValue) { rising = true; sarValue = ep; ep = high; af = step; }
      else if (low < ep) { ep = low; af = Math.min(max, af + step); }
    }
    up.push(rising ? sarValue : null);
    down.push(rising ? null : sarValue);
  }
  return { up, down };
}

function bias(candles: Candle[], period: number): Nullable {
  const closes = candles.map((c) => Number(c.close));
  const ma = sma(closes, period);
  return closes.map((c, i) => ma[i] == null || ma[i] === 0 ? null : ((c - ma[i]!) / ma[i]!) * 100);
}

function cci(candles: Candle[], period: number): Nullable {
  const tp = candles.map((c) => (Number(c.high) + Number(c.low) + Number(c.close)) / 3);
  const ma = sma(tp, period);
  return tp.map((v, i) => {
    if (ma[i] == null || i < period - 1) return null;
    const window = tp.slice(i - period + 1, i + 1);
    const mean = ma[i]!;
    const md = window.reduce((a, b) => a + Math.abs(b - mean), 0) / period;
    return md === 0 ? 0 : (v - mean) / (0.015 * md);
  });
}

/** Wilder smoothing (RMA) used by DMI. */
function wilder(values: number[], period: number): number[] {
  const out: number[] = [];
  let prev = 0;
  for (let i = 0; i < values.length; i++) {
    prev = i < period ? prev + values[i] / period : (prev * (period - 1) + values[i]) / period;
    out.push(i >= period - 1 ? prev : Number.NaN);
  }
  return out;
}

function dmi(candles: Candle[], period: number): { pdi: Nullable; mdi: Nullable; adx: Nullable } {
  const len = candles.length;
  const blank: Nullable = candles.map(() => null);
  if (len <= period) return { pdi: blank, mdi: blank, adx: blank };
  const tr: number[] = [];
  const plus: number[] = [];
  const minus: number[] = [];
  for (let i = 0; i < len; i++) {
    const h = Number(candles[i].high);
    const l = Number(candles[i].low);
    const pc = i > 0 ? Number(candles[i - 1].close) : Number(candles[i].open);
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    if (i === 0) { plus.push(0); minus.push(0); continue; }
    const ph = Number(candles[i - 1].high);
    const pl = Number(candles[i - 1].low);
    const upMove = h - ph;
    const downMove = pl - l;
    plus.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minus.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }
  const atr = wilder(tr, period);
  const wsPlus = wilder(plus, period);
  const wsMinus = wilder(minus, period);
  const pdi: Nullable = [];
  const mdi: Nullable = [];
  const dx: number[] = [];
  const adxIndex: number[] = [];
  for (let i = 0; i < len; i++) {
    if (!Number.isFinite(atr[i]) || atr[i] === 0) { pdi.push(null); mdi.push(null); continue; }
    const p = (wsPlus[i] / atr[i]) * 100;
    const m = (wsMinus[i] / atr[i]) * 100;
    pdi.push(p); mdi.push(m);
    dx.push(p + m === 0 ? 0 : (Math.abs(p - m) / (p + m)) * 100);
    adxIndex.push(i);
  }
  const adxRaw = wilder(dx, period);
  const adx: Nullable = candles.map(() => null);
  adxIndex.forEach((index, j) => { adx[index] = Number.isFinite(adxRaw[j]) ? adxRaw[j] : null; });
  return { pdi, mdi, adx };
}

function volumeOf(candles: Candle[]): number[] {
  return candles.map((c) => (typeof c.volume === "number" && Number.isFinite(c.volume) ? c.volume : 0));
}

function obv(candles: Candle[], volume: number[]): number[] {
  let total = 0;
  const out: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i > 0) {
      const diff = Number(candles[i].close) - Number(candles[i - 1].close);
      total += Math.sign(diff) * volume[i];
    }
    out.push(total);
  }
  return out;
}

function wr(candles: Candle[], period: number): Nullable {
  return candles.map((c, i) => {
    if (i < period - 1) return null;
    const window = candles.slice(i - period + 1, i + 1);
    const high = Math.max(...window.map((v) => Number(v.high)));
    const low = Math.min(...window.map((v) => Number(v.low)));
    return high === low ? -50 : ((high - Number(c.close)) / (high - low)) * -100;
  });
}

function psy(candles: Candle[], period: number): Nullable {
  return candles.map((_, i) => {
    if (i < period - 1) return null;
    let up = 0;
    for (let j = i - period + 1; j <= i; j++) {
      if (Number(candles[j].close) > Number(candles[j].open)) up++;
    }
    return (up / period) * 100;
  });
}

/** One plotted line kept for the on-chart legend (name + colour + values). */
export type LegendSeries = { name: string; color: string; values: Nullable; volume?: boolean };
/** A legend entry resolved at one bar: name, colour and the value to print. */
export type LegendValue = { name: string; color: string; value: number; volume?: boolean };
export type LegendRow = { title: string; items: LegendValue[] };

export class IndicatorLayer {
  private series: Array<ISeriesApi<SeriesType>> = [];
  private times: number[] = [];
  private volumes: number[] = [];
  /** Pane 0 holds the overlays drawn on the candles; panes 1..n hold one
   *  oscillator each. Every block keeps its own legend element so the values
   *  printed on screen always match the pane they belong to. */
  private blocks: Array<{
    pane: number;
    title: string;
    items: LegendSeries[];
    refs: Array<{ el: HTMLElement; item: LegendSeries }>;
  }> = [];
  /** Every legend element this layer put on the chart. Pane 0's lives inside the
   *  wrapper, the oscillators' live inside their pane element - which the chart
   *  keeps around, so clearing only the wrapper would leave a stale copy of the
   *  previous period's numbers printed under the new one. */
  private roots: HTMLElement[] = [];
  private readonly hasDom = typeof document !== "undefined";

  constructor(private readonly chart: IChartApi, private readonly mainLegend?: HTMLElement) {}

  /** Legend values for a bar time (the last bar when the time is unknown). */
  valuesAt(time?: unknown): LegendRow[] {
    if (!this.blocks.length) return [];
    const index = this.indexFor(time);
    if (index < 0) return [];
    const out: LegendRow[] = [];
    for (const block of this.blocks) {
      const items: LegendValue[] = [];
      for (const item of block.items) {
        const value = item.values[index];
        if (value == null || !Number.isFinite(value)) continue;
        items.push({ name: item.name, color: item.color, value, volume: item.volume });
      }
      if (items.length) out.push({ title: block.title, items });
    }
    return out;
  }

  /** Which pane a legend row belongs to (0 = candles). */
  paneOf(title: string): number {
    return this.blocks.find((b) => b.title === title)?.pane ?? 0;
  }

  /** Reprint the value beside every legend name for the hovered bar. */
  refreshLegendValues(time?: unknown, lang: Lang = "zh"): void {
    if (!this.hasDom || !this.blocks.length) return;
    const index = this.indexFor(time);
    for (const block of this.blocks) {
      for (const ref of block.refs) {
        const value = index < 0 ? null : ref.item.values[index];
        ref.el.textContent = value == null || !Number.isFinite(value)
          ? "--"
          : ref.item.volume ? formatVolume(value, lang) : formatValue(value);
      }
    }
  }

  private indexFor(time?: unknown): number {
    if (!this.times.length) return -1;
    let index = this.times.length - 1;
    if (time != null) {
      const target = Number(time);
      if (Number.isFinite(target)) {
        const found = this.times.indexOf(target);
        if (found >= 0) index = found;
      }
    }
    return index;
  }

  /** The element that hosts a pane's legend: the wrapper for the candles, the
   *  pane's own element for an oscillator. */
  private hostFor(pane: number): HTMLElement | null {
    if (!this.hasDom) return null;
    if (pane === 0) return this.mainLegend ?? null;
    const api = this.chart.panes()[pane];
    const el = api?.getHTMLElement() ?? null;
    if (!el) return null;
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    return el;
  }

  private renderBlock(pane: number, title: string, items: LegendSeries[]): Array<{ el: HTMLElement; item: LegendSeries }> | null {
    const host = this.hostFor(pane);
    if (!host) return null;
    const root = document.createElement("div");
    root.className = "legend-block";
    if (pane > 0) root.classList.add("pane-legend");
    const head = document.createElement("span");
    head.className = "legend-title";
    head.textContent = title;
    root.append(head);
    const refs: Array<{ el: HTMLElement; item: LegendSeries }> = [];
    for (const item of items) {
      const entry = document.createElement("span");
      entry.className = "legend-item";
      const dot = document.createElement("i");
      dot.style.background = item.color;
      const name = document.createElement("span");
      name.className = "legend-name";
      name.textContent = item.name;
      const value = document.createElement("b");
      value.className = "legend-value";
      value.textContent = "--";
      entry.append(dot, name, value);
      root.append(entry);
      refs.push({ el: value, item });
    }
    host.append(root);
    this.roots.push(root);
    return refs;
  }

  /** Attach any legend that could not be placed yet. `getHTMLElement()` is null
   *  on the frame a pane is created, so this is retried after layout. */
  private renderPending(): void {
    if (!this.hasDom) return;
    for (const block of this.blocks) {
      if (block.refs.length) continue;
      const refs = this.renderBlock(block.pane, block.title, block.items);
      if (refs) block.refs = refs;
    }
  }

  update(candles: Candle[], config: IndicatorConfig, lang: Lang = "zh"): void {
    this.clear();
    this.times = candles.map((c) => Number(c.time));
    this.volumes = volumeOf(candles);
    if (!candles.length) return;
    const times = candles.map((c) => c.time);
    const closes = candles.map((c) => Number(c.close));

    /** Draw a line into `pane` (0 = the candle pane). */
    const line = (pane: number, values: Nullable, color: string, width = 1): void => {
      const data = values.flatMap((v, i) =>
        v == null || !Number.isFinite(v) ? [] : [{ time: times[i], value: v }]);
      if (!data.length) return;
      const series = this.chart.addSeries(LineSeries, {
        color,
        lineWidth: Math.max(1, Math.min(4, width)) as 1 | 2 | 3 | 4,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      }, pane);
      series.setData(data);
      this.series.push(series);
    };

    const bars = (pane: number, values: Nullable, colorOf: (i: number) => string, volume = false): void => {
      const data = values.flatMap((v, i) =>
        v == null || !Number.isFinite(v) ? [] : [{ time: times[i], value: v, color: colorOf(i) }]);
      if (!data.length) return;
      const series = this.chart.addSeries(HistogramSeries, {
        priceLineVisible: false,
        lastValueVisible: false,
        ...(volume ? { priceFormat: { type: "volume" as const } } : {}),
      }, pane);
      series.setData(data);
      this.series.push(series);
    };

    /** A fresh pane per oscillator: the candles never share space with them. */
    const freshPane = (): number => {
      const api = this.chart.addPane();
      api.setStretchFactor(0.42);
      return api.paneIndex();
    };

    const block = (pane: number, title: string, items: LegendSeries[]): void => {
      this.blocks.push({ pane, title, items, refs: [] });
    };

    // ---- overlays on the candles (pane 0) -------------------------------
    if (config.ma.enabled) {
      const items: LegendSeries[] = [];
      config.ma.lines.forEach((row, i) => {
        if (!row.enabled) return;
        const values = sma(closes, row.period);
        const color = MA_COLORS[i % MA_COLORS.length];
        line(0, values, color);
        items.push({ name: `MA${row.period}`, color, values });
      });
      if (items.length) block(0, "MA", items);
    }

    if (config.boll.enabled) {
      const mid = sma(closes, config.boll.period);
      const dev = stddev(closes, config.boll.period);
      const upper = mid.map((v, i) => v == null ? null : v + config.boll.mult * dev[i]!);
      const lower = mid.map((v, i) => v == null ? null : v - config.boll.mult * dev[i]!);
      line(0, mid, "#f5a623");
      line(0, upper, "#2962ff");
      line(0, lower, "#2962ff");
      block(0, `BOLL(${config.boll.period},${config.boll.mult})`, [
        { name: "MID", color: "#f5a623", values: mid },
        { name: "UPPER", color: "#2962ff", values: upper },
        { name: "LOWER", color: "#2962ff", values: lower },
      ]);
    }

    if (config.expma.enabled) {
      const fast = ema(closes, config.expma.fast);
      const slow = ema(closes, config.expma.slow);
      line(0, fast, "#f5a623");
      line(0, slow, "#2962ff");
      block(0, `EXPMA(${config.expma.fast},${config.expma.slow})`, [
        { name: `EMA${config.expma.fast}`, color: "#f5a623", values: fast },
        { name: `EMA${config.expma.slow}`, color: "#2962ff", values: slow },
      ]);
    }

    if (config.sar.enabled) {
      const points = sar(candles, config.sar.step, config.sar.max);
      line(0, points.up, "#f23645");
      line(0, points.down, "#089981");
      block(0, `SAR(${config.sar.step},${config.sar.max})`, [
        { name: "SAR↑", color: "#f23645", values: points.up },
        { name: "SAR↓", color: "#089981", values: points.down },
      ]);
    }

    // ---- oscillators, one pane each -------------------------------------
    if (config.volume.enabled) {
      const pane = freshPane();
      const volumes = this.volumes;
      bars(pane, volumes, (i) => Number(candles[i].close) >= Number(candles[i].open)
        ? "rgba(242,54,69,0.65)" : "rgba(8,153,129,0.65)", true);
      block(pane, "VOL", [{ name: "VOL", color: "#8c8c8c", values: volumes, volume: true }]);
    }

    if (config.macd.enabled) {
      const pane = freshPane();
      const fast = ema(closes, config.macd.fast);
      const slow = ema(closes, config.macd.slow);
      const dif = fast.map((v, i) => v - slow[i]);
      const dea = ema(dif, config.macd.signal);
      const hist = dif.map((v, i) => (v - dea[i]) * 2);
      bars(pane, hist, (i) => dif[i] - dea[i] >= 0 ? "rgba(242,54,69,0.75)" : "rgba(8,153,129,0.75)");
      line(pane, dif, "#f5a623");
      line(pane, dea, "#2962ff");
      block(pane, `MACD(${config.macd.fast},${config.macd.slow},${config.macd.signal})`, [
        { name: "DIF", color: "#f5a623", values: dif },
        { name: "DEA", color: "#2962ff", values: dea },
        { name: "MACD", color: "#b07cff", values: hist },
      ]);
    }

    if (config.kdj.enabled) {
      const pane = freshPane();
      const values = kdj(candles, config.kdj.period, config.kdj.k, config.kdj.d);
      line(pane, values.k, "#f5a623");
      line(pane, values.d, "#2962ff");
      line(pane, values.j, "#b07cff");
      block(pane, `KDJ(${config.kdj.period},${config.kdj.k},${config.kdj.d})`, [
        { name: "K", color: "#f5a623", values: values.k },
        { name: "D", color: "#2962ff", values: values.d },
        { name: "J", color: "#b07cff", values: values.j },
      ]);
    }

    if (config.rsi.enabled) {
      const pane = freshPane();
      const values = rsi(closes, config.rsi.period);
      line(pane, values, "#b07cff");
      line(pane, closes.map(() => 70), "rgba(140,140,140,0.5)");
      line(pane, closes.map(() => 30), "rgba(140,140,140,0.5)");
      block(pane, `RSI(${config.rsi.period})`, [{ name: "RSI", color: "#b07cff", values }]);
    }

    if (config.bias.enabled) {
      const pane = freshPane();
      const values = bias(candles, config.bias.period);
      line(pane, values, "#f5a623");
      line(pane, closes.map(() => 0), "rgba(140,140,140,0.5)");
      block(pane, `BIAS(${config.bias.period})`, [{ name: "BIAS", color: "#f5a623", values }]);
    }

    if (config.cci.enabled) {
      const pane = freshPane();
      const values = cci(candles, config.cci.period);
      line(pane, values, "#f5a623");
      line(pane, closes.map(() => 100), "rgba(140,140,140,0.5)");
      line(pane, closes.map(() => -100), "rgba(140,140,140,0.5)");
      block(pane, `CCI(${config.cci.period})`, [{ name: "CCI", color: "#f5a623", values }]);
    }

    if (config.dmi.enabled) {
      const pane = freshPane();
      const values = dmi(candles, config.dmi.period);
      line(pane, values.pdi, "#f23645");
      line(pane, values.mdi, "#089981");
      line(pane, values.adx, "#f5a623");
      block(pane, `DMI(${config.dmi.period})`, [
        { name: "PDI", color: "#f23645", values: values.pdi },
        { name: "MDI", color: "#089981", values: values.mdi },
        { name: "ADX", color: "#f5a623", values: values.adx },
      ]);
    }

    if (config.obv.enabled) {
      const pane = freshPane();
      const values = obv(candles, this.volumes);
      line(pane, values, "#2962ff");
      block(pane, "OBV", [{ name: "OBV", color: "#2962ff", values }]);
    }

    if (config.wr.enabled) {
      const pane = freshPane();
      const values = wr(candles, config.wr.period);
      line(pane, values, "#b07cff");
      line(pane, closes.map(() => -20), "rgba(140,140,140,0.5)");
      line(pane, closes.map(() => -80), "rgba(140,140,140,0.5)");
      block(pane, `WR(${config.wr.period})`, [{ name: "WR", color: "#b07cff", values }]);
    }

    if (config.psy.enabled) {
      const pane = freshPane();
      const values = psy(candles, config.psy.period);
      line(pane, values, "#f5a623");
      line(pane, closes.map(() => 50), "rgba(140,140,140,0.5)");
      block(pane, `PSY(${config.psy.period})`, [{ name: "PSY", color: "#f5a623", values }]);
    }

    // The candles get the lion's share; oscillators share the rest equally.
    this.chart.panes()[0]?.setStretchFactor(3);
    this.renderPending();
    this.refreshLegendValues(undefined, lang);
    // The pane elements of a freshly added pane appear a frame later.
    if (this.hasDom) {
      requestAnimationFrame(() => {
        this.renderPending();
        this.refreshLegendValues(undefined, lang);
      });
      window.setTimeout(() => {
        this.renderPending();
        this.refreshLegendValues(undefined, lang);
      }, 80);
    }
  }

  clear(): void {
    // Legends first: the pane elements outlive removePane, so a leftover block
    // would sit at the same top-left corner as the next period's legend.
    if (this.hasDom) {
      for (const root of this.roots) root.remove();
      this.roots = [];
      this.mainLegend?.replaceChildren();
    }
    for (const series of this.series) {
      try {
        this.chart.removeSeries(series);
      } catch {
        // Already removed together with its pane.
      }
    }
    this.series = [];
    for (let i = this.chart.panes().length - 1; i >= 1; i--) {
      try {
        this.chart.removePane(i);
      } catch {
        // Pane already gone.
      }
    }
    this.blocks = [];
    this.times = [];
    this.volumes = [];
  }

  destroy(): void {
    this.clear();
  }
}
