/** East Money adapter: codes, period mapping, K-line parsing and quote lists. */
import { describe, expect, it, vi } from "vitest";
import { customPeriod, periodFromId } from "../demo/data";
import {
  eastmoneySecid, fetchEastmoneyCandles, fetchEastmoneyMarket, groupCandles,
  kltForPeriod, parseKlines, searchEastmoney,
} from "../demo/eastmoney";
import { normalizeDataSource } from "../demo/provider";

const jsonResponse = (payload: unknown) => ({
  ok: true, status: 200, statusText: "OK", json: async () => payload,
});

describe("East Money symbol and period mapping", () => {
  it("maps Shanghai and Shenzhen codes to secids", () => {
    expect(eastmoneySecid("600519")).toBe("1.600519");
    expect(eastmoneySecid("688981")).toBe("1.688981");
    expect(eastmoneySecid("000001")).toBe("0.000001");
    expect(eastmoneySecid("300750")).toBe("0.300750");
    expect(eastmoneySecid("AAPL")).toBeNull();
  });

  it("uses East Money intervals and merges unsupported counts locally", () => {
    expect(kltForPeriod(periodFromId("1m"))).toEqual({ klt: 1, group: 1, intraday: true });
    expect(kltForPeriod(periodFromId("2m"))).toEqual({ klt: 1, group: 2, intraday: true });
    expect(kltForPeriod(periodFromId("10m"))).toEqual({ klt: 5, group: 2, intraday: true });
    expect(kltForPeriod(periodFromId("4h"))).toEqual({ klt: 60, group: 4, intraday: true });
    expect(kltForPeriod(periodFromId("1d"))).toEqual({ klt: 101, group: 1, intraday: false });
    expect(kltForPeriod(periodFromId("1w"))).toEqual({ klt: 102, group: 1, intraday: false });
    expect(kltForPeriod(periodFromId("quarter"))).toEqual({ klt: 103, group: 3, intraday: false });
    expect(kltForPeriod(customPeriod(3, "d"))).toEqual({ klt: 101, group: 3, intraday: false });
  });
});

describe("East Money K-line parsing", () => {
  it("reads date/open/close/high/low order and China intraday time", () => {
    const rows = parseKlines([
      "2026-11-27,10,12,13,9,100,1000,1.2",
      "2026-11-27 09:35,12,13,14,11,10,100,1.1",
      "bad row",
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0].close).toBe(12);
    expect(rows[0].high).toBe(13);
    expect(rows[0].low).toBe(9);
    expect(rows[0].time).toBe(Date.UTC(2026, 10, 27) / 1000);
    expect(rows[1].time).toBe(Date.UTC(2026, 10, 27, 1, 35) / 1000);
  });

  it("merges bars without crossing trading sessions for intraday periods", () => {
    const rows = [
      { time: Date.UTC(2026, 10, 27, 1, 35) / 1000, open: 1, high: 2, low: 0.5, close: 1.5 },
      { time: Date.UTC(2026, 10, 27, 1, 40) / 1000, open: 1.5, high: 3, low: 1, close: 2 },
      { time: Date.UTC(2026, 10, 28, 1, 35) / 1000, open: 2, high: 4, low: 1.5, close: 3 },
    ];
    expect(groupCandles(rows, 2, true)).toEqual([
      { time: rows[0].time, open: 1, high: 3, low: 0.5, close: 2 },
      rows[2],
    ]);
    expect(groupCandles(rows, 2, false)).toHaveLength(2);
  });

  it("builds a URL with secid, adjusted mode and interval", async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse({
      data: { klines: ["2026-11-27,10,12,13,9,100,1000,1.2"] },
    }));
    const candles = await fetchEastmoneyCandles("600519", periodFromId("1d"), "forward", fetcher);
    expect(candles).toHaveLength(1);
    const url = String(fetcher.mock.calls[0][0]);
    expect(url).toContain("secid=1.600519");
    expect(url).toContain("klt=101");
    expect(url).toContain("fqt=1");
  });
});

describe("East Money quote lists and search", () => {
  it("parses Shanghai, Shenzhen and ChiNext lists", async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse({
      data: { total: 2, diff: [
        { f12: "600519", f13: 1, f14: "贵州茅台" },
        { f12: "300750", f13: 0, f14: "宁德时代" },
      ] },
    }));
    const sh = await fetchEastmoneyMarket("sh", fetcher);
    const gem = await fetchEastmoneyMarket("gem", fetcher);
    expect(sh.map((s) => s.category)).toEqual(["sh", "sh"]);
    expect(gem.map((s) => s.category)).toEqual(["gem", "gem"]);
    expect(String(fetcher.mock.calls[1][0])).toContain("fs=m%3A0%2Bt%3A80");
  });

  it("parses JSONP suggestions into catalogue entries", async () => {
    const transport = vi.fn(async (_url: string) => ({
      QuotationCodeTable: { Data: [
        { Code: "600519", Name: "贵州茅台" },
        { Code: "300750", Name: "宁德时代" },
      ] },
    }));
    const found = await searchEastmoney("茅台", transport);
    expect(found.map((s) => s.code)).toEqual(["600519", "300750"]);
    expect(found.map((s) => s.category)).toEqual(["sh", "gem"]);
    expect(String(transport.mock.calls[0][0])).toContain("input=%E8%8C%85%E5%8F%B0");
  });
});

describe("data source settings", () => {
  it("defaults to East Money and keeps legacy custom templates", () => {
    expect(normalizeDataSource({}).provider).toBe("eastmoney");
    expect(normalizeDataSource({ apiTemplate: "https://api/x" })).toEqual({
      provider: "custom", apiTemplate: "https://api/x",
    });
    expect(normalizeDataSource({ provider: "demo", apiTemplate: "ignored" }).provider).toBe("demo");
  });
});
