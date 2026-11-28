import { describe, expect, it } from "vitest";
import { makeLabelFormatter } from "../demo/labels";
import { searchSymbols, symbolName } from "../demo/symbols";
import type { DrawingLabel } from "../src";

describe("workbench symbol search", () => {
  it("searches stocks, futures and spot by code or name", () => {
    expect(searchSymbols("600519").map((s) => s.code)).toEqual(["600519"]);
    expect(searchSymbols("黄金").map((s) => s.code)).toContain("XAUUSD");
    expect(searchSymbols("gold").map((s) => s.code)).toContain("GC");
  });

  it("keeps an arbitrary vendor code as a free-text result", () => {
    expect(searchSymbols("999999")[0].code).toBe("999999");
  });

  it("shows names in the active language", () => {
    expect(symbolName("XAUUSD", "zh")).toBe("现货黄金");
    expect(symbolName("XAUUSD", "en")).toBe("Spot Gold");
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
