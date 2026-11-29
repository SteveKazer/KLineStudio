/**
 * Data access point for the workbench. There is no synthetic demo series:
 *  - eastmoney (default): real A-share / Hong Kong / US / futures candles,
 *    1-minute and above, from the free public East Money quote API.
 *  - custom: an HTTP template returns [{time,open,high,low,close}, ...] with
 *    `time` in Unix seconds; {symbol}, {period} and {adjust} are substituted.
 * The old "demo" provider is normalised to eastmoney for saved snapshots.
 */
import type { Candle, PeriodSpec, AdjustMode } from "./data";
import { fetchEastmoneyCandles, resolveEastmoneySymbol } from "./eastmoney";

export type DataSourceProvider = "eastmoney" | "custom";
export type DataSourceConfig = { provider: DataSourceProvider; apiTemplate: string };

const KEY = "lwcd.datasource";
const PROVIDERS: DataSourceProvider[] = ["eastmoney", "custom"];

export function normalizeDataSource(value: unknown): DataSourceConfig {
  const raw = (value && typeof value === "object" ? value : {}) as Partial<DataSourceConfig>;
  const apiTemplate = typeof raw.apiTemplate === "string" ? raw.apiTemplate : "";
  const provider = String(raw.provider ?? "") === "demo"
    ? "eastmoney"
    : PROVIDERS.includes(raw.provider as DataSourceProvider)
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
      volume: Number.isFinite(Number(r.volume)) ? Number(r.volume) : undefined,
    }))
    .filter((c) => Number.isFinite(Number(c.time)) && [c.open, c.high, c.low, c.close].every(Number.isFinite))
    .sort((a, b) => Number(a.time) - Number(b.time));
  if (!candles.length) throw new Error("No valid OHLC rows returned");
  return candles;
}

export async function loadCandles(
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
  const secid = await resolveEastmoneySymbol(symbol);
  if (!secid) throw new Error(`Cannot resolve ${symbol}; pick a symbol from search or use a custom API`);
  const rows = await fetchEastmoneyCandles(secid, period, adjust);
  return rows.slice(-2000).map((c) => ({ ...c, time: c.time as Candle["time"] }));
}
