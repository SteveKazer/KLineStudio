/**
 * Data access point for the workbench.
 *
 * Three sources are supported:
 *  - eastmoney (default): A-share codes (600519, 000001, 300750 ...) load real
 *    OHLC from East Money; other codes fall back to the bundled demo series.
 *  - custom: an HTTP template returns [{time,open,high,low,close}, ...] with
 *    `time` in Unix seconds; {symbol}, {period} and {adjust} are substituted.
 *  - demo: deterministic candles derived from the bundled SPY CSV.
 * To plug in another vendor, only the custom fetch branch needs changing.
 */
import type { Candle, PeriodSpec, RawCandle, AdjustMode } from "./data";
import { makeCandles } from "./data";
import { fetchEastmoneyCandles, isEastmoneySymbol } from "./eastmoney";

export type DataSourceProvider = "eastmoney" | "custom" | "demo";
export type DataSourceConfig = { provider: DataSourceProvider; apiTemplate: string };

const KEY = "lwcd.datasource";
const PROVIDERS: DataSourceProvider[] = ["eastmoney", "custom", "demo"];

export function normalizeDataSource(value: unknown): DataSourceConfig {
  const raw = (value && typeof value === "object" ? value : {}) as Partial<DataSourceConfig>;
  const apiTemplate = typeof raw.apiTemplate === "string" ? raw.apiTemplate : "";
  const provider = PROVIDERS.includes(raw.provider as DataSourceProvider)
    ? raw.provider as DataSourceProvider
    : apiTemplate ? "custom" : "eastmoney";
  return { provider, apiTemplate };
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
  const res = await fetch(substitute(template, symbol, period, adjust));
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
    }))
    .filter((c) => Number.isFinite(Number(c.time)) && [c.open, c.high, c.low, c.close].every(Number.isFinite))
    .sort((a, b) => Number(a.time) - Number(b.time));
  if (!candles.length) throw new Error("No valid OHLC rows returned");
  return candles;
}

export async function loadCandles(
  rawRows: RawCandle[],
  symbol: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  config: DataSourceConfig,
): Promise<Candle[]> {
  const { provider, apiTemplate } = normalizeDataSource(config);
  if (provider === "custom") {
    if (!apiTemplate) throw new Error("Custom data source has no URL template");
    return loadCustom(apiTemplate, symbol, period, adjust);
  }
  if (provider === "eastmoney" && isEastmoneySymbol(symbol)) {
    const rows = await fetchEastmoneyCandles(symbol, period, adjust);
    return rows.slice(-1200).map((c) => ({ ...c, time: c.time as Candle["time"] }));
  }
  return makeCandles(rawRows, symbol, period, adjust);
}
