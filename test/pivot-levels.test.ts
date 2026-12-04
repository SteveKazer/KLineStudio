import { describe, expect, it } from "vitest";
import {
  barClosed, computeSupportResistance, coversGrain, floorPivots, grainCandles, pivotBasis, resolvePivotGrain,
  type PivotBasis,
} from "../demo/support-resistance";
import { customPeriod, periodFromId, type Candle } from "../demo/data";

/** Midnight UTC of an ISO date — how East Money stamps its bars. */
const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000;

/** A Beijing wall-clock time on an ISO date, as a Unix timestamp. */
const beijing = (iso: string, hour: number, minute = 0) => at(iso) + (hour - 8) * 3600 + minute * 60;

const bar = (time: number, high: number, low: number, close: number, open = close): Candle => ({
  time: time as Candle["time"], open, high, low, close,
});

/** The screenshot moment: 2026-12-04 09:49 Beijing, before the open. */
const MORNING = beijing("2026-12-04", 9, 49);

/**
 * The weekly bars behind the pocket chart in the screenshot. The week of
 * 11-23 ran H 3610.72 (Fri) / L 3455.04 (Thu) / C 3606.49 (Fri); the week of
 * 11-30 is still forming, so it must not be used.
 */
const weekly = [
  bar(at("2026-11-16"), 3540.00, 3461.20, 3527.30),
  bar(at("2026-11-23"), 3610.72, 3455.04, 3606.49),
  bar(at("2026-11-30"), 3682.58, 3592.51, 3664.02),
];

/** Real daily bars for the same days, plus the unfinished 12-04 bar. */
const daily = [
  bar(at("2026-11-26"), 3497.81, 3455.04, 3476.88),
  bar(at("2026-11-27"), 3610.72, 3467.41, 3606.49),
  bar(at("2026-11-30"), 3674.49, 3592.51, 3674.49),
  bar(at("2026-12-01"), 3667.18, 3640.41, 3653.22),
  bar(at("2026-12-02"), 3682.58, 3649.23, 3667.76),
  bar(at("2026-12-03"), 3673.76, 3649.47, 3664.02),
  bar(at("2026-12-04"), 3685.62, 3665.73, 3676.01),
];

describe("which bar the pivots come from", () => {
  it("never uses the bar that is still forming", () => {
    expect(barClosed(at("2026-12-04"), "day", beijing("2026-12-04", 14, 59))).toBe(false);
    expect(barClosed(at("2026-12-04"), "day", beijing("2026-12-04", 15, 0))).toBe(true);
  });

  it("closes a weekly bar on Friday afternoon and a monthly one on the last day", () => {
    expect(barClosed(at("2026-11-23"), "week", beijing("2026-11-27", 14, 0))).toBe(false);
    expect(barClosed(at("2026-11-23"), "week", beijing("2026-11-27", 16, 0))).toBe(true);
    expect(barClosed(at("2026-11-01"), "month", beijing("2026-11-30", 14, 0))).toBe(false);
    expect(barClosed(at("2026-11-01"), "month", beijing("2026-11-30", 16, 0))).toBe(true);
  });

  it("takes the previous daily bar during the session", () => {
    const basis = pivotBasis(daily, "day", MORNING)!;
    expect(basis.time).toBe(at("2026-12-03"));
    expect(basis).toMatchObject({ high: 3673.76, low: 3649.47, close: 3664.02, grain: "day" });
  });

  it("takes today's bar once it is closed", () => {
    const basis = pivotBasis(daily, "day", beijing("2026-12-04", 15, 30))!;
    expect(basis.time).toBe(at("2026-12-04"));
  });

  it("takes the last bar when every bar is history", () => {
    // A month-old series has no forming bar at all.
    const old = daily.slice(0, -1);
    expect(pivotBasis(old, "day", MORNING)!.time).toBe(at("2026-12-03"));
  });

  it("takes last week's bar, not the week in progress", () => {
    const basis = pivotBasis(weekly, "week", MORNING)!;
    expect(basis.time).toBe(at("2026-11-23"));
  });

  it("returns nothing rather than guessing", () => {
    expect(pivotBasis([])).toBeNull();
    expect(pivotBasis([bar(at("2026-12-04"), 3685, 3665, 3676)], "day", MORNING)).toBeNull();
    expect(pivotBasis([bar(0, 90, 100, 95)], "day", MORNING)).toBeNull();
  });

  it("always measures one grain coarser than the chart", () => {
    expect(resolvePivotGrain(periodFromId("1m"))).toBe("day");
    expect(resolvePivotGrain(periodFromId("5m"))).toBe("day");
    expect(resolvePivotGrain(periodFromId("30m"))).toBe("day");
    expect(resolvePivotGrain(customPeriod(60, "m"))).toBe("day");
    expect(resolvePivotGrain(periodFromId("1h"))).toBe("day");
    expect(resolvePivotGrain(periodFromId("4h"))).toBe("day");
    expect(resolvePivotGrain(periodFromId("1d"))).toBe("week");
    expect(resolvePivotGrain(periodFromId("5d"))).toBe("month");
    expect(resolvePivotGrain(periodFromId("1w"))).toBe("month");
    expect(resolvePivotGrain(periodFromId("3w"))).toBe("quarter");
    expect(resolvePivotGrain(periodFromId("1mo"))).toBe("quarter");
    expect(resolvePivotGrain(periodFromId("quarter"))).toBe("year");
    expect(resolvePivotGrain(periodFromId("half"))).toBe("year");
    expect(resolvePivotGrain(periodFromId("year"))).toBe("year");
  });
});

describe("grouping daily bars into coarser ones", () => {
  /** Two weeks and a bit of real bars, including a month boundary. */
  const bars: Candle[] = [
    bar(at("2026-11-26"), 3497.81, 3455.04, 3476.88, 3470.00),
    bar(at("2026-11-27"), 3610.72, 3467.41, 3606.49, 3475.00),
    bar(at("2026-11-30"), 3674.49, 3592.51, 3674.49, 3610.00),
    bar(at("2026-12-01"), 3667.18, 3640.41, 3653.22, 3660.00),
    bar(at("2026-12-02"), 3682.58, 3649.23, 3667.76, 3655.00),
  ];

  it("builds one weekly bar per Monday-starting week", () => {
    const weeks = grainCandles(bars, "week");
    expect(weeks.map((c) => c.time)).toEqual([at("2026-11-23"), at("2026-11-30")]);
    expect(weeks[0]).toMatchObject({ open: 3470, high: 3610.72, low: 3455.04, close: 3606.49 });
    expect(weeks[1]).toMatchObject({ open: 3610, high: 3682.58, low: 3592.51, close: 3667.76 });
  });

  it("builds a monthly, a quarterly and a yearly bar", () => {
    expect(grainCandles(bars, "month").map((c) => c.time)).toEqual([at("2026-11-01"), at("2026-12-01")]);
    const quarters = grainCandles(bars, "quarter");
    expect(quarters).toHaveLength(1);
    expect(quarters[0]).toMatchObject({ time: at("2026-10-01"), high: 3682.58, low: 3455.04, close: 3667.76 });
    expect(grainCandles(bars, "year").map((c) => c.time)).toEqual([at("2026-01-01")]);
  });

  it("reads the last completed coarse bar, not the one being formed", () => {
    // 2026-12-04 sits inside the week of 11-30, which is still moving.
    expect(pivotBasis(grainCandles(bars, "week"), "week", MORNING)!.time).toBe(at("2026-11-23"));
    // The monthly bar of December is moving too, so November's is the basis.
    expect(pivotBasis(grainCandles(bars, "month"), "month", MORNING)!.time).toBe(at("2026-11-01"));
  });

  it("knows when a series is too short for the grain", () => {
    // These bars start on 11-26: the previous week, month, quarter and year
    // all begin earlier, so none of their ranges is complete.
    expect(coversGrain(bars, "week", MORNING)).toBe(false);
    expect(coversGrain(bars, "year", MORNING)).toBe(false);
    const long = [bar(at("2024-06-03"), 3000, 2900, 2950), ...bars];
    expect(coversGrain(long, "week", MORNING)).toBe(true);
    expect(coversGrain(long, "quarter", MORNING)).toBe(true);
    expect(coversGrain(long, "year", MORNING)).toBe(true);
    expect(coversGrain([], "day", MORNING)).toBe(false);
  });
});

describe("classic floor pivots", () => {
  it("reproduces the pocket terminal's seven numbers exactly", () => {
    // H 3610.72 / L 3455.04 / C 3606.49 -> the values printed on the app.
    const p = floorPivots(pivotBasis(weekly, "week", MORNING)!);
    expect(p.pivot).toBeCloseTo(3557.42, 2);
    expect(p.r1).toBeCloseTo(3659.79, 2);
    expect(p.r2).toBeCloseTo(3713.10, 2);
    expect(p.r3).toBeCloseTo(3815.47, 2);
    expect(p.s1).toBeCloseTo(3504.11, 2);
    expect(p.s2).toBeCloseTo(3401.74, 2);
    expect(p.s3).toBeCloseTo(3348.43, 2);
  });

  it("follows the formulas, not the bar count", () => {
    const p = floorPivots({ high: 110, low: 90, close: 100, time: 0, grain: "day" });
    expect(p.pivot).toBe(100);
    expect(p.r1).toBe(2 * 100 - 90);
    expect(p.r2).toBe(100 + 20);
    expect(p.r3).toBe(110 + 2 * (100 - 90));
    expect(p.s1).toBe(2 * 100 - 110);
    expect(p.s2).toBe(100 - 20);
    expect(p.s3).toBe(90 - 2 * (110 - 100));
  });

  it("draws seven lines, highest first, with the pivot in the middle", () => {
    const levels = computeSupportResistance(pivotBasis(daily, "day", MORNING)!, "zh");
    expect(levels).toHaveLength(7);
    expect(levels.map((l) => l.kind)).toEqual([
      "resistance", "resistance", "resistance", "pivot", "support", "support", "support",
    ]);
    expect(levels.map((l) => l.n)).toEqual([3, 2, 1, 0, 1, 2, 3]);
    const prices = levels.map((l) => l.price);
    expect([...prices].sort((a, b) => b - a)).toEqual(prices);
    expect(levels.map((l) => l.label)).toEqual([
      "第三压力", "第二压力", "第一压力", "轴心点", "第一支撑", "第二支撑", "第三支撑",
    ]);
  });

  it("names the levels in English too", () => {
    const levels = computeSupportResistance(pivotBasis(daily, "day", MORNING)!, "en");
    expect(levels.map((l) => l.label)).toEqual([
      "Resistance R3", "Resistance R2", "Resistance R1", "Pivot",
      "Support S1", "Support S2", "Support S3",
    ]);
  });

  it("collapses a one-price bar to one line", () => {
    // Limit up / limit down: H = L = C makes all seven values identical.
    const flat: PivotBasis = { high: 100, low: 100, close: 100, time: 0, grain: "day" };
    const levels = computeSupportResistance(flat, "zh");
    expect(levels).toHaveLength(1);
    expect(levels[0]).toMatchObject({ price: 100, kind: "resistance" });
  });
});
