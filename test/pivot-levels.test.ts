import { describe, expect, it } from "vitest";
import { computeSupportResistance } from "../demo/support-resistance";
import { placementText } from "../demo/i18n";
import type { Candle } from "../demo/data";

const candle = (high: number, low: number, close: number): Candle => ({
  time: 1 as Candle["time"], open: close, high, low, close,
});

describe("pivot support / resistance", () => {
  it("stacks R3 > R2 > R1 > pivot > S1 > S2 > S3", () => {
    const levels = computeSupportResistance([candle(110, 90, 105), candle(112, 96, 104)], 3, "zh");
    const prices = levels.map((l) => l.price);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    expect(levels.filter((l) => l.kind === "pivot")).toHaveLength(1);
    expect(levels.filter((l) => l.kind === "resistance")).toHaveLength(3);
    expect(levels.filter((l) => l.kind === "support")).toHaveLength(3);
    // R1 = 2P - low, P = (H+L+C)/3.
    const p = (112 + 96 + 104) / 3;
    expect(levels.find((l) => l.kind === "resistance" && l.n === 1)!.price).toBeCloseTo(2 * p - 96, 6);
    expect(levels.find((l) => l.kind === "pivot")!.price).toBeCloseTo(p, 6);
  });

  it("keeps only the requested number of levels per side", () => {
    const levels = computeSupportResistance([candle(110, 90, 100), candle(112, 96, 104)], 1, "zh");
    expect(levels.map((l) => l.n)).toEqual([1, 0, 1]);
  });

  it("collapses a dead-flat bar onto the pivot", () => {
    const levels = computeSupportResistance([candle(100, 100, 100), candle(100, 100, 100)], 3, "zh");
    expect(levels).toHaveLength(1);
    expect(levels[0].kind).toBe("pivot");
  });

  it("labels the pivot in the UI language", () => {
    const zh = computeSupportResistance([candle(110, 90, 100), candle(112, 96, 104)], 1, "zh");
    const en = computeSupportResistance([candle(110, 90, 100), candle(112, 96, 104)], 1, "en");
    expect(zh.find((l) => l.kind === "pivot")!.label).toBe("轴心点");
    expect(en.find((l) => l.kind === "pivot")!.label).toBe("Pivot");
    expect(zh.find((l) => l.kind === "resistance" && l.n === 1)!.label).toBe("压力 R1");
  });
});

describe("tool placement text", () => {
  it("translates the multi-click gesture instead of leaking English", () => {
    const placement = "clicks (min 2), double-click or click the last point to finish";
    expect(placementText("zh", placement)).toBe("多次点击（至少 2 次），双击或点击最后一点结束");
    expect(placementText("zh", "press, drag, release")).toBe("按住拖动后松开");
    expect(placementText("zh", "2 clicks + text")).toBe("2 次点击并输入文字");
    expect(placementText("zh", "3 clicks")).toBe("3 次点击");
    expect(placementText("zh", "1 click")).toBe("1 次点击");
  });
});
