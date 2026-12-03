/**
 * Free public quotes from East Money (东方财富), the same source used by
 * open-source clients such as akshare. No API key. The quote endpoints send
 * no CORS headers, so the request is made by `net.ts` (Rust bridge in the
 * desktop shell, `fetch` in a browser tab); the suggestion endpoint is read
 * via JSONP, which is not subject to the same restriction.
 *
 * The built-in catalogue is the three A-share indices; aggregated search can
 * still resolve any East Money symbol (A shares, HK, US, futures). The
 * smallest bar is 1 minute; the free endpoint serves the latest session for
 * 1m and a longer window for 5m+.
 * All network functions take an injectable transport for unit tests.
 */
import type { AdjustMode, PeriodSpec, RawCandle } from "./data";
import { httpGet } from "./net";
import type { SymbolCategory, SymbolInfo } from "./symbols";

const SUGGEST_API = "https://searchapi.eastmoney.com/api/suggest/get";
const SUGGEST_TOKEN = "D43BF722C8E33BDC906FB84D85E326E8";

/**
 * The quote API is served by several hosts. A single host occasionally resets
 * the connection ("Failed to fetch" in the browser), so a request walks this
 * list instead of giving up on the first network error.
 */
const KLINE_HOSTS = [
  "https://push2his.eastmoney.com",
  "https://push2.eastmoney.com",
  "https://33.push2his.eastmoney.com",
];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** GET + JSON with two quick retries: a dropped connection is usually a
 *  transient reset, not a dead endpoint. HTTP errors are not retried. */
async function requestJson(url: string, fetcher: FetchLike, attempts = 3): Promise<unknown> {
  let lastError: unknown = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetcher(url);
      if (!res.ok) throw Object.assign(new Error(`${res.status} ${res.statusText}`), { httpStatus: res.status });
      return await res.json();
    } catch (err) {
      lastError = err;
      if ((err as { httpStatus?: number }).httpStatus) break;
      if (i < attempts - 1) await sleep(300 * (i + 1));
    }
  }
  throw lastError;
}

/** Canonical symbols are East Money quote ids (`market.code`). */
export function isEastmoneySymbol(code: string): boolean {
  return eastmoneySecid(code) !== null || /^[A-Za-z][A-Za-z0-9._-]*$/.test(code.trim());
}

/** 1 = Shanghai, 0 = Shenzhen, 116 = Hong Kong; other markets need an explicit prefix. */
export function eastmoneySecid(code: string): string | null {
  const s = code.trim().toUpperCase();
  const prefixed = /^(\d{1,4})\.([A-Z0-9._-]+)$/.exec(s);
  if (prefixed) return `${Number(prefixed[1])}.${prefixed[2]}`;
  if (/^\d{6}$/.test(s)) return `${/^[69]/.test(s) ? "1" : "0"}.${s}`;
  if (/^\d{5}$/.test(s)) return `116.${s}`;
  return null;
}

function categoryFromMarketNumber(market: string, code: string): SymbolCategory {
  switch (market) {
    case "1": return /^[69]/.test(code) ? "sh" : "sh";
    case "0": return /^3/.test(code) ? "gem" : "sz";
    case "116": return "hk";
    case "105":
    case "106":
    case "107": return "us";
    case "113":
    case "114":
    case "115":
    case "8": return "futures";
    default: return "stock";
  }
}

export function categoryForCode(code: string): SymbolCategory {
  const secid = eastmoneySecid(code);
  if (!secid) return "stock";
  const [market, symbol] = secid.split(".");
  return categoryFromMarketNumber(market, symbol);
}

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; statusText: string; json(): Promise<unknown> }>;

/** The API checks the referer; the desktop bridge sends it from Rust. */
const REFERER = "https://quote.eastmoney.com/";

const defaultTransport: FetchLike = (url) => httpGet(url, REFERER);

const KLT_MIN = [1, 5, 15, 30] as const;

/**
 * East Money only accepts a fixed set of intervals. Unsupported counts are
 * built from the largest supported divisor and merged locally, so 2m, 3m,
 * 10m, 20m, custom N-minute and N-hour periods still work.
 */
export function kltForPeriod(period: PeriodSpec): { klt: number; group: number; intraday: boolean } {
  if (period.unit === "m") {
    const n = Math.max(1, Math.floor(period.count));
    const divisor = KLT_MIN.filter((k) => n % k === 0).slice(-1)[0] ?? 1;
    return { klt: divisor, group: Math.max(1, n / divisor), intraday: true };
  }
  if (period.unit === "h") {
    return { klt: 60, group: Math.max(1, Math.floor(period.count)), intraday: true };
  }
  if (period.unit === "w") return { klt: 102, group: Math.max(1, Math.floor(period.count)), intraday: false };
  if (period.unit === "mo") return { klt: 103, group: Math.max(1, Math.floor(period.count)), intraday: false };
  return { klt: 101, group: Math.max(1, Math.floor(period.count)), intraday: false };
}

function utcSeconds(y: number, mo: number, d: number, hh?: number, mm?: number): number {
  if (hh == null || mm == null) return Date.UTC(y, mo - 1, d) / 1000;
  // East Money intraday stamps are China Standard Time (UTC+8).
  return (Date.UTC(y, mo - 1, d, hh - 8, mm) / 1000);
}

/** Parse the `f51..f58` strings: date, open, close, high, low, volume, amount, amplitude. */
export function parseKlines(rows: unknown): RawCandle[] {
  if (!Array.isArray(rows)) return [];
  const out: RawCandle[] = [];
  for (const row of rows) {
    if (typeof row !== "string") continue;
    const parts = row.split(",");
    const stamp = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(parts[0] ?? "");
    if (!stamp) continue;
    const time = utcSeconds(Number(stamp[1]), Number(stamp[2]), Number(stamp[3]),
      stamp[4] == null ? undefined : Number(stamp[4]), stamp[5] == null ? undefined : Number(stamp[5]));
    const open = Number(parts[1]);
    const close = Number(parts[2]);
    const high = Number(parts[3]);
    const low = Number(parts[4]);
    const volume = Number(parts[5]);
    if (![time, open, close, high, low].every(Number.isFinite)) continue;
    out.push({
      time, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close,
      volume: Number.isFinite(volume) ? volume : undefined,
    });
  }
  return out;
}

/** Merge N consecutive bars; intraday bars are never merged across sessions. */
export function groupCandles(rows: RawCandle[], group: number, intraday: boolean): RawCandle[] {
  const n = Math.max(1, Math.floor(group));
  if (n === 1) return rows.map((c) => ({ ...c }));
  const out: RawCandle[] = [];
  let bucket: RawCandle | null = null;
  let taken = 0;
  let session = "";
  for (const c of rows) {
    const key = intraday ? new Date(c.time * 1000).toISOString().slice(0, 10) : "";
    if (!bucket || (intraday && key !== session)) {
      if (bucket) out.push(bucket);
      bucket = { ...c };
      taken = 1;
      session = key;
    } else {
      bucket.high = Math.max(bucket.high, c.high);
      bucket.low = Math.min(bucket.low, c.low);
      bucket.close = c.close;
      if (c.volume != null) bucket.volume = (bucket.volume ?? 0) + c.volume;
      taken++;
    }
    if (taken >= n && bucket) {
      out.push(bucket);
      bucket = null;
      taken = 0;
    }
  }
  if (bucket) out.push(bucket);
  return out;
}

export async function fetchEastmoneyCandles(
  symbol: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  fetcher: FetchLike = defaultTransport,
): Promise<RawCandle[]> {
  const secid = eastmoneySecid(symbol);
  if (!secid) throw new Error(`${symbol} needs a market-prefixed code, e.g. 116.00700 or 105.AAPL`);
  const { klt, group, intraday } = kltForPeriod(period);
  // Only A shares have adjustment factors; HK/US/futures ignore fqt.
  const market = secid.split(".")[0];
  const fqt = (market === "1" || market === "0")
    ? (adjust === "forward" ? 1 : adjust === "backward" ? 2 : 0)
    : 0;
  const query = `?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58&klt=${klt}&fqt=${fqt}&beg=0&end=20500101&lmt=10000`;
  // Try the canonical host first, then the mirrors: one reset host must not
  // empty the chart for the whole session.
  let payload: unknown = null;
  let failure: unknown = null;
  for (const host of KLINE_HOSTS) {
    try {
      payload = await requestJson(`${host}/api/qt/stock/kline/get${query}`, fetcher);
      failure = null;
      break;
    } catch (err) {
      failure = err;
    }
  }
  if (failure) throw failure;
  const data = (payload as { data?: { klines?: unknown } }).data;
  const rows = parseKlines(data?.klines);
  if (!rows.length) throw new Error(`No East Money candles for ${symbol}`);
  return groupCandles(rows, group, intraday);
}

export type Jsonp = (url: string) => Promise<unknown>;

/** One watchlist quote: last price and today's change. */
export type Quote = { price: number; change: number; percent: number };

const QUOTE_API = "https://push2.eastmoney.com/api/qt/ulist.np/get";

/** Batch quotes for the watchlist rows (price, change, change %). Best effort:
 *  a failed request simply leaves the rows without numbers. */
export async function fetchEastmoneyQuotes(
  codes: readonly string[],
  fetcher: FetchLike = defaultTransport,
): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  const secids: Array<[string, string]> = [];
  for (const code of codes) {
    const secid = eastmoneySecid(code);
    if (secid) secids.push([code, secid]);
  }
  if (!secids.length) return out;
  const url = `${QUOTE_API}?secids=${secids.map(([, id]) => id).join(",")}`
    + "&fields=f2,f3,f4,f12,f13&fltt=2&invt=2&ut=fa5fd1943c7b386f172d6893dbfba10b";
  const payload = await requestJson(url, fetcher, 2);
  const diff = (payload as { data?: { diff?: unknown } }).data?.diff;
  const rows = Array.isArray(diff) ? diff : Object.values(diff ?? {});
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const secid = `${r.f13}.${r.f12}`;
    const hit = secids.find(([, id]) => id === secid);
    if (!hit) continue;
    const price = Number(r.f2);
    const percent = Number(r.f3);
    const change = Number(r.f4);
    if (![price, percent, change].every(Number.isFinite)) continue;
    out.set(hit[0], { price, change, percent });
  }
  return out;
}

/** The suggest endpoint does not send CORS headers; JSONP is the documented browser path. */
export function jsonp(url: string, timeout = 8000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const name = `lwcd_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement("script");
    const root = window as unknown as Record<string, unknown>;
    const timer = window.setTimeout(() => { cleanup(); reject(new Error("Search timed out")); }, timeout);
    const cleanup = () => {
      window.clearTimeout(timer);
      delete root[name];
      script.remove();
    };
    root[name] = (data: unknown) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("Search request failed")); };
    script.src = `${url}${url.includes("?") ? "&" : "?"}cb=${name}`;
    document.head.appendChild(script);
  });
}

export async function searchEastmoney(query: string, transport: Jsonp = jsonp): Promise<SymbolInfo[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `${SUGGEST_API}?input=${encodeURIComponent(q)}&type=14&token=${SUGGEST_TOKEN}&count=15`;
  const payload: unknown = await transport(url);
  const data = (payload as { QuotationCodeTable?: { Data?: unknown } }).QuotationCodeTable?.Data;
  if (!Array.isArray(data)) return [];
  const out: SymbolInfo[] = [];
  const seen = new Set<string>();
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const display = String(r.Code ?? "").trim();
    const name = String(r.Name ?? "").trim();
    if (!display || !name) continue;
    const secid = String(r.QuoteID ?? "").trim() || (r.MktNum ? `${r.MktNum}.${display}` : eastmoneySecid(display));
    if (!secid || seen.has(secid)) continue;
    seen.add(secid);
    const [m, c] = secid.split(".");
    out.push({ code: secid, display, zh: name, en: name, category: categoryFromMarketNumber(m, c) });
  }
  return out;
}

/** Plain A/HK codes map directly; US and futures names are resolved by search. */
export async function resolveEastmoneySymbol(query: string, transport: Jsonp = jsonp): Promise<string | null> {
  const q = query.trim();
  const direct = eastmoneySecid(q);
  if (direct) return direct;
  if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(q)) return null;
  const found = await searchEastmoney(q, transport);
  const exact = found.find((s) => (s.display ?? s.code).toUpperCase() === q.toUpperCase());
  return (exact ?? found[0])?.code ?? null;
}
