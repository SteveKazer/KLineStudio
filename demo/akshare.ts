/**
 * AKShare adapter.
 *
 * AKShare (https://github.com/akfamily/akshare) is a Python *library*, not an
 * HTTP service — a web page cannot import it. The workbench therefore talks to
 * a small local bridge (`tools/akshare_bridge.py`, ~200 lines, only needs
 * `pip install akshare`) that wraps `ak.stock_zh_a_hist`,
 * `ak.index_zh_a_hist` and `ak.stock_zh_a_hist_min_em` into one JSON endpoint.
 *
 * Protocol (kept deliberately tiny so any other bridge can implement it):
 *   GET {base}/health                      -> {"ok":true,"engine":"akshare"}
 *   GET {base}/kline?symbol=..&period=..&adjust=..
 *       -> {"rows":[{time,open,high,low,close,volume}, ...]}   (time = Unix s)
 *   A bare `[...]` array is accepted too, so a hand-written proxy still works.
 *
 * Requests go through `net.ts`: the desktop build uses the Rust bridge, which
 * also reaches 127.0.0.1 without CORS trouble, and a browser tab needs the
 * bridge to answer with `Access-Control-Allow-Origin` (it does).
 */
import type { AdjustMode, PeriodSpec, RawCandle } from "./data";
import { httpGet, type HttpGet } from "./net";

export const AKSHARE_DEFAULT_BASE = "http://127.0.0.1:8765";

/** Accept `127.0.0.1:8765`, `localhost:8765/`, `http://host:port//`. */
export function normalizeAkshareBase(input: string | undefined): string {
  const raw = String(input ?? "").trim();
  if (!raw) return AKSHARE_DEFAULT_BASE;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  return withScheme.replace(/\/+$/, "");
}

export type AkshareProbe = { ok: boolean; message: string; engine?: string };

/**
 * "测试连接" button: one cheap `/health` call. The message is an i18n key so
 * the caller can translate it, and carries the HTTP status for diagnosis.
 */
export async function probeAkshare(base: string, get: HttpGet = httpGet): Promise<AkshareProbe> {
  const url = `${normalizeAkshareBase(base)}/health`;
  try {
    const res = await get(url);
    if (!res.ok) return { ok: false, message: `HTTP ${res.status}` };
    const body = (await res.json()) as { ok?: boolean; engine?: string; error?: string };
    if (body && body.ok === false) return { ok: false, message: body.error || "bridge reported an error" };
    return { ok: true, message: "ok", engine: body?.engine ?? "akshare" };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

function rowsFrom(body: unknown): RawCandle[] {
  const list = Array.isArray(body)
    ? body
    : (body && typeof body === "object" && Array.isArray((body as { rows?: unknown }).rows)
      ? (body as { rows: unknown[] }).rows
      : null);
  if (!list) throw new Error("AKShare bridge did not return rows");
  return list
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      // `Number(null)` is 0, which would plant a bogus 1970 bar on the axis;
      // an empty time has to become NaN so the filter below drops it.
      time: r.time == null || r.time === "" ? NaN : Math.floor(Number(r.time)),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: r.volume == null || !Number.isFinite(Number(r.volume)) ? undefined : Number(r.volume),
    }))
    .filter((c) => Number.isFinite(c.time) && [c.open, c.high, c.low, c.close].every(Number.isFinite))
    .sort((a, b) => a.time - b.time);
}

export async function fetchAkshareCandles(
  base: string,
  symbol: string,
  period: PeriodSpec,
  adjust: AdjustMode,
  get: HttpGet = httpGet,
): Promise<RawCandle[]> {
  const root = normalizeAkshareBase(base);
  const query = new URLSearchParams({
    symbol: symbol.trim(),
    period: period.id,
    adjust,
    // Enough history for the swing scan (50 bars) plus a long chart.
    limit: "800",
  });
  const res = await get(`${root}/kline?${query.toString()}`);
  if (!res.ok) {
    // The bridge reports "unknown symbol" / "period not supported" as text.
    const detail = (await res.text()).trim().slice(0, 120);
    throw new Error(`HTTP ${res.status}${detail ? ` ${detail}` : ""}`);
  }
  const rows = rowsFrom(await res.json());
  if (!rows.length) throw new Error("AKShare returned no bars");
  return rows;
}
