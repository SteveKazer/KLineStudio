import { describe, expect, it } from "vitest";
import { AKSHARE_DEFAULT_BASE, fetchAkshareCandles, normalizeAkshareBase, probeAkshare } from "../demo/akshare";
import type { HttpGet, HttpText } from "../demo/net";
import { periodFromId } from "../demo/data";

const reply = (status: number, body: string): HttpText => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: status >= 200 && status < 300 ? "OK" : `HTTP ${status}`,
  text: async () => body,
  json: async () => JSON.parse(body),
});

/** Records the URL and answers with a canned body. */
function stub(status: number, body: string): { get: HttpGet; urls: string[] } {
  const urls: string[] = [];
  const get: HttpGet = async (url) => {
    urls.push(url);
    return reply(status, body);
  };
  return { get, urls };
}

describe("bridge address", () => {
  it("defaults to the documented port", () => {
    expect(normalizeAkshareBase(undefined)).toBe(AKSHARE_DEFAULT_BASE);
    expect(normalizeAkshareBase("   ")).toBe(AKSHARE_DEFAULT_BASE);
  });

  it("accepts a bare host and strips trailing slashes", () => {
    expect(normalizeAkshareBase("127.0.0.1:8765")).toBe("http://127.0.0.1:8765");
    expect(normalizeAkshareBase("http://localhost:9000///")).toBe("http://localhost:9000");
    expect(normalizeAkshareBase("https://box.local/ak/")).toBe("https://box.local/ak");
  });
});

describe("AKShare candles", () => {
  it("asks for the symbol, period, adjustment and a usable limit", async () => {
    const { get, urls } = stub(200, JSON.stringify({ rows: [] }));
    // An empty answer throws, but the request itself is what is under test.
    await expect(fetchAkshareCandles("", "600519", periodFromId("1d"), "forward", get)).rejects.toThrow();
    const url = new URL(urls[0]);
    expect(url.origin).toBe(AKSHARE_DEFAULT_BASE);
    expect(url.pathname).toBe("/kline");
    expect(url.searchParams.get("symbol")).toBe("600519");
    expect(url.searchParams.get("period")).toBe("1d");
    expect(url.searchParams.get("adjust")).toBe("forward");
    expect(url.searchParams.get("limit")).toBe("800");
  });

  it("normalises rows, drops junk and sorts by time", async () => {
    const body = JSON.stringify({
      rows: [
        { time: 1764892800, open: 12, high: 13, low: 11.5, close: 12.5, volume: 1000 },
        { time: 1764806400, open: 11, high: 12, low: 10.5, close: 11.8, volume: 900 },
        { time: null, open: 1, high: 1, low: 1, close: 1 },
        { time: 1764720000, open: "x", high: 1, low: 1, close: 1 },
      ],
    });
    const { get } = stub(200, body);
    const rows = await fetchAkshareCandles("http://127.0.0.1:8765", "000001", periodFromId("1d"), "none", get);
    expect(rows.map((r) => r.time)).toEqual([1764806400, 1764892800]);
    expect(rows[0].close).toBe(11.8);
    expect(rows[1].volume).toBe(1000);
  });

  it("accepts a bare array, so a hand-written proxy still works", async () => {
    const { get } = stub(200, JSON.stringify([
      { time: 1764806400, open: 11, high: 12, low: 10, close: 11.5 },
    ]));
    const rows = await fetchAkshareCandles("127.0.0.1:8765", "000001", periodFromId("1d"), "none", get);
    expect(rows).toHaveLength(1);
    expect(rows[0].volume).toBeUndefined();
  });

  it("surfaces the bridge's error text instead of a bare status", async () => {
    const { get } = stub(502, "KeyError: 'daily'");
    await expect(fetchAkshareCandles("", "000001", periodFromId("1d"), "none", get))
      .rejects.toThrow("502 KeyError: 'daily'");
  });

  it("rejects an answer with no usable rows", async () => {
    const { get } = stub(200, JSON.stringify({ rows: [{ time: "x" }] }));
    await expect(fetchAkshareCandles("", "000001", periodFromId("1d"), "none", get))
      .rejects.toThrow("no bars");
  });
});

describe("AKShare health probe", () => {
  it("reports the engine when the bridge is up", async () => {
    const { get, urls } = stub(200, JSON.stringify({ ok: true, engine: "akshare", version: "1.12.0" }));
    const probe = await probeAkshare("127.0.0.1:8765", get);
    expect(probe.ok).toBe(true);
    expect(probe.engine).toBe("akshare");
    expect(urls[0]).toBe("http://127.0.0.1:8765/health");
  });

  it("reports an HTTP status when the port is taken by something else", async () => {
    const { get } = stub(404, "not found");
    const probe = await probeAkshare("", get);
    expect(probe.ok).toBe(false);
    expect(probe.message).toBe("HTTP 404");
  });

  it("reports a refused connection instead of throwing", async () => {
    const get: HttpGet = async () => { throw new Error("Failed to fetch"); };
    const probe = await probeAkshare("", get);
    expect(probe.ok).toBe(false);
    expect(probe.message).toContain("Failed to fetch");
  });
});
