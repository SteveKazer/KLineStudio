/**
 * Persistent full-history K-line store (K线单独保存).
 *
 * Why: the quote sources answer with different window sizes — East Money may
 * serve 10000 bars one day and reset connections the next, Tencent caps at
 * 640 daily bars. Without a store the chart silently shrinks to whatever the
 * last request returned and drawings anchored to old times "stop working".
 *
 * Storage shape: one localStorage entry per `symbol|period|adjust`, rows kept
 * as compact `[time, open, high, low, close, volume]` tuples so a full daily
 * history fits well under the quota. This key is separate from the workspace
 * snapshot (`lwcd.workspace`) and from the old 400-bar candle cache.
 *
 * Merge strategy (what efinance / akshare-based caches do):
 *  - rows are keyed by timestamp;
 *  - freshly fetched rows win on overlap (splits/dividends re-price history);
 *  - local rows older than the fetched window are kept, so a short fallback
 *    table (Tencent 640 bars) never truncates what was already downloaded.
 */
import type { AdjustMode, Candle, PeriodSpec } from "./data";

const STORE_KEY = "lwcd.klines.v1";
/** Hard cap per entry; East Money's own limit is 10000 bars per request. */
const MAX_BARS = 20000;

type Row = [number, number, number, number, number, number];
type Entry = { rows: Row[]; savedAt: number };

export function klineStoreKey(symbol: string, period: PeriodSpec, adjust: AdjustMode): string {
  return `${symbol}|${period.id}|${adjust}`;
}

function readStore(): Record<string, Entry> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : null;
    return parsed && typeof parsed === "object" ? parsed as Record<string, Entry> : {};
  } catch {
    return {};
  }
}

function writeStore(all: Record<string, Entry>): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
    return;
  } catch {
    // Quota exceeded: drop the oldest half of the entries and retry once, so
    // one huge history cannot evict everything else silently.
  }
  const entries = Object.entries(all).sort((a, b) => (a[1].savedAt ?? 0) - (b[1].savedAt ?? 0));
  for (const [key] of entries.slice(0, Math.ceil(entries.length / 2))) delete all[key];
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    // Still full: skip persisting this round, the chart itself keeps working.
  }
}

const compact = (c: Candle): Row => [
  Number(c.time), Number(c.open), Number(c.high), Number(c.low), Number(c.close),
  c.volume == null ? 0 : Number(c.volume),
];

const expand = (r: Row): Candle => ({
  time: r[0] as Candle["time"],
  open: r[1], high: r[2], low: r[3], close: r[4],
  volume: r[5] ? r[5] : undefined,
});

/** The stored history for one symbol/period/adjust, oldest first. */
export function loadKline(symbol: string, period: PeriodSpec, adjust: AdjustMode): Candle[] {
  const entry = readStore()[klineStoreKey(symbol, period, adjust)];
  if (!entry || !Array.isArray(entry.rows)) return [];
  return entry.rows.filter((r) => Array.isArray(r) && r.length >= 5).map(expand);
}

/** Union with the fetched bars and persist. Fetched wins on every overlap. */
export function saveKline(symbol: string, period: PeriodSpec, adjust: AdjustMode, candles: Candle[]): void {
  if (!candles.length) return;
  const all = readStore();
  const key = klineStoreKey(symbol, period, adjust);
  const local = (all[key]?.rows ?? []).map(expand);
  const merged = mergeCandles(local, candles).slice(-MAX_BARS);
  all[key] = { rows: merged.map(compact), savedAt: Date.now() };
  writeStore(all);
}

/**
 * Merge two ascending bar lists by timestamp: fetched overwrites overlapping
 * stamps, local-only stamps (usually the older head of the history) survive.
 */
export function mergeCandles(local: Candle[], fetched: Candle[]): Candle[] {
  if (!local.length) return fetched.map((c) => ({ ...c }));
  if (!fetched.length) return local.map((c) => ({ ...c }));
  const byTime = new Map<number, Candle>();
  for (const c of local) byTime.set(Number(c.time), c);
  for (const c of fetched) byTime.set(Number(c.time), c);
  return [...byTime.values()]
    .map((c) => ({ ...c }))
    .sort((a, b) => Number(a.time) - Number(b.time));
}
