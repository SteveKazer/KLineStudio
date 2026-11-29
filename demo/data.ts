/**
 * Period definitions and candle types. Prices always come from a live source
 * (`demo/eastmoney.ts` or a user-configured API) — no synthetic series.
 */
import type { CandlestickData, Time } from "lightweight-charts";

export type Candle = CandlestickData<Time> & { volume?: number };
export type RawCandle = { time: number; open: number; high: number; low: number; close: number; volume?: number };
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
