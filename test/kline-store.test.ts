/**
 * K-line store: the full-history persistence that keeps a short source answer
 * (Tencent caps at 640 daily bars, East Money resets connections) from
 * shrinking the chart and orphaning drawings anchored to old times.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Candle } from "../demo/data";
import { customPeriod, periodFromId } from "../demo/data";
import { klineStoreKey, loadKline, mergeCandles, saveKline } from "../demo/kline-store";

const bar = (time: number, close = 10): Candle => ({ time: time as Candle["time"], open: close, high: close, low: close, close });

/** Ascending fake daily bars starting at 2000-01-01. */
const day = 86400;
const series = (from: number, count: number): Candle[] =>
  Array.from({ length: count }, (_, i) => bar((Date.UTC(2000, 0, 1) / 1000) + (from + i) * day, 10 + from + i));

describe("mergeCandles", () => {
  it("keeps local-only older bars (the head of the history)", () => {
    const local = series(0, 100);
    const fetched = series(50, 50); // short answer: the newest 50 bars only
    const merged = mergeCandles(local, fetched);
    expect(merged).toHaveLength(100);
    expect(Number(merged[0].time)).toBe(Number(local[0].time));
  });

  it("lets fetched bars win on overlap (corrections, dividends)", () => {
    const local = [bar(1000, 10), bar(2000, 20)];
    const fetched = [{ ...bar(2000, 99) }, bar(3000, 30)];
    const merged = mergeCandles(local, fetched);
    expect(merged.map((c) => c.close)).toEqual([10, 99, 30]);
  });

  it("returns the other side untouched when one list is empty", () => {
    const rows = series(0, 5);
    expect(mergeCandles([], rows)).toEqual(rows);
    expect(mergeCandles(rows, [])).toEqual(rows);
  });
});

describe("kline store persistence", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });

  it("round-trips bars through localStorage under its own key", () => {
    const rows = series(0, 10);
    saveKline("0.002129", periodFromId("1d"), "none", rows);
    expect(localStorage.getItem("lwcd.klines.v1")).toContain("0.002129|1d|none");
    expect(loadKline("0.002129", periodFromId("1d"), "none")).toEqual(rows);
  });

  it("re-saving a short table never shrinks the stored history", () => {
    const full = series(0, 100);
    saveKline("1.000001", periodFromId("1d"), "forward", full);
    saveKline("1.000001", periodFromId("1d"), "forward", series(90, 10));
    expect(loadKline("1.000001", periodFromId("1d"), "forward")).toHaveLength(100);
  });

  it("separates entries by period and adjust mode", () => {
    saveKline("1.000001", periodFromId("1d"), "none", series(0, 5));
    saveKline("1.000001", periodFromId("1d"), "forward", series(0, 6));
    expect(loadKline("1.000001", periodFromId("1d"), "none")).toHaveLength(5);
    expect(loadKline("1.000001", periodFromId("1d"), "forward")).toHaveLength(6);
    expect(klineStoreKey("1.000001", customPeriod(7, "d"), "none")).toBe("1.000001|custom:7d|none");
  });

  it("reads back empty when nothing was stored or the entry is corrupt", () => {
    expect(loadKline("1.000001", periodFromId("1d"), "none")).toEqual([]);
    localStorage.setItem("lwcd.klines.v1", "{not json");
    expect(loadKline("1.000001", periodFromId("1d"), "none")).toEqual([]);
  });
});
