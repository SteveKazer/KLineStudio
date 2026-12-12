/**
 * K-line file import/export (K线数据导入导出).
 *
 * The chart's data comes from free quote feeds whose window sizes vary, so a
 * file is the only way to own the full history. Import accepts the common
 * table shapes other software produces and merges the rows into the
 * persistent per-symbol store (`kline-store.ts`): imported bars overwrite
 * overlapping timestamps, local-only bars survive — the chart then loads the
 * union, whatever the live source answers with.
 *
 * Accepted: CSV / TSV / semicolon tables (.csv .txt), JSON arrays
 * [{time,open,high,low,close,volume}]. Column order is taken from a header
 * row (日期/时间/开/高/低/收/量 or date/time/open/high/low/close/volume) and
 * defaults to the east-money style `日期,开,高,低,收,量`. Dates: 2021-08-23,
 * 2021/08/23, 2021.8.23, 20210823, optionally with `HH:MM[:SS]`.
 */
import type { Candle } from "./data";

export type ParsedCandles = { candles: Candle[]; skipped: number };

const CN_KEYS: Record<string, keyof ColMap> = {
  "日期": "date", "时间": "date", "日期时间": "date",
  "开": "open", "开盘": "open", "开盘价": "open",
  "高": "high", "最高": "high", "最高价": "high",
  "低": "low", "最低": "low", "最低价": "low",
  "收": "close", "收盘": "close", "收盘价": "close",
  "量": "volume", "成交量": "volume",
};
const EN_KEYS: Record<string, keyof ColMap> = {
  "date": "date", "time": "date", "datetime": "date",
  "open": "open", "high": "high", "low": "low", "close": "close",
  "volume": "volume", "vol": "volume",
};

type ColMap = { date: number; open: number; high: number; low: number; close: number; volume: number };

const splitLine = (line: string, delim: string): string[] =>
  line.split(delim).map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());

function detectDelimiter(line: string): string {
  let best = ",";
  let bestCount = 0;
  for (const d of [",", "\t", ";"] as const) {
    const count = line.split(d).length - 1;
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}

/** `2021-08-23`, `2021/8/23`, `2021.8.23`, `20210823`, optional `HH:MM[:SS]`.
 *  Daily bars sit at UTC midnight (same stamp the quote feeds use); intraday
 *  stamps are China wall-clock converted like the feeds do. */
export function parseCandleStamp(raw: string): number | null {
  const s = raw.trim().replace(/^"|"$/g, "");
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (!m) m = /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?$/.exec(s);
  if (!m) return null;
  const [, y, mo, d, hh, mm, ss] = m;
  const date = Date.UTC(Number(y), Number(mo) - 1, Number(d));
  if (!hh) return date / 1000;
  // `date` is milliseconds; the clock parts are seconds.
  return (date + Number(hh) * 3_600_000 + Number(mm) * 60_000 + (ss ? Number(ss) * 1000 : 0) - 8 * 3_600_000) / 1000;
}

const numeric = (v: string | undefined): number | null => {
  if (v == null) return null;
  const n = Number(String(v).replace(/,/g, "").replace(/^"|"$/g, ""));
  return Number.isFinite(n) ? n : null;
};

function columnMap(header: string[]): ColMap | null {
  const names = header.map((h) => h.trim().toLowerCase());
  const map: Partial<ColMap> = {};
  for (const [i, name] of names.entries()) {
    const key = CN_KEYS[name.trim()] ?? EN_KEYS[name.trim()];
    if (key && map[key] == null) map[key] = i;
  }
  if (map.date == null) return null;
  // A header must at least name date and close; the rest fall back to the
  // east-money positional order.
  return {
    date: map.date,
    open: map.open ?? map.date + 1,
    high: map.high ?? map.date + 2,
    low: map.low ?? map.date + 3,
    close: map.close ?? map.date + 4,
    volume: map.volume ?? map.date + 5,
  };
}

export function parseCandleTable(text: string): ParsedCandles {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { candles: [], skipped: 0 };
  const delim = detectDelimiter(lines[0]);
  let map = columnMap(splitLine(lines[0], delim));
  let start = 0;
  if (map) start = 1;
  const candles: Candle[] = [];
  let skipped = 0;
  for (let i = start; i < lines.length; i++) {
    const cells = splitLine(lines[i], delim);
    const time = parseCandleStamp(cells[map?.date ?? 0] ?? "");
    if (time == null) { skipped++; continue; }
    const at = (idx: number): number | null => numeric(cells[idx]);
    const open = at(map?.open ?? 1);
    const high = at(map?.high ?? 2);
    const low = at(map?.low ?? 3);
    const close = at(map?.close ?? 4);
    const volume = at(map?.volume ?? 5);
    if (![open, high, low, close].every((n) => n != null)) { skipped++; continue; }
    candles.push({
      time: time as Candle["time"],
      open: open!, high: Math.max(high!, open!, close!),
      low: Math.min(low!, open!, close!), close: close!,
      volume: volume != null ? volume : undefined,
    });
  }
  candles.sort((a, b) => Number(a.time) - Number(b.time));
  return { candles, skipped };
}

export function parseCandleJson(text: string): ParsedCandles {
  let rows: unknown;
  try {
    rows = JSON.parse(text);
  } catch {
    return { candles: [], skipped: 0 };
  }
  if (!Array.isArray(rows)) return { candles: [], skipped: 0 };
  const candles: Candle[] = [];
  let skipped = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") { skipped++; continue; }
    const r = row as Record<string, unknown>;
    const time = Math.floor(Number(r.time));
    const open = Number(r.open);
    const high = Number(r.high);
    const low = Number(r.low);
    const close = Number(r.close);
    if (![time, open, high, low, close].every(Number.isFinite)) { skipped++; continue; }
    const volume = Number(r.volume);
    candles.push({
      time: time as Candle["time"], open, high: Math.max(high, open, close),
      low: Math.min(low, open, close), close,
      volume: Number.isFinite(volume) ? volume : undefined,
    });
  }
  candles.sort((a, b) => Number(a.time) - Number(b.time));
  return { candles, skipped };
}

export function parseCandleFile(text: string): ParsedCandles {
  const trimmed = text.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) return parseCandleJson(trimmed);
  return parseCandleTable(trimmed);
}

/** xlsx path: SheetJS hands the first sheet over as a grid of cell strings. */
export function parseCandleGrid(grid: unknown[][]): ParsedCandles {
  return parseCandleTable(grid.map((row) => (row ?? []).map((c) => String(c ?? "").trim()).join(",")).join("\n"));
}

const pad2 = (n: number): string => String(n).padStart(2, "0");
const stamp = (time: number, intraday: boolean): string => {
  const d = new Date(time * 1000);
  const date = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  // Daily bars are UTC midnight; intraday stamps carry China wall-clock.
  const hhmm = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && !intraday
    ? ""
    : ` ${pad2((d.getUTCHours() + 8) % 24)}:${pad2(d.getUTCMinutes())}`;
  return date + hhmm;
};

/** A portable CSV other software can read: 时间,开,高,低,收,量. */
export function candlesToCsv(candles: readonly Candle[], intraday = false): string {
  const head = "时间,开,高,低,收,量";
  const rows = candles.map((c) =>
    [stamp(Number(c.time), intraday), c.open, c.high, c.low, c.close, c.volume ?? ""].join(","));
  return [head, ...rows].join("\r\n");
}
