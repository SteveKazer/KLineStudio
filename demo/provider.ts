/**
 * Data access point for the workbench.
 *
 * With no API template configured, candles come from the bundled CSV and are
 * derived deterministically. With a template configured, we fetch JSON from
 * the user's own endpoint and expect [{time,open,high,low,close}, ...] where
 * `time` is a Unix timestamp in seconds. This is intentionally one function:
 * to plug in another vendor, replace the fetch branch only.
 */
import type { Candle, PeriodSpec, RawCandle, AdjustMode } from "./data";
import { makeCandles } from "./data";

export type DataSourceConfig = { apiTemplate: string };

const KEY = "lwcd.datasource";

export function loadDataSource(): DataSourceConfig {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { apiTemplate: "", ...JSON.parse(raw) };
  } catch {
    // Ignore bad local settings.
  }
  return { apiTemplate: "" };
}

export function saveDataSource(config: DataSourceConfig): void {
  localStorage.setItem(KEY, JSON.stringify(config));
}

function substitute(template: string, symbol: string, period: PeriodSpec, adjust: AdjustMode): string {
  return template
    .replace(/\{symbol\}/g, encodeURIComponent(symbol))
    .replace(/\{period\}/g, encodeURIComponent(period.id))
    .replace(/\{adjust\}/g, encodeURIComponent(adjust));
}

export async function loadCandles(
  rawRows: RawCandle[],
  symbol: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  config: DataSourceConfig,
): Promise<Candle[]> {
  const template = config.apiTemplate.trim();
  if (!template) return makeCandles(rawRows, symbol, period, adjust);
  const url = substitute(template, symbol, period, adjust);
  const res = await fetch(url);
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
