import { describe, expect, it } from "vitest";
import { computeSupportResistance, pivotBasis } from "../demo/support-resistance";
import { placementText } from "../demo/i18n";
import type { Candle } from "../demo/data";

const candle = (high: number, low: number, close: number, index = 0): Candle => ({
  time: index as Candle["time"], open: close, high, low, close,
});

/** `bars` copies of one H/L/C shape, so the window size is what changes. */
const repeat = (count: number, high: number, low: number, close: number, offset = 0): Candle[] =>
  Array.from({ length: count }, (_, i) => candle(high, low, close, offset + i));

describe("pivot window", () => {
  it("reads 20 bars, not just the last one", () => {
    // A 380-point month followed by one quiet 24-point session. Using the last
    // bar alone put R1/P/S1 inside 24 points and the lines overlapped.
    const bars = [...repeat(19, 3839, 3455, 3664), candle(3673.76, 3649.47, 3664.02, 19)];
    const basis = pivotBasis(bars)!;
    expect(basis.bars).toBe(20);
    expect(basis.high).toBe(3839);
    expect(basis.low).toBe(3455);

    const [r1, p, s1] = computeSupportResistance(bars, 1, "zh").map((l) => l.price);
    expect(r1 - p).toBeGreaterThan(100);
    expect(p - s1).toBeGreaterThan(100);
  });

  it("widens to 120 bars when the recent ones are too quiet", () => {
    // Only the oldest 60 of the last 120 bars have a usable range.
    const bars = [...repeat(60, 100, 95, 100), ...repeat(60, 100.1, 99.9, 100, 60)];
    const basis = pivotBasis(bars)!;
    expect(basis.high).toBeCloseTo(100.1, 6);
    expect(basis.low).toBe(95);
    // 20 and 60 bars both fall short of 0.4% of 100, so the window grows.
    expect(basis.bars).toBe(120);
  });

  it("stops at the whole series when there is not enough history", () => {
    const basis = pivotBasis(repeat(5, 110, 90, 100))!;
    expect(basis.bars).toBe(5);
    expect(basis.high).toBe(110);
  });

  it("returns nothing for an empty series", () => {
    expect(pivotBasis([])).toBeNull();
    expect(computeSupportResistance([], 1, "zh")).toEqual([]);
  });
});

describe("pivot support / resistance", () => {
  it("stacks R3 > R2 > R1 > pivot > S1 > S2 > S3", () => {
    const levels = computeSupportResistance([candle(110, 90, 105), candle(112, 96, 104, 1)], 3, "zh");
    const prices = levels.map((l) => l.price);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    expect(levels.filter((l) => l.kind === "pivot")).toHaveLength(1);
    expect(levels.filter((l) => l.kind === "resistance")).toHaveLength(3);
    expect(levels.filter((l) => l.kind === "support")).toHaveLength(3);
    // R1 = 2P - low, P = (H+L+C)/3 over the window (H = 112, L = 90, C = 104).
    const p = (112 + 90 + 104) / 3;
    expect(levels.find((l) => l.kind === "resistance" && l.n === 1)!.price).toBeCloseTo(2 * p - 90, 6);
    expect(levels.find((l) => l.kind === "pivot")!.price).toBeCloseTo(p, 6);
  });

  it("keeps only the requested number of levels per side", () => {
    const levels = computeSupportResistance([candle(110, 90, 100), candle(112, 96, 104, 1)], 1, "zh");
    expect(levels.map((l) => l.n)).toEqual([1, 0, 1]);
  });

  it("collapses a dead-flat window onto the pivot", () => {
    const levels = computeSupportResistance(repeat(30, 100, 100, 100), 3, "zh");
    expect(levels).toHaveLength(1);
    expect(levels[0].kind).toBe("pivot");
  });

  it("labels the pivot in the UI language", () => {
    const zh = computeSupportResistance([candle(110, 90, 100), candle(112, 96, 104, 1)], 1, "zh");
    const en = computeSupportResistance([candle(110, 90, 100), candle(112, 96, 104, 1)], 1, "en");
    expect(zh.find((l) => l.kind === "pivot")!.label).toBe("轴心点");
    expect(en.find((l) => l.kind === "pivot")!.label).toBe("Pivot");
    // Chinese uses ordinals, the way the pocket terminal writes them.
    expect(zh.find((l) => l.kind === "resistance" && l.n === 1)!.label).toBe("第一压力");
    expect(zh.find((l) => l.kind === "support" && l.n === 1)!.label).toBe("第一支撑");
    const enAll = computeSupportResistance([candle(110, 90, 100), candle(112, 96, 104, 1)], 3, "en");
    expect(enAll.find((l) => l.kind === "resistance" && l.n === 2)!.label).toBe("Resistance R2");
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
