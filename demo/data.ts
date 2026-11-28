/**
 * Demo market data helpers.
 *
 * The repo ships one daily SPY CSV. To make every period selectable without a
 * market-data vendor, minute/hour periods are deterministically synthesised
 * inside each trading day and longer periods are aggregated. This is demo
 * data only, but it keeps the period UI and chart behaviour realistic.
 */
import type { CandlestickData, Time, UTCTimestamp } from "lightweight-charts";

export type Candle = CandlestickData<Time>;
export type RawCandle = { time: number; open: number; high: number; low: number; close: number };
export type PeriodUnit = "m" | "h" | "d" | "w" | "mo";
export type PeriodSpec = { id: string; label: string; unit: PeriodUnit; count: number };
export type AdjustMode = "none" | "forward" | "backward";
export const ADJUST_MODES: AdjustMode[] = ["none", "forward", "backward"];

export const PRESET_PERIODS: PeriodSpec[] = [
  { id: "1m", label: "1分", unit: "m", count: 1 },
  { id: "2m", label: "2分", unit: "m", count: 2 },
  { id: "3m", label: "3分", unit: "m", count: 3 },
  { id: "5m", label: "5分", unit: "m", count: 5 },
  { id: "10m", label: "10分", unit: "m", count: 10 },
  { id: "15m", label: "15分", unit: "m", count: 15 },
  { id: "20m", label: "20分", unit: "m", count: 20 },
  { id: "30m", label: "30分", unit: "m", count: 30 },
  { id: "1h", label: "1小时", unit: "h", count: 1 },
  { id: "2h", label: "2小时", unit: "h", count: 2 },
  { id: "3h", label: "3小时", unit: "h", count: 3 },
  { id: "4h", label: "4小时", unit: "h", count: 4 },
  { id: "1d", label: "1日", unit: "d", count: 1 },
  { id: "2d", label: "2日", unit: "d", count: 2 },
  { id: "3d", label: "3日", unit: "d", count: 3 },
  { id: "5d", label: "5日", unit: "d", count: 5 },
  { id: "1w", label: "1周", unit: "w", count: 1 },
  { id: "2w", label: "2周", unit: "w", count: 2 },
  { id: "3w", label: "3周", unit: "w", count: 3 },
  { id: "1mo", label: "1月", unit: "mo", count: 1 },
  { id: "2mo", label: "2月", unit: "mo", count: 2 },
  { id: "quarter", label: "季", unit: "mo", count: 3 },
  { id: "half", label: "半年", unit: "mo", count: 6 },
  { id: "year", label: "年线", unit: "mo", count: 12 },
];

export const SYMBOLS = ["SPY", "AAPL", "MSFT", "NVDA", "BTCUSD", "ETHUSD", "XAUUSD"] as const;
export type SymbolName = (typeof SYMBOLS)[number];

export function customPeriod(count: number, unit: PeriodUnit): PeriodSpec {
  const n = Math.max(1, Math.floor(count || 1));
  return { id: `custom:${n}${unit}`, label: `${n}${unit === "m" ? "分" : unit === "h" ? "小时" : unit === "d" ? "日" : unit === "w" ? "周" : "月"}`, unit, count: n };
}

export function periodFromId(id: string): PeriodSpec {
  const preset = PRESET_PERIODS.find((p) => p.id === id);
  if (preset) return preset;
  const match = /^custom:(\d+)(m|h|d|w|mo)$/.exec(id);
  return match ? customPeriod(Number(match[1]), match[2] as PeriodUnit) : PRESET_PERIODS[12];
}

export function parseRawCsv(text: string): RawCandle[] {
  return text
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split(",").map(Number))
    .filter((r) => r.length >= 5 && r.every(Number.isFinite))
    .map(([time, open, high, low, close]) => ({ time, open, high, low, close }));
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Deterministically derive a second symbol from the shipped SPY series. */
function symbolRows(raw: RawCandle[], symbol: string): RawCandle[] {
  if (symbol === "SPY") return raw;
  const seed = hash(symbol);
  const factor = 0.45 + ((seed % 160) / 100);
  let curve = 1;
  return raw.map((c, i) => {
    curve *= 1 + Math.sin(i / 113 + seed) * 0.0011;
    const o = c.open * factor * curve;
    const h = c.high * factor * curve * 1.001;
    const l = c.low * factor * curve * 0.999;
    const close = c.close * factor * curve;
    return {
      time: c.time,
      open: o,
      high: Math.max(h, o, close),
      low: Math.min(l, o, close),
      close,
    };
  });
}

function bucketStart(time: number, unit: PeriodUnit): number {
  if (unit === "d") return Math.floor(time / 86400) * 86400;
  if (unit === "w") {
    const day = Math.floor(time / 86400) * 86400;
    const dow = new Date(day * 1000).getUTCDay();
    return day - ((dow + 6) % 7) * 86400;
  }
  if (unit === "mo") {
    const d = new Date(time * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth()) / 1000;
  }
  return time;
}

function aggregate(raw: RawCandle[], unit: "d" | "w" | "mo"): RawCandle[] {
  const out: RawCandle[] = [];
  let key = Number.NaN;
  let group: RawCandle | null = null;
  for (const c of raw) {
    const next = bucketStart(c.time, unit);
    if (next !== key) {
      if (group) out.push(group);
      key = next;
      group = { time: next, open: c.open, high: c.high, low: c.low, close: c.close };
    } else if (group) {
      group.high = Math.max(group.high, c.high);
      group.low = Math.min(group.low, c.low);
      group.close = c.close;
    }
  }
  if (group) out.push(group);
  return out;
}

function chunk(base: RawCandle[], count: number): RawCandle[] {
  if (count <= 1) return base;
  const out: RawCandle[] = [];
  for (let i = 0; i < base.length; i += count) {
    const part = base.slice(i, i + count);
    if (!part.length) continue;
    out.push({
      time: part[0].time,
      open: part[0].open,
      high: Math.max(...part.map((c) => c.high)),
      low: Math.min(...part.map((c) => c.low)),
      close: part[part.length - 1].close,
    });
  }
  return out;
}

function intraday(raw: RawCandle[], symbol: string, minutes: number): RawCandle[] {
  const barsPerDay = Math.max(1, Math.min(390, Math.floor(390 / minutes)));
  const out: RawCandle[] = [];
  const seed = hash(symbol);
  const days = raw.slice(-500);
  days.forEach((day, dayIndex) => {
    const span = Math.max(day.high - day.low, 0.0001);
    for (let i = 0; i < barsPerDay; i++) {
      const r = i / barsPerDay;
      const wave = Math.sin((dayIndex + seed + i * 3) * 0.61) * span * 0.16;
      const trendOpen = day.open + (day.close - day.open) * r;
      const trendClose = day.open + (day.close - day.open) * ((i + 1) / barsPerDay);
      const open = clamp(trendOpen + wave, day.low, day.high);
      const close = clamp(trendClose + wave * 0.35, day.low, day.high);
      const high = clamp(Math.max(open, close) + Math.abs(wave) * 0.45, Math.max(open, close), day.high);
      const low = clamp(Math.min(open, close) - Math.abs(wave) * 0.45, day.low, Math.min(open, close));
      out.push({ time: day.time + 9.5 * 3600 + i * minutes * 60, open, high, low, close });
    }
  });
  return out;
}

/**
 * Simulated corporate actions. The demo CSV has no dividend data, so we insert
 * deterministic ex-rights events to make all three adjustment modes visible.
 * `factor < 1` means the price drops on the ex-date.
 */
function exRightsEvents(rows: RawCandle[]): Array<{ index: number; factor: number }> {
  const out: Array<{ index: number; factor: number }> = [];
  for (let i = 240; i < rows.length; i += 240) out.push({ index: i, factor: i % 480 === 0 ? 0.95 : 0.97 });
  return out;
}

/** Apply price adjustment before period aggregation. */
export function applyAdjustment(raw: RawCandle[], mode: AdjustMode): RawCandle[] {
  if (mode === "none" || raw.length < 2) return raw;
  const events = exRightsEvents(raw);
  if (!events.length) return raw;
  return raw.map((c, i) => {
    let factor = 1;
    for (const e of events) {
      if (mode === "forward" && i < e.index) factor *= e.factor;
      if (mode === "backward" && i >= e.index) factor /= e.factor;
    }
    if (factor === 1) return c;
    return { time: c.time, open: c.open * factor, high: c.high * factor, low: c.low * factor, close: c.close * factor };
  });
}

/** Build chart-ready candles for a symbol/period pair. */
export function makeCandles(raw: RawCandle[], symbol: string, period: PeriodSpec, adjust: AdjustMode = "none"): Candle[] {
  const rows = symbolRows(applyAdjustment(raw, adjust), symbol);
  const minutes = period.unit === "m" ? period.count : period.unit === "h" ? period.count * 60 : 0;
  const built = minutes > 0
    ? intraday(rows, symbol, minutes)
    : chunk(aggregate(rows, period.unit === "d" ? "d" : period.unit === "w" ? "w" : "mo"), period.count);
  return built.slice(-1200).map((c) => ({
    time: c.time as UTCTimestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
}
