import { describe, expect, it } from "vitest";
import {
  clusterLevels, computeSupportResistance, findSwings, floorPivots, pivotBasis, swingLookback,
  CLUSTER_TOL_RATIO, SWING_LOOKBACK, SWING_WING,
} from "../demo/support-resistance";
import { placementText } from "../demo/i18n";
import type { Candle } from "../demo/data";

const candle = (high: number, low: number, close: number, index = 0): Candle => ({
  time: index as Candle["time"], open: close, high, low, close,
});

/** `bars` copies of one H/L/C shape. */
const repeat = (count: number, high: number, low: number, close: number, offset = 0): Candle[] =>
  Array.from({ length: count }, (_, i) => candle(high, low, close, offset + i));

/** A clean wave: one peak at index 5, one trough at index 12. */
const waveMids = [100, 102, 104, 106, 108, 110, 108, 106, 104, 102, 100, 98, 96, 98, 100, 102];
const wave = waveMids.map((mid, i) => candle(mid + 1, mid - 1, mid, i));

describe("swing points", () => {
  it("uses three bars on each side by default", () => {
    expect(SWING_WING).toBe(3);
    expect(SWING_LOOKBACK).toBe(50);
    expect(CLUSTER_TOL_RATIO).toBeCloseTo(0.006, 9);
  });

  it("finds the peak and the trough of a wave", () => {
    const { highs, lows } = findSwings(wave);
    expect(highs).toEqual([{ index: 5, price: 111 }]);
    expect(lows).toEqual([{ index: 12, price: 95 }]);
  });

  it("scales the window to the period", () => {
    // 50 bars is two months on a daily chart but two days on 15m, where one
    // rally fills the whole window and the level lands on the price.
    expect(swingLookback({ unit: "m" })).toBe(25);
    expect(swingLookback({ unit: "h" })).toBe(35);
    expect(swingLookback({ unit: "d" })).toBe(SWING_LOOKBACK);
    expect(swingLookback({ unit: "w" })).toBe(SWING_LOOKBACK);
    expect(swingLookback()).toBe(SWING_LOOKBACK);
  });

  it("cannot confirm a turn inside the newest `wing` bars", () => {
    // The last bar drops to 80 but has no bars to its right yet.
    const bars = [...wave, candle(81, 79, 80, 16)];
    const { lows } = findSwings(bars);
    expect(lows.every((p) => p.index <= bars.length - 1 - SWING_WING)).toBe(true);
    expect(lows.map((p) => p.price)).not.toContain(79);
  });

  it("returns nothing when the series is too short to confirm a turn", () => {
    const { highs, lows } = findSwings(repeat(6, 110, 90, 100));
    expect(highs).toEqual([]);
    expect(lows).toEqual([]);
  });

  it("keeps one pivot per flat top instead of a run of duplicates", () => {
    // Three equal highs in a row: the first of the run is the pivot, the two
    // after it are not reported as separate peaks.
    const bars = [96, 98, 100, 102, 104, 104, 104, 102, 100, 98, 96, 98, 100]
      .map((mid, i) => candle(mid + 1, mid - 1, mid, i));
    const { highs } = findSwings(bars, 2);
    expect(highs).toHaveLength(1);
    expect(highs[0].index).toBe(4);
  });
});

describe("level clustering", () => {
  it("merges turns that are within the tolerance", () => {
    const clusters = clusterLevels(
      [{ index: 1, price: 100 }, { index: 4, price: 100.5 }, { index: 9, price: 101 },
        { index: 12, price: 110 }, { index: 15, price: 110.4 }],
      2,
    );
    expect(clusters).toHaveLength(2);
    expect(clusters[0].touches).toBe(3);
    expect(clusters[0].price).toBeCloseTo(100.5, 6);
    expect(clusters[0].last).toBe(9);
    expect(clusters[1].touches).toBe(2);
    expect(clusters[1].price).toBeCloseTo(110.2, 6);
  });

  it("does not chain unrelated prices together", () => {
    // 100 / 108 / 116 with a tolerance of 10: comparing each point to the last
    // member would chain all three into one level; anchoring on the first
    // member keeps the second cluster separate.
    const clusters = clusterLevels(
      [{ index: 0, price: 100 }, { index: 1, price: 108 }, { index: 2, price: 116 }],
      10,
    );
    expect(clusters).toHaveLength(2);
    expect(clusters[0].price).toBeCloseTo(104, 6);
    expect(clusters[1].price).toBeCloseTo(116, 6);
  });

  it("returns nothing for no points", () => {
    expect(clusterLevels([], 10)).toEqual([]);
  });
});

describe("pivot basis", () => {
  it("uses the previous completed bar, not a 20-bar range", () => {
    // The regression behind 轴心点 3606 vs the terminal's 3557: a wide month
    // followed by two normal sessions. The old 20-bar window averaged the
    // whole month; the pivot definition only looks at yesterday.
    const bars = [
      ...repeat(19, 3839, 3455, 3664),
      candle(3673.76, 3649.47, 3664.02, 19),
      candle(3666.0, 3650.0, 3660.0, 20),
    ];
    const basis = pivotBasis(bars)!;
    expect(basis.high).toBe(3673.76);
    expect(basis.low).toBe(3649.47);
    expect(basis.close).toBe(3664.02);
    // (H + L + C) / 3 of that bar — the pocket-terminal number.
    expect(floorPivots(basis).pivot).toBeCloseTo((3673.76 + 3649.47 + 3664.02) / 3, 6);
  });

  it("falls back to the only bar when there is no previous one", () => {
    const basis = pivotBasis([candle(110, 90, 100)])!;
    expect(basis.high).toBe(110);
    expect(basis.low).toBe(90);
  });

  it("returns nothing for an empty series", () => {
    expect(pivotBasis([])).toBeNull();
    expect(computeSupportResistance([], 1, "zh")).toEqual([]);
  });
});

describe("support / resistance levels", () => {
  it("puts R1 above the price, S1 below it, and the pivot in between", () => {
    const levels = computeSupportResistance(wave, 1, "zh");
    expect(levels.map((l) => l.kind)).toEqual(["resistance", "pivot", "support"]);
    const [res, pivot, sup] = levels.map((l) => l.price);
    expect(res).toBe(111);
    expect(sup).toBe(95);
    expect(pivot).toBeCloseTo(100, 6); // previous bar 100/98 ... (101+99+100)/3
    expect(res).toBeGreaterThan(pivot);
    expect(pivot).toBeGreaterThan(sup);
  });

  it("keeps the levels far enough apart to be read separately", () => {
    const levels = computeSupportResistance(wave, 1, "zh").map((l) => l.price);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i - 1] - levels[i]).toBeGreaterThan(1);
    }
  });

  it("picks the nearest swing on each side of the last close", () => {
    // Two confirmed supports at 95 and 87, then a close back at 100: the level
    // just under the price (95) is the one to draw, not the older 87.
    const mids = [100, 102, 104, 106, 108, 110, 108, 106, 104, 102, 100, 98, 96,
      98, 100, 102, 98, 96, 94, 92, 90, 88, 90, 92, 94, 96, 98, 100];
    const bars = mids.map((mid, i) => candle(mid + 1, mid - 1, mid, i));
    const supports = computeSupportResistance(bars, 1, "zh").filter((l) => l.kind === "support");
    expect(supports).toHaveLength(1);
    expect(supports[0].price).toBeCloseTo(95, 6);
  });

  it("falls back to floor pivots when no swing is confirmed", () => {
    // Two bars only: nothing can be confirmed with three on each side.
    const bars = [candle(110, 90, 105), candle(112, 96, 104, 1)];
    const levels = computeSupportResistance(bars, 1, "zh");
    // The basis is the previous completed bar, i.e. the first one.
    const p = (110 + 90 + 105) / 3;
    expect(levels.find((l) => l.kind === "pivot")!.price).toBeCloseTo(p, 6);
    expect(levels.find((l) => l.kind === "resistance" && l.n === 1)!.price).toBeCloseTo(2 * p - 90, 6);
    expect(levels.find((l) => l.kind === "support" && l.n === 1)!.price).toBeCloseTo(2 * p - 110, 6);
  });

  it("draws one line when the pivot and a level share a price", () => {
    // A flat series puts every fallback level and the pivot on the same price.
    const levels = computeSupportResistance(repeat(30, 100, 100, 100), 3, "zh");
    expect(levels).toHaveLength(1);
    expect(levels[0].price).toBeCloseTo(100, 6);
  });

  it("stacks more levels when asked for two per side", () => {
    const levels = computeSupportResistance(wave, 2, "zh");
    const prices = levels.map((l) => l.price);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    expect(levels.filter((l) => l.kind === "resistance").length).toBeGreaterThanOrEqual(1);
    expect(levels.filter((l) => l.kind === "support").length).toBeGreaterThanOrEqual(1);
  });

  it("labels the levels in the UI language", () => {
    const zh = computeSupportResistance(wave, 1, "zh");
    const en = computeSupportResistance(wave, 1, "en");
    expect(zh.find((l) => l.kind === "pivot")!.label).toBe("轴心点");
    expect(en.find((l) => l.kind === "pivot")!.label).toBe("Pivot");
    expect(zh.find((l) => l.kind === "resistance")!.label).toBe("第一压力");
    expect(zh.find((l) => l.kind === "support")!.label).toBe("第一支撑");
    expect(en.find((l) => l.kind === "resistance")!.label).toBe("Resistance R1");
  });

  it("numbers three levels per side", () => {
    // Two bars: every level comes from the pivot ladder, which is the only
    // way to get a full set of three on both sides without inventing swings.
    const bars = [candle(110, 90, 105), candle(112, 96, 104, 1)];
    const levels = computeSupportResistance(bars, 3, "zh");
    const labels = (kind: "resistance" | "support") =>
      levels.filter((l) => l.kind === kind).sort((a, b) => a.n - b.n).map((l) => l.label);
    expect(labels("resistance")).toEqual(["第一压力", "第二压力", "第三压力"]);
    expect(labels("support")).toEqual(["第一支撑", "第二支撑", "第三支撑"]);
  });

  it("numbers levels by distance, not by where they came from", () => {
    // A swing level and the pivot ladder merge into one list before
    // numbering, so 第二压力 is always closer to the price than 第三压力.
    const levels = computeSupportResistance(wave, 3, "zh");
    for (const kind of ["resistance", "support"] as const) {
      const side = levels.filter((l) => l.kind === kind).sort((a, b) => a.n - b.n);
      for (let i = 1; i < side.length; i++) {
        const closer = Math.abs(side[i - 1].price - 102);
        const farther = Math.abs(side[i].price - 102);
        expect(farther).toBeGreaterThanOrEqual(closer);
      }
    }
  });

  it("tops up missing levels from the pivot ladder", () => {
    // Two bars: no swing can be confirmed, so R2 / R3 and S2 / S3 must come
    // from the classic floor-pivot formula instead of leaving gaps.
    const bars = [candle(110, 90, 105), candle(112, 96, 104, 1)];
    const p = (110 + 90 + 105) / 3;
    const range = 110 - 90;
    const levels = computeSupportResistance(bars, 3, "zh");
    const byN = (kind: "resistance" | "support", n: number) =>
      levels.find((l) => l.kind === kind && l.n === n)!.price;
    expect(byN("resistance", 2)).toBeCloseTo(p + range, 6);
    expect(byN("resistance", 3)).toBeCloseTo(110 + 2 * (p - 90), 6);
    expect(byN("support", 2)).toBeCloseTo(p - range, 6);
    expect(byN("support", 3)).toBeCloseTo(90 - 2 * (110 - p), 6);
  });

  it("keeps three-per-side output ordered and separated", () => {
    const bars = [candle(110, 90, 105), candle(112, 96, 104, 1)];
    const levels = computeSupportResistance(bars, 3, "zh");
    const prices = levels.map((l) => l.price);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    for (let i = 1; i < prices.length; i++) {
      expect(prices[i - 1] - prices[i]).toBeGreaterThan(1);
    }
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
