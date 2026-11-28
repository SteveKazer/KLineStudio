/**
 * East Money (东方财富) public quotes for the workbench.
 *
 * Two endpoints are used:
 *  - clist: stock lists for Shanghai / Shenzhen / ChiNext (browser CORS OK)
 *  - kline: OHLC history; klt 1/5/15/30/60/101/102/103 and fqt 0/1/2
 * The symbol suggestion endpoint has no CORS header, so it is read with JSONP.
 * All network functions take an injectable transport for unit tests.
 */
import type { AdjustMode, PeriodSpec, RawCandle } from "./data";
import type { SymbolCategory, SymbolInfo } from "./symbols";

const KLINE_API = "https://push2his.eastmoney.com/api/qt/stock/kline/get";
const LIST_API = "https://push2.eastmoney.com/api/qt/clist/get";
const SUGGEST_API = "https://searchapi.eastmoney.com/api/suggest/get";
const SUGGEST_TOKEN = "D43BF722C8E33BDC906FB84D85E326E8";

export type EastmoneyMarket = "sh" | "sz" | "gem";

export type MarketDef = { id: EastmoneyMarket; labelKey: string; fs: string };

/** Shanghai A + STAR, Shenzhen A + ChiNext, and ChiNext alone. */
export const EASTMONEY_MARKETS: MarketDef[] = [
  { id: "sh", labelKey: "marketSh", fs: "m:1+t:2,m:1+t:23" },
  { id: "sz", labelKey: "marketSz", fs: "m:0+t:6,m:0+t:80" },
  { id: "gem", labelKey: "marketGem", fs: "m:0+t:80" },
];

export function isEastmoneySymbol(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

/** 1 = Shanghai (including STAR), 0 = Shenzhen (including ChiNext). */
export function eastmoneySecid(code: string): string | null {
  const s = code.trim();
  if (!isEastmoneySymbol(s)) return null;
  return `${/^[69]/.test(s) ? "1" : "0"}.${s}`;
}

export function categoryForCode(code: string): SymbolCategory {
  if (/^(688|689)/.test(code)) return "sh";
  if (/^6/.test(code)) return "sh";
  if (/^3/.test(code)) return "gem";
  if (/^[08]/.test(code)) return "sz";
  return "stock";
}

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; statusText: string; json(): Promise<unknown> }>;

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
    if (![time, open, close, high, low].every(Number.isFinite)) continue;
    out.push({ time, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close });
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
  code: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  fetcher: FetchLike = fetch as FetchLike,
): Promise<RawCandle[]> {
  const secid = eastmoneySecid(code);
  if (!secid) throw new Error(`${code} is not an East Money A-share code`);
  const { klt, group, intraday } = kltForPeriod(period);
  const fqt = adjust === "forward" ? 1 : adjust === "backward" ? 2 : 0;
  const url = `${KLINE_API}?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58&klt=${klt}&fqt=${fqt}&beg=0&end=20500101&lmt=1200`;
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const payload: unknown = await res.json();
  const data = (payload as { data?: { klines?: unknown } }).data;
  const rows = parseKlines(data?.klines);
  if (!rows.length) throw new Error(`No East Money candles for ${code}`);
  return groupCandles(rows, group, intraday);
}

function parseList(data: unknown, fallbackCategory: SymbolCategory): SymbolInfo[] {
  const diff = (data as { data?: { diff?: unknown } }).data?.diff;
  if (!Array.isArray(diff)) return [];
  const out: SymbolInfo[] = [];
  for (const row of diff) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const code = String(r.f12 ?? "").trim();
    const name = String(r.f14 ?? "").trim();
    if (!/^\d{6}$/.test(code) || !name) continue;
    out.push({ code, zh: name, en: name, category: fallbackCategory });
  }
  return out;
}

export async function fetchEastmoneyMarket(
  market: EastmoneyMarket,
  fetcher: FetchLike = fetch as FetchLike,
  limit = 100,
): Promise<SymbolInfo[]> {
  const def = EASTMONEY_MARKETS.find((m) => m.id === market);
  if (!def) return [];
  const url = `${LIST_API}?pn=1&pz=${Math.max(1, Math.min(100, limit))}&po=1&np=1&fltt=2&invt=2&fid=f3&fs=${encodeURIComponent(def.fs)}&fields=f12,f13,f14,f2,f3`;
  const res = await fetcher(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const payload: unknown = await res.json();
  return parseList(payload, market === "gem" ? "gem" : market === "sz" ? "sz" : "sh");
}

export type Jsonp = (url: string) => Promise<unknown>;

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
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const code = String(r.Code ?? "").trim();
    const name = String(r.Name ?? "").trim();
    if (!code || !name) continue;
    out.push({ code, zh: name, en: name, category: categoryForCode(code) });
  }
  return out;
}
