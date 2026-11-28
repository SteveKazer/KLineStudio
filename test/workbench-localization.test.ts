import { beforeEach, describe, expect, it } from "vitest";
import { makeLabelFormatter } from "../demo/labels";
import { displayCode, rememberSymbols, resetSymbolsForTest, searchSymbols, symbolName } from "../demo/symbols";
import type { DrawingLabel } from "../src";

describe("workbench symbol search (live metadata only)", () => {
  beforeEach(() => {
    // Each test installs only the symbols the data source would have returned.
    resetSymbolsForTest();
  });

  it("finds remembered A-share / HK / US symbols by code and name", () => {
    rememberSymbols([
      { code: "1.600519", display: "600519", zh: "贵州茅台", en: "Kweichow Moutai", category: "sh" },
      { code: "116.00700", display: "00700", zh: "腾讯控股", en: "Tencent", category: "hk" },
      { code: "105.AAPL", display: "AAPL", zh: "苹果", en: "Apple", category: "us" },
    ]);
    expect(searchSymbols("600519").map((s) => s.code)).toEqual(["1.600519"]);
    expect(searchSymbols("腾讯").map((s) => s.code)).toContain("116.00700");
    expect(searchSymbols("apple").map((s) => s.code)).toContain("105.AAPL");
  });

  it("keeps a free-text code for the data source to resolve", () => {
    expect(searchSymbols("999999")[0].code).toBe("999999");
  });

  it("shows short codes and names in the active language", () => {
    rememberSymbols([{ code: "105.AAPL", display: "AAPL", zh: "苹果", en: "Apple", category: "us" }]);
    expect(displayCode("105.AAPL")).toBe("AAPL");
    expect(symbolName("105.AAPL", "zh")).toBe("苹果");
    expect(symbolName("105.AAPL", "en")).toBe("Apple");
  });
});

describe("workbench drawing label localisation", () => {
  it("leaves library defaults untouched in English", () => {
    expect(makeLabelFormatter("en")).toBeUndefined();
  });

  it("translates fixed pattern captions and stats in Chinese", () => {
    const fmt = makeLabelFormatter("zh")!;
    const caption = (text: string) => ({ id: "caption", text, kind: "head-and-shoulders", drawingId: "d1" }) as DrawingLabel;
    expect(fmt(caption("Left Shoulder"))).toBe("左肩");
    expect(fmt(caption("Head"))).toBe("头部");
    expect(fmt(caption("Right Shoulder"))).toBe("右肩");
    expect(fmt(caption("SUCCESS"))).toBe("成功");
    const bars = { id: "bars-range", text: "12 bars", bars: 12, kind: "trendline", drawingId: "d1" } as DrawingLabel;
    expect(fmt(bars)).toBe("12 根K线");
    const span = { id: "time-span", text: "1d 2h", seconds: 93600, kind: "trendline", drawingId: "d1" } as DrawingLabel;
    expect(fmt(span)).toBe("1天 2小时");
    const row = { id: "stats-row", text: "12 bars, 30 px", row: 0, parts: [], kind: "trendline", drawingId: "d1" } as DrawingLabel;
    expect(fmt(row)).toContain("根K线");
  });
});
