/**
 * K-line file import and watchlist import: the parsers must survive the
 * shapes other software actually exports (east-money tables, GBK-ish CSV,
 * text codes with leading zeros).
 */
import { describe, expect, it } from "vitest";
import type { Candle, UTCTimestamp } from "../demo/data";
import { candlesToCsv, parseCandleFile, parseCandleGrid, parseCandleStamp } from "../demo/kline-io";
import { matchWatchRows, parseWatchGrid, parseWatchTable, type WatchRow } from "../demo/watchlist-io";
import type { SymbolInfo } from "../demo/symbols";

describe("parseCandleStamp", () => {
  it("parses daily dates at UTC midnight", () => {
    expect(parseCandleStamp("2021-08-23")).toBe(Date.UTC(2021, 7, 23) / 1000);
    expect(parseCandleStamp("2021/8/23")).toBe(Date.UTC(2021, 7, 23) / 1000);
    expect(parseCandleStamp("20210823")).toBe(Date.UTC(2021, 7, 23) / 1000);
  });

  it("parses intraday stamps as China wall-clock minus 8h", () => {
    expect(parseCandleStamp("2021-08-23 09:31")).toBe(Date.UTC(2021, 7, 23, 1, 31) / 1000);
    expect(parseCandleStamp("202108230931")).toBe(Date.UTC(2021, 7, 23, 1, 31) / 1000);
  });

  it("returns null for junk", () => {
    expect(parseCandleStamp("时间")).toBeNull();
    expect(parseCandleStamp("")).toBeNull();
  });
});

describe("parseCandleTable", () => {
  it("reads the east-money positional order with a header", () => {
    const text = [
      "日期,开盘,最高,最低,收盘,成交量",
      "2021-08-23,10.00,11.00,9.50,10.50,12345",
      "2021-08-24,10.50,12.00,10.40,11.80,23456",
    ].join("\n");
    const { candles, skipped } = parseCandleFile(text);
    expect(skipped).toBe(0);
    expect(candles).toHaveLength(2);
    expect(candles[0].open).toBe(10);
    expect(candles[0].close).toBe(10.5);
    expect(candles[1].volume).toBe(23456);
  });

  it("reads headerless rows positionally", () => {
    const text = "2021/08/23\t10\t11\t9.5\t10.5\t100\n2021/08/24\t10.5\t12\t10.4\t11.8\t200";
    const { candles } = parseCandleFile(text);
    expect(candles).toHaveLength(2);
    expect(candles[1].high).toBe(12);
  });

  it("reorders columns when the header names them differently", () => {
    const text = [
      "date,close,open,high,low,volume",
      "2021-08-23,10.5,10,11,9.5,1",
    ].join("\n");
    const { candles } = parseCandleFile(text);
    expect(candles[0].open).toBe(10);
    expect(candles[0].close).toBe(10.5);
  });

  it("counts bad rows as skipped instead of throwing", () => {
    const text = "日期,开,高,低,收,量\n垃圾行,1,2,3,4,5\n2021-08-23,1,2,1.5,1.8,7";
    const { candles, skipped } = parseCandleFile(text);
    expect(candles).toHaveLength(1);
    expect(skipped).toBe(1);
  });

  it("reads a SheetJS grid", () => {
    const grid = [
      ["日期", "开", "高", "低", "收", "量"],
      ["2021-08-23", 10, 11, 9.5, 10.5, 100],
    ];
    const { candles } = parseCandleGrid(grid);
    expect(candles[0].close).toBe(10.5);
  });

  it("parses a JSON array too", () => {
    const { candles } = parseCandleFile('[{"time":1629676800,"open":1,"high":2,"low":0.5,"close":1.5,"volume":9}]');
    expect(candles[0].volume).toBe(9);
  });
});

describe("candlesToCsv", () => {
  it("prints 时间,开,高,低,收,量 with BOM-safe Chinese header", () => {
    const bar: Candle = { time: (Date.UTC(2021, 7, 23) / 1000) as UTCTimestamp, open: 10, high: 11, low: 9.5, close: 10.5, volume: 5 };
    const csv = candlesToCsv([bar]);
    expect(csv.split("\r\n")[0]).toBe("时间,开,高,低,收,量");
    expect(csv).toContain("2021-08-23,10,11,9.5,10.5,5");
  });
});

const sym = (code: string, zh = code): SymbolInfo => ({ code, display: code.replace(/^\d+\./, ""), zh, en: zh, category: "stock" });

describe("watchlist import", () => {
  it("reads the east-money export columns (代码 / 名称), text codes intact", () => {
    const text = [
      "初始,代码,名称,最新,涨幅%",
      "1,01810,小米集团-W,24.10,-1.2",
      "2,002594,比亚迪,73.36,1.0",
      "3,BK0984,华为汽车,—,—",
    ].join("\n");
    const rows = parseWatchTable(text);
    expect(rows.map((r) => r.code)).toEqual(["01810", "002594", "BK0984"]);
    expect(rows[0].name).toBe("小米集团-W");
  });

  it("parses a SheetJS grid with the same columns", () => {
    const grid = [["初始", "代码", "名称"], [1, "002129", "TCL中环"]];
    expect(parseWatchGrid(grid)).toEqual([{ code: "002129", name: "TCL中环" }]);
  });

  it("matches 6-digit codes locally (SH/SZ rule) without any network", async () => {
    const rows: WatchRow[] = [{ code: "002594", name: "比亚迪" }, { code: "600733", name: "北汽蓝谷" }];
    const matches = await matchWatchRows(rows, async () => []);
    expect(matches[0].symbol?.code).toBe("0.002594");
    expect(matches[1].symbol?.code).toBe("1.600733");
    expect(matches[0].reason).toBe("code");
  });

  it("resolves HK 5-digit codes and dedupes repeats", async () => {
    const rows: WatchRow[] = [{ code: "01810", name: "小米集团-W" }, { code: "01810", name: "小米集团-W" }];
    const matches = await matchWatchRows(rows, async () => []);
    expect(matches[0].symbol?.code).toBe("116.01810");
    expect(matches[1].reason).toBe("duplicate");
  });

  it("falls back to the search callback by name and reports failures", async () => {
    const rows: WatchRow[] = [{ code: "BK0984", name: "华为汽车" }, { code: "XX123", name: "不存在" }];
    const matches = await matchWatchRows(rows, async (q) =>
      q === "华为汽车" ? [sym("90.BK0984", "华为汽车")] : []);
    expect(matches[0].symbol?.code).toBe("90.BK0984");
    expect(matches[0].reason).toBe("name");
    expect(matches[1].symbol).toBeUndefined();
  });
});
