/**
 * Data access point for the workbench. There is no synthetic demo series:
 *  - eastmoney (default): real A-share / Hong Kong / US / futures candles,
 *    1-minute and above, from the free public East Money quote API.
 *  - akshare: the same kind of data through a local AKShare bridge
 *    (`tools/akshare_bridge.py`); a Python library needs a process, so the
 *    user runs the tiny HTTP wrapper and points the workbench at it.
 *  - custom: an HTTP template returns [{time,open,high,low,close}, ...] with
 *    `time` in Unix seconds; {symbol}, {period} and {adjust} are substituted.
 * The old "demo" provider is normalised to eastmoney for saved snapshots.
 *
 * Requests go through `net.ts`, which uses the desktop shell's Rust bridge when
 * it exists — the free APIs send no CORS headers, so a webview `fetch` is
 * rejected before the body arrives. When East Money's CDN is unreachable at
 * all, Tencent serves the same data and the chart still opens.
 */
import type { Candle, PeriodSpec, AdjustMode, RawCandle } from "./data";
import { eastmoneySecid, fetchEastmoneyCandles, fetchEastmoneyQuotes, resolveEastmoneySymbol } from "./eastmoney";
import { fetchTencentCandles, fetchTencentQuotes } from "./tencent";
import { AKSHARE_DEFAULT_BASE, fetchAkshareCandles } from "./akshare";
import { httpGet } from "./net";

export type DataSourceProvider = "eastmoney" | "akshare" | "custom";
export type DataSourceConfig = { provider: DataSourceProvider; apiTemplate: string; akshareBase: string };

/** Which upstream actually answered; the status bar says so on a fallback. */
export type CandleSource = "eastmoney" | "tencent" | "akshare" | "custom";

const KEY = "lwcd.datasource";
const PROVIDERS: DataSourceProvider[] = ["eastmoney", "akshare", "custom"];

export function normalizeDataSource(value: unknown): DataSourceConfig {
  const raw = (value && typeof value === "object" ? value : {}) as Partial<DataSourceConfig>;
  const apiTemplate = typeof raw.apiTemplate === "string" ? raw.apiTemplate : "";
  const akshareBase = typeof raw.akshareBase === "string" ? raw.akshareBase : "";
  const provider = String(raw.provider ?? "") === "demo"
    ? "eastmoney"
    : PROVIDERS.includes(raw.provider as DataSourceProvider)
      ? raw.provider as DataSourceProvider
      : apiTemplate ? "custom" : "eastmoney";
  return { provider, apiTemplate, akshareBase: akshareBase || AKSHARE_DEFAULT_BASE };
}

export function loadDataSource(): DataSourceConfig {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeDataSource(JSON.parse(raw));
  } catch {
    // Ignore bad local settings.
  }
  return normalizeDataSource({});
}

export function saveDataSource(config: DataSourceConfig): void {
  localStorage.setItem(KEY, JSON.stringify(normalizeDataSource(config)));
}

function substitute(template: string, symbol: string, period: PeriodSpec, adjust: AdjustMode): string {
  return template
    .replace(/\{symbol\}/g, encodeURIComponent(symbol))
    .replace(/\{period\}/g, encodeURIComponent(period.id))
    .replace(/\{adjust\}/g, encodeURIComponent(adjust));
}

async function loadCustom(
  template: string,
  symbol: string,
  period: PeriodSpec,
  adjust: AdjustMode,
): Promise<Candle[]> {
  const res = await httpGet(substitute(template, symbol, period, adjust));
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) throw new Error("Expected an array of OHLC rows");
  const candles = rows
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      time: Math.floor(Number(r.time)) as Candle["time"],
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number.isFinite(Number(r.volume)) ? Number(r.volume) : undefined,
    }))
    .filter((c) => Number.isFinite(Number(c.time)) && [c.open, c.high, c.low, c.close].every(Number.isFinite))
    .sort((a, b) => Number(a.time) - Number(b.time));
  if (!candles.length) throw new Error("No valid OHLC rows returned");
  return candles;
}

/**
 * How long East Money is skipped after a whole request failed. Nine aborted
 * attempts (3 hosts x 3 tries) take ~10 s on a blocking network; repeating that
 * on every symbol and period switch would make the workbench feel broken.
 */
const EASTMONEY_REST_MS = 5 * 60_000;

let eastmoneyDownUntil = 0;

/** Exposed for tests and for the "retry now" path after a settings change. */
export function resetEastmoneyCircuit(): void {
  eastmoneyDownUntil = 0;
}

export function eastmoneyAvailable(now = Date.now()): boolean {
  return now >= eastmoneyDownUntil;
}

/**
 * Bars kept from a source answer. Daily+ history is capped far above what any
 * listing has produced (East Money itself serves at most 10000 bars), while
 * intraday tables stay capped: the free feeds only carry recent sessions and
 * a giant 1-minute table just wastes memory. The persistent full-history
 * store (`kline-store.ts`) keeps the union over time, so a short answer never
 * shrinks the chart.
 */
const MAX_BARS_DAILY = 20000;
const MAX_BARS_INTRADAY = 2000;

const capBars = (rows: RawCandle[], period: PeriodSpec): RawCandle[] =>
  rows.slice(period.unit === "m" || period.unit === "h" ? -MAX_BARS_INTRADAY : -MAX_BARS_DAILY);

export async function loadCandles(
  symbol: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  config: DataSourceConfig,
): Promise<Candle[]> {
  return (await loadCandlesWithSource(symbol, period, adjust, config)).candles;
}

const asCandle = (c: RawCandle): Candle => ({ ...c, time: c.time as Candle["time"] });

/**
 * Same as `loadCandles`, plus which upstream answered. A dead East Money CDN
 * must not leave the pane empty: Tencent's quote hosts are a different network
 * path, and the status bar mentions the switch instead of hiding it.
 */
export async function loadCandlesWithSource(
  symbol: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  config: DataSourceConfig,
): Promise<{ candles: Candle[]; source: CandleSource }> {
  const { provider, apiTemplate, akshareBase } = normalizeDataSource(config);
  if (provider === "custom") {
    if (!apiTemplate) throw new Error("Custom data source has no URL template");
    return { candles: await loadCustom(apiTemplate, symbol, period, adjust), source: "custom" };
  }

  const failures: string[] = [];

  // AKShare first when it is the chosen source. A bridge that is not running
  // must not leave the pane empty, so the built-in chain still follows.
  if (provider === "akshare") {
    try {
      const rows = await fetchAkshareCandles(akshareBase, symbol, period, adjust);
      return { candles: capBars(rows, period).map(asCandle), source: "akshare" };
    } catch (err) {
      failures.push(`akshare: ${message(err)}`);
    }
  }

  let secid = eastmoneySecid(symbol);
  if (!secid) {
    try {
      secid = await resolveEastmoneySymbol(symbol);
    } catch (err) {
      failures.push(`search: ${message(err)}`);
    }
  }
  if (!secid) {
    throw new Error(failures[0] ?? `Cannot resolve ${symbol}; pick a symbol from search or use a custom API`);
  }

  if (eastmoneyAvailable()) {
    try {
      const rows = await fetchEastmoneyCandles(secid, period, adjust);
      eastmoneyDownUntil = 0;
      return { candles: capBars(rows, period).map(asCandle), source: "eastmoney" };
    } catch (err) {
      eastmoneyDownUntil = Date.now() + EASTMONEY_REST_MS;
      failures.push(`eastmoney: ${message(err)}`);
    }
  } else {
    failures.push("eastmoney: skipped (unreachable a moment ago)");
  }

  try {
    const rows = await fetchTencentCandles(secid, period, adjust);
    return { candles: capBars(rows, period).map(asCandle), source: "tencent" };
  } catch (err) {
    failures.push(`tencent: ${message(err)}`);
  }

  throw new Error(failures.join(" · "));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export type Quote = { price: number; change: number; percent: number };

/** Watchlist numbers: East Money first, Tencent when its CDN is unreachable. */
export async function loadQuotes(codes: readonly string[]): Promise<Map<string, Quote>> {
  if (eastmoneyAvailable()) {
    try {
      const quotes = await fetchEastmoneyQuotes(codes);
      eastmoneyDownUntil = 0;
      return quotes;
    } catch {
      eastmoneyDownUntil = Date.now() + EASTMONEY_REST_MS;
    }
  }
  return fetchTencentQuotes(codes);
}

