/**
 * Tencent fallback source. East Money's push2 CDN is reset on some networks
 * (TLS completes, then the connection dies), so the workbench asks Tencent
 * before giving up. The row layout differs from East Money — the close price
 * sits in the third column, not the last — which is exactly what these tests
 * guard.
 */
import { describe, expect, it, vi } from "vitest";
import { customPeriod, periodFromId } from "../demo/data";
import { parseKlines } from "../demo/eastmoney";
import {
  fetchTencentCandles, fetchTencentQuotes, parseTencentKlines, parseTencentQuotes,
  secidFromTencent, tencentRequest, tencentSymbol, tencentSymbols, tencentTime,
} from "../demo/tencent";

const textResponse = (payload: unknown) => ({
  ok: true,
  status: 200,
  statusText: "OK",
  text: async () => JSON.stringify(payload),
  json: async () => payload,
});

describe("Tencent symbol mapping", () => {
  it("maps East Money secids to Tencent codes", () => {
    expect(tencentSymbol("1.600519")).toBe("sh600519");
    expect(tencentSymbol("0.000001")).toBe("sz000001");
    expect(tencentSymbol("116.00700")).toBe("hk00700");
    // US listings need an exchange suffix; NASDAQ is the first guess for 105.
    expect(tencentSymbol("105.aapl")).toBe("usAAPL.OQ");
    expect(tencentSymbol("106.BABA")).toBe("usBABA.N");
    expect(tencentSymbols("106.BABA")).toEqual(["usBABA.N", "usBABA.OQ"]);
  });

  it("returns null for markets Tencent does not serve", () => {
    expect(tencentSymbol("8.IF2603")).toBeNull();
    expect(tencentSymbol("nonsense")).toBeNull();
  });

  it("round-trips back to secids", () => {
    expect(secidFromTencent("sh600519")).toBe("1.600519");
    expect(secidFromTencent("sz300750")).toBe("0.300750");
    expect(secidFromTencent("hk00700")).toBe("116.00700");
    expect(secidFromTencent("usAAPL")).toBe("105.AAPL");
    expect(secidFromTencent("usAAPL.OQ")).toBe("105.AAPL");
    expect(secidFromTencent("xx123")).toBeNull();
  });
});

describe("Tencent interval mapping", () => {
  it("uses a native interval when Tencent has one", () => {
    expect(tencentRequest(periodFromId("5m"), "none")).toMatchObject({ path: "intraday", interval: "m5", group: 1 });
    expect(tencentRequest(periodFromId("30m"), "none")).toMatchObject({ interval: "m30", group: 1 });
    expect(tencentRequest(periodFromId("1d"), "none")).toMatchObject({ path: "daily", interval: "day", group: 1 });
    expect(tencentRequest(periodFromId("1w"), "none")).toMatchObject({ interval: "week" });
    expect(tencentRequest(periodFromId("quarter"), "none")).toMatchObject({ interval: "month", group: 3 });
  });

  it("merges locally for intervals Tencent lacks", () => {
    expect(tencentRequest(periodFromId("2m"), "none")).toMatchObject({ interval: "m1", group: 2 });
    expect(tencentRequest(periodFromId("10m"), "none")).toMatchObject({ interval: "m5", group: 2 });
    expect(tencentRequest(periodFromId("20m"), "none")).toMatchObject({ interval: "m5", group: 4 });
    expect(tencentRequest(periodFromId("4h"), "none")).toMatchObject({ interval: "m60", group: 4 });
    expect(tencentRequest(customPeriod(3, "d"), "none")).toMatchObject({ interval: "day", group: 3 });
  });

  it("picks the adjustment Tencent expects per market", () => {
    expect(tencentRequest(periodFromId("1d"), "forward", "1").fq).toBe("qfq");
    expect(tencentRequest(periodFromId("1d"), "backward", "1").fq).toBe("hfq");
    expect(tencentRequest(periodFromId("1d"), "none", "1").fq).toBe("");
    // Hong Kong / US have no unadjusted feed worth asking for.
    expect(tencentRequest(periodFromId("1d"), "none", "116").fq).toBe("qfq");
  });
});

describe("Tencent time and row parsing", () => {
  it("reads daily dates as UTC midnights", () => {
    expect(tencentTime("2026-12-03")).toBe(Date.UTC(2026, 11, 3) / 1000);
  });

  it("reads intraday stamps as China time", () => {
    // 2026-12-03 14:35 CST == 06:35 UTC
    expect(tencentTime("202612031435")).toBe(Date.UTC(2026, 11, 3, 6, 35) / 1000);
  });

  it("rejects unknown stamps", () => {
    expect(tencentTime("03/12/2026")).toBeNull();
    expect(tencentTime("")).toBeNull();
  });

  it("maps [date, open, close, high, low, volume] in that order", () => {
    const rows = parseTencentKlines([
      ["2026-12-03", "10.0", "12.0", "13.0", "9.5", "1000"],
      ["2026-12-02", "9.0", "9.5", "9.8", "8.8", "800"],
      ["bad"],
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ open: 10, close: 12, high: 13, low: 9.5, volume: 1000 });
    // Sorted oldest first, like every other source in the workbench.
    expect(rows[0].time).toBeLessThan(rows[1].time);
  });

  it("clamps high/low when the feed disagrees with open/close", () => {
    const [row] = parseTencentKlines([["2026-12-03", "10", "12", "11", "11", "1"]]);
    expect(row.high).toBe(12);
    expect(row.low).toBe(10);
  });

  it("agrees with the East Money parser on the same numbers", () => {
    const tencent = parseTencentKlines([["2026-12-03", "10", "12", "13", "9.5", "1000"]])[0];
    const eastmoney = parseKlines(["2026-12-03,10,12,13,9.5,1000,0,0"])[0];
    expect(tencent).toEqual(eastmoney);
  });
});

describe("Tencent candle requests", () => {
  it("asks the intraday endpoint for minutes and groups the answer", async () => {
    const calls: string[] = [];
    const rows = Array.from({ length: 4 }, (_, i) => [
      `2026120314${String(30 + i * 5).padStart(2, "0")}`, "10", "11", "12", "9", "100",
    ]);
    const transport = vi.fn(async (url: string) => {
      calls.push(url);
      return textResponse({ code: 0, data: { sh600519: { m5: rows } } });
    });
    const candles = await fetchTencentCandles("1.600519", periodFromId("10m"), "none", transport);
    expect(calls[0]).toContain("mkline?param=sh600519,m5");
    expect(candles).toHaveLength(2);
    expect(candles[0].open).toBe(10);
    expect(candles[1].close).toBe(11);
  });

  it("prefers the adjusted table the request asked for", async () => {
    const transport = vi.fn(async () => textResponse({
      data: { sh600519: { day: [["2026-12-03", "1", "1", "1", "1", "1"]], qfqday: [["2026-12-03", "10", "12", "13", "9", "5"]] } },
    }));
    const candles = await fetchTencentCandles("1.600519", periodFromId("1d"), "forward", transport);
    expect(candles[0]).toMatchObject({ open: 10, close: 12 });
  });

  it("throws on an empty table so the caller can fall back to the cache", async () => {
    const transport = vi.fn(async () => textResponse({ data: { sh600519: { version: "16" } } }));
    await expect(fetchTencentCandles("1.600519", periodFromId("1d"), "none", transport))
      .rejects.toThrow("No Tencent candles");
  });

  it("refuses markets it cannot serve instead of requesting garbage", async () => {
    const transport = vi.fn();
    await expect(fetchTencentCandles("8.IF2603", periodFromId("1d"), "none", transport))
      .rejects.toThrow("does not serve");
    expect(transport).not.toHaveBeenCalled();
  });

  it("tries the other US exchange suffix when the first table is a stub", async () => {
    const calls: string[] = [];
    const transport = vi.fn(async (url: string) => {
      calls.push(url);
      const rows = url.includes("usBABA.N")
        ? [["2011-06-02", "1", "1", "1", "1", "1"]]
        : Array.from({ length: 6 }, (_, i) => [`2026-12-0${i + 1}`, "10", "11", "12", "9", "100"]);
      return textResponse({ data: { [url.includes("usBABA.N") ? "usBABA.N" : "usBABA.OQ"]: { day: rows } } });
    });
    const candles = await fetchTencentCandles("106.BABA", periodFromId("1d"), "none", transport);
    expect(calls).toHaveLength(2);
    expect(candles).toHaveLength(6);
  });

  it("reports an HTTP failure with its status", async () => {
    const transport = vi.fn(async () => ({ ok: false, status: 502, statusText: "Bad Gateway", text: async () => "", json: async () => ({}) }));
    await expect(fetchTencentCandles("1.600519", periodFromId("1d"), "none", transport))
      .rejects.toThrow("Tencent 502");
  });
});

describe("Tencent quotes", () => {
  // Real layout: index 3 = last price, 31 = change, 32 = change percent.
  const quoteLine = (symbol: string, name: string, price: number, change: number, percent: number): string => {
    const fields = Array.from({ length: 33 }, () => "0");
    fields[0] = "1";
    fields[1] = name;
    fields[2] = symbol.slice(2);
    fields[3] = String(price);
    fields[4] = String(price - change);
    fields[30] = "20261203150000";
    fields[31] = String(change);
    fields[32] = String(percent);
    return `v_${symbol}="${fields.join("~")}";`;
  };
  const body = [
    quoteLine("sh000001", "上证指数", 3664.02, -3.74, -0.1),
    quoteLine("sz399001", "深证成指", 11035.2, -27.23, -0.25),
    'v_pv_none_match="1";',
  ].join("\n");

  it("reads price, change and percent from the GBK blob", () => {
    const quotes = parseTencentQuotes(body);
    expect(quotes.get("1.000001")).toEqual({ price: 3664.02, change: -3.74, percent: -0.1 });
    expect(quotes.get("0.399001")).toEqual({ price: 11035.2, change: -27.23, percent: -0.25 });
    expect(quotes.size).toBe(2);
  });

  it("batches one request for every code it can map", async () => {
    const transport = vi.fn(async () => ({ ok: true, status: 200, statusText: "OK", text: async () => body, json: async () => ({}) }));
    const quotes = await fetchTencentQuotes(["1.000001", "0.399001", "8.IF2603"], transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect((transport.mock.calls[0] as unknown as [string])[0]).toBe("https://qt.gtimg.cn/q=sh000001,sz399001");
    expect(quotes.size).toBe(2);
  });

  it("skips unusable codes without a request", async () => {
    const transport = vi.fn();
    const quotes = await fetchTencentQuotes(["8.IF2603"], transport);
    expect(transport).not.toHaveBeenCalled();
    expect(quotes.size).toBe(0);
  });
});
