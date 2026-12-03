/** East Money adapter: codes, period mapping, K-line parsing and quote lists. */
import { describe, expect, it, vi } from "vitest";
import { customPeriod, periodFromId } from "../demo/data";
import {
  eastmoneySecid, fetchEastmoneyCandles, fetchEastmoneyQuotes, groupCandles,
  kltForPeriod, parseKlines, resolveEastmoneySymbol, searchEastmoney,
} from "../demo/eastmoney";
import { normalizeDataSource } from "../demo/provider";

const jsonResponse = (payload: unknown) => ({
  ok: true, status: 200, statusText: "OK", json: async () => payload,
});

describe("East Money symbol and period mapping", () => {
  it("maps A-share codes and keeps explicit market prefixes for other markets", () => {
    expect(eastmoneySecid("600519")).toBe("1.600519");
    expect(eastmoneySecid("688981")).toBe("1.688981");
    expect(eastmoneySecid("000001")).toBe("0.000001");
    expect(eastmoneySecid("300750")).toBe("0.300750");
    expect(eastmoneySecid("00700")).toBe("116.00700");
    expect(eastmoneySecid("105.AAPL")).toBe("105.AAPL");
    expect(eastmoneySecid("113.snm")).toBe("113.SNM");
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

  it("builds an adjusted A-share URL with the requested interval", async () => {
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

  it("requests 1-minute bars with no adjustment for HK / US / futures", async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse({
      data: { klines: ["2026-11-27 09:35,12,13,14,11,10,100,1.1"] },
    }));
    await fetchEastmoneyCandles("116.00700", periodFromId("1m"), "forward", fetcher);
    await fetchEastmoneyCandles("113.snm", periodFromId("1m"), "forward", fetcher);
    for (const [url] of fetcher.mock.calls) {
      expect(String(url)).toContain("klt=1");
      expect(String(url)).toContain("fqt=0");
    }
  });
});

describe("East Money aggregated search", () => {
  it("parses JSONP suggestions into catalogue entries", async () => {
    const transport = vi.fn(async (_url: string) => ({
      QuotationCodeTable: { Data: [
        { Code: "600519", Name: "贵州茅台", QuoteID: "1.600519", MktNum: "1" },
        { Code: "00700", Name: "腾讯控股", QuoteID: "116.00700", MktNum: "116" },
        { Code: "AAPL", Name: "苹果", QuoteID: "105.AAPL", MktNum: "105" },
      ] },
    }));
    const found = await searchEastmoney("茅台", transport);
    expect(found.map((s) => s.code)).toEqual(["1.600519", "116.00700", "105.AAPL"]);
    expect(found.map((s) => s.category)).toEqual(["sh", "hk", "us"]);
    expect(String(transport.mock.calls[0][0])).toContain("input=%E8%8C%85%E5%8F%B0");
  });

  it("resolves plain US names to their market-prefixed secid", async () => {
    const transport = vi.fn(async (_url: string) => ({
      QuotationCodeTable: { Data: [
        { Code: "AAPL", Name: "苹果", QuoteID: "105.AAPL", MktNum: "105" },
      ] },
    }));
    expect(await resolveEastmoneySymbol("AAPL", transport)).toBe("105.AAPL");
    expect(await resolveEastmoneySymbol("600519", transport)).toBe("1.600519");
    expect(transport).toHaveBeenCalledTimes(1);
  });
});

describe("East Money watchlist quotes", () => {
  it("batches every symbol into one request and reads price/change/percent", async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse({
      data: { diff: [
        { f2: 3606.49, f3: 3.73, f4: 129.61, f12: "000001", f13: 1 },
        { f2: 10814.02, f3: -1.2, f4: -131.4, f12: "399001", f13: 0 },
      ] },
    }));
    const quotes = await fetchEastmoneyQuotes(["1.000001", "0.399001"], fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toContain("secids=1.000001,0.399001");
    expect(quotes.get("1.000001")).toEqual({ price: 3606.49, change: 129.61, percent: 3.73 });
    expect(quotes.get("0.399001")).toEqual({ price: 10814.02, change: -131.4, percent: -1.2 });
  });

  it("skips unknown and malformed rows instead of throwing", async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse({
      data: { diff: [
        { f2: 10, f3: 1, f4: 0.1, f12: "600519", f13: 1 },
        { f2: "-", f3: "-", f4: "-", f12: "000002", f13: 0 },
      ] },
    }));
    const quotes = await fetchEastmoneyQuotes(["1.600519", "0.000002", "AAPL"], fetcher);
    expect([...quotes.keys()]).toEqual(["1.600519"]);
  });

  it("does not call the endpoint when no code has a market id", async () => {
    const fetcher = vi.fn(async (_url: string) => jsonResponse({}));
    expect((await fetchEastmoneyQuotes(["AAPL"], fetcher)).size).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("data source settings", () => {
  it("defaults to East Money and maps the removed demo provider to it", () => {
    expect(normalizeDataSource({}).provider).toBe("eastmoney");
    expect(normalizeDataSource({ apiTemplate: "https://api/x" })).toMatchObject({
      provider: "custom", apiTemplate: "https://api/x",
    });
    expect(normalizeDataSource({ provider: "demo" }).provider).toBe("eastmoney");
  });

  it("keeps an AKShare bridge address and fills in the default port", () => {
    expect(normalizeDataSource({ provider: "akshare" }).akshareBase).toBe("http://127.0.0.1:8765");
    expect(normalizeDataSource({ provider: "akshare", akshareBase: "127.0.0.1:9000" }).akshareBase)
      .toBe("127.0.0.1:9000");
  });
});
