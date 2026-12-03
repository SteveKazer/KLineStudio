/**
 * Tencent quotes (腾讯财经) — the fallback source.
 *
 * East Money's `push2his` / `push2` hosts are reset by some networks (TLS
 * handshake succeeds, then the CDN closes the connection), which leaves the
 * workbench with no candles at all. Tencent serves the same free data from a
 * different CDN, so one dead host no longer means an empty chart.
 *
 * Daily bars: `web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh600519,day,,,640,qfq`
 * Intraday:   `ifzq.gtimg.cn/appstock/app/kline/mkline?param=sh600519,m5,,320`
 * Rows are `[date, open, close, HIGH, LOW, volume]` — note the close is the
 * third column, not the last.
 */
import type { AdjustMode, PeriodSpec, RawCandle } from "./data";
import { groupCandles } from "./eastmoney";
import { httpGet, type HttpGet } from "./net";

const DAILY_API = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get";
const INTRADAY_API = "https://ifzq.gtimg.cn/appstock/app/kline/mkline";
const QUOTE_API = "https://qt.gtimg.cn/q=";
const REFERER = "https://gu.qq.com/";

/** Intraday intervals Tencent actually serves. */
const INTRADAY_MINUTES = [1, 5, 15, 30, 60] as const;

/**
 * `1.600519` (East Money secid) → `sh600519`. Returns null for markets Tencent
 * does not cover (futures), so the caller can keep the East Money error.
 */
export function tencentSymbol(secid: string): string | null {
  return tencentSymbols(secid)[0] ?? null;
}

/**
 * US listings need their exchange suffix (`usAAPL.OQ`), which an East Money
 * secid does not carry. The market number narrows it down (105 = NASDAQ,
 * 106 = NYSE, 107 = AMEX) and the rest is tried in order: a wrong suffix
 * answers with a single 2011 bar, so the caller keeps the longest table.
 */
export function tencentSymbols(secid: string): string[] {
  const [market, code] = secid.trim().split(".");
  if (!market || !code) return [];
  switch (market) {
    case "1": return [`sh${code}`];
    case "0": return [`sz${code}`];
    case "116": return [`hk${code}`];
    case "105":
    case "106":
    case "107": {
      const ticker = code.toUpperCase();
      const preferred = market === "106" ? "N" : "OQ";
      return [...new Set([`us${ticker}.${preferred}`, `us${ticker}.OQ`, `us${ticker}.N`])];
    }
    default: return [];
  }
}

/** Reverse map, so a quote batch can be keyed by the caller's secids. */
export function secidFromTencent(symbol: string): string | null {
  const match = /^(sh|sz|hk|us)(.+)$/i.exec(symbol.trim());
  if (!match) return null;
  const code = match[2];
  switch (match[1].toLowerCase()) {
    case "sh": return `1.${code}`;
    case "sz": return `0.${code}`;
    case "hk": return `116.${code}`;
    case "us": return `105.${code.split(".")[0].toUpperCase()}`;
    default: return null;
  }
}

export type TencentRequest = {
  /** `intraday` hits mkline, `daily` hits fqkline. */
  path: "intraday" | "daily";
  /** `m5` / `m60` for intraday, `day` / `week` / `month` for daily. */
  interval: string;
  /** Bars to merge locally when Tencent has no such interval (2m, 10m, 4h...). */
  group: number;
  intraday: boolean;
  /** `qfq` / `hfq` / "" — ignored by mkline. */
  fq: string;
};

export function tencentRequest(period: PeriodSpec, adjust: AdjustMode, market = "1"): TencentRequest {
  const fq = market === "1" || market === "0"
    ? (adjust === "forward" ? "qfq" : adjust === "backward" ? "hfq" : "")
    : (adjust === "backward" ? "hfq" : "qfq");
  if (period.unit === "m") {
    const n = Math.max(1, Math.floor(period.count));
    const direct = INTRADAY_MINUTES.find((m) => m === n && m !== 1);
    if (direct) return { path: "intraday", interval: `m${direct}`, group: 1, intraday: true, fq };
    const base = n === 1 ? 1 : (INTRADAY_MINUTES.filter((m) => m < 60 && n % m === 0).slice(-1)[0] ?? 1);
    return { path: "intraday", interval: `m${base}`, group: Math.max(1, n / base), intraday: true, fq };
  }
  if (period.unit === "h") {
    const hours = Math.max(1, Math.floor(period.count));
    return { path: "intraday", interval: "m60", group: hours, intraday: true, fq };
  }
  const interval = period.unit === "w" ? "week" : period.unit === "mo" ? "month" : "day";
  return { path: "daily", interval, group: Math.max(1, Math.floor(period.count)), intraday: false, fq };
}

/** `2026-12-03` or `202612031435` → Unix seconds (intraday is China time). */
export function tencentTime(stamp: string): number | null {
  const daily = /^(\d{4})-(\d{2})-(\d{2})$/.exec(stamp.trim());
  if (daily) {
    return Date.UTC(Number(daily[1]), Number(daily[2]) - 1, Number(daily[3])) / 1000;
  }
  const intraday = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(stamp.trim());
  if (!intraday) return null;
  return Date.UTC(
    Number(intraday[1]), Number(intraday[2]) - 1, Number(intraday[3]),
    Number(intraday[4]) - 8, Number(intraday[5]),
  ) / 1000;
}

/** The payload nests the rows under `qfqday` / `day` / `m5` / ... */
function rowsFor(payload: unknown, symbol: string, interval: string, fq: string): unknown[] {
  const node = (payload as { data?: Record<string, unknown> })?.data?.[symbol];
  if (!node || typeof node !== "object") return [];
  const table = node as Record<string, unknown>;
  const preferred = [`${fq}${interval}`, interval];
  for (const key of preferred) {
    const value = table[key];
    if (Array.isArray(value)) return value;
  }
  // Unknown suffix (Tencent renames keys per adjustment): take the first array.
  for (const [key, value] of Object.entries(table)) {
    if (key === "qt" || key === "prec" || key === "version") continue;
    if (Array.isArray(value)) return value;
  }
  return [];
}

/** Rows are `[date, open, close, high, low, volume]`. */
export function parseTencentKlines(rows: unknown): RawCandle[] {
  if (!Array.isArray(rows)) return [];
  const out: RawCandle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = tencentTime(String(row[0] ?? ""));
    const open = Number(row[1]);
    const close = Number(row[2]);
    const high = Number(row[3]);
    const low = Number(row[4]);
    if (time == null || ![open, close, high, low].every(Number.isFinite)) continue;
    const volume = Number(row[5]);
    out.push({
      time,
      open,
      close,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      volume: Number.isFinite(volume) ? volume : undefined,
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

export async function fetchTencentCandles(
  secid: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  transport: HttpGet = httpGet,
): Promise<RawCandle[]> {
  const symbols = tencentSymbols(secid);
  if (!symbols.length) throw new Error(`Tencent does not serve ${secid}`);
  const market = secid.split(".")[0];
  const req = tencentRequest(period, adjust, market);
  const limit = req.intraday ? 480 : 640;

  const request = async (symbol: string): Promise<RawCandle[]> => {
    const url = req.path === "intraday"
      ? `${INTRADAY_API}?param=${symbol},${req.interval},,${limit}`
      : `${DAILY_API}?param=${symbol},${req.interval},,,${limit},${req.fq}`;
    const res = await transport(url, REFERER);
    if (!res.ok) throw Object.assign(new Error(`Tencent ${res.status}`), { httpStatus: res.status });
    const payload = await res.json();
    return parseTencentKlines(rowsFor(payload, symbol, req.interval, req.fq));
  };

  // Only US tickers need the suffix lottery: one request covers every other
  // market, and a wrong suffix answers with one 2011 bar instead of an error.
  let best: RawCandle[] = [];
  let failure: unknown = null;
  for (const symbol of symbols) {
    try {
      const rows = await request(symbol);
      if (rows.length > best.length) best = rows;
      if (best.length >= 5) break;
    } catch (err) {
      failure = err;
      if ((err as { httpStatus?: number }).httpStatus) break;
    }
    if (symbols.length === 1) break;
  }
  if (!best.length) {
    if (failure) throw failure;
    throw new Error(`No Tencent candles for ${secid}`);
  }
  return groupCandles(best, req.group, req.intraday);
}

export type Quote = { price: number; change: number; percent: number };

/**
 * Batch quotes. The body is a GBK-encoded `v_sh000001="..."` blob; only the
 * numeric fields are read, so the lossy decode does not matter.
 */
export function parseTencentQuotes(body: string): Map<string, Quote> {
  const out = new Map<string, Quote>();
  const line = /v_([a-zA-Z]{2}[^=]+)="([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = line.exec(body))) {
    const secid = secidFromTencent(match[1]);
    if (!secid) continue;
    const fields = match[2].split("~");
    const price = Number(fields[3]);
    const change = Number(fields[31]);
    const percent = Number(fields[32]);
    if (![price, change, percent].every(Number.isFinite)) continue;
    out.set(secid, { price, change, percent });
  }
  return out;
}

export async function fetchTencentQuotes(
  secids: readonly string[],
  transport: HttpGet = httpGet,
): Promise<Map<string, Quote>> {
  const symbols = secids.map(tencentSymbol).filter((s): s is string => !!s);
  if (!symbols.length) return new Map();
  const res = await transport(`${QUOTE_API}${symbols.join(",")}`, REFERER);
  if (!res.ok) throw new Error(`Tencent quotes ${res.status}`);
  return parseTencentQuotes(await res.text());
}
