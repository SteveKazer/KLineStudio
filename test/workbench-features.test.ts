/**
 * Workbench data features: real volumes from East Money, gap detection, the
 * indicator legend values and the light grey gap boxes.
 */
import { describe, expect, it, vi } from "vitest";
import type { IChartApi, ISeriesApi, SeriesType, Time } from "lightweight-charts";
import type { Candle } from "../demo/data";
import { groupCandles, parseKlines } from "../demo/eastmoney";
import { findGaps } from "../demo/gaps";
import { IndicatorLayer, defaultIndicators } from "../demo/indicators";
import { formatValue, formatVolume } from "../demo/legend";

const bar = (time: number, o: number, h: number, l: number, c: number, volume?: number): Candle => ({
  time: time as Time, open: o, high: h, low: l, close: c, volume,
});

describe("East Money volume", () => {
  it("keeps f56 as the bar volume", () => {
    const rows = parseKlines(["2026-11-27,10,12,13,9,634626966,1000,1.2"]);
    expect(rows[0].volume).toBe(634626966);
  });

  it("sums the volume of merged bars", () => {
    const rows = [
      { time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 },
      { time: 2, open: 1.5, high: 3, low: 1, close: 2, volume: 250 },
    ];
    expect(groupCandles(rows, 2, false)[0].volume).toBe(350);
  });
});

describe("gap detection", () => {
  it("finds an unfilled gap up and gap down between adjacent bars", () => {
    const data = [
      bar(1, 10, 12, 9, 11),
      bar(2, 13, 15, 12.5, 14), // gap up 12 -> 12.5
      bar(3, 12.2, 12.4, 12.05, 12.3), // gap down 12.4 -> 12.5, stays above 12
    ];
    const gaps = findGaps(data, 2);
    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toMatchObject({ direction: "up", bottom: 12, top: 12.5 });
    expect(gaps[1]).toMatchObject({ direction: "down", top: 12.5, bottom: 12.4 });
  });

  it("drops a gap once a later bar trades back over the whole band", () => {
    const data = [
      bar(1, 10, 12, 9, 11),
      bar(2, 13, 15, 12.5, 14), // gap up 12 -> 12.5
      bar(3, 12.2, 12.6, 11.8, 12.0), // low 11.8 closes it
    ];
    expect(findGaps(data, 3)).toHaveLength(0);
  });

  it("keeps a gap that was only touched but not closed", () => {
    const data = [
      bar(1, 10, 12, 9, 11),
      bar(2, 13, 15, 12.5, 14), // gap up 12 -> 12.5
      bar(3, 12.6, 12.9, 12.3, 12.5), // dips into the band, stops above 12
    ];
    expect(findGaps(data, 3)).toHaveLength(1);
  });

  it("thins the band to what later bars have left of it", () => {
    const data = [
      bar(1, 10, 12, 9, 11),
      bar(2, 13, 15, 12.5, 14), // gap up 12 -> 12.5
      bar(3, 13.2, 14.6, 12.1, 14), // dips to 12.1: band is now 12 -> 12.1
    ];
    const gaps = findGaps(data, 2);
    expect(gaps).toHaveLength(1);
    // The original edges stay on the record for reference…
    expect(gaps[0]).toMatchObject({ top: 12.5, bottom: 12 });
    // …and both the drawn band and the printed range are the part still open.
    expect(gaps[0]).toMatchObject({ remainTop: 12.1, remainBottom: 12 });
  });

  it("shows a one-tick gap and drops it only when fully traded over", () => {
    const tick = [
      bar(1, 10.01, 10.02, 9.98, 10.01),
      bar(2, 10.05, 10.06, 10.03, 10.05), // gap up 10.02 -> 10.03 (0.01)
    ];
    const gaps = findGaps(tick, 3);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ remainTop: 10.03, remainBottom: 10.02 });
    // One tick lower and it is gone.
    const closed = [
      bar(1, 10.01, 10.02, 9.98, 10.01),
      bar(2, 10.05, 10.06, 10.03, 10.05),
      bar(3, 10.01, 10.04, 9.99, 10.01), // low 9.99 crosses the whole band
    ];
    expect(findGaps(closed, 3)).toHaveLength(0);
  });

  it("thins a gap down from its bottom edge", () => {
    const data = [
      bar(1, 14, 15, 13, 14),
      bar(2, 11.5, 12, 11, 11.5), // gap down 12 -> 13
      bar(3, 12.3, 12.9, 11.9, 12.5), // rallies to 12.9: band is now 12.9 -> 13
    ];
    const gaps = findGaps(data, 3);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ remainTop: 13, remainBottom: 12.9 });
  });

  it("returns only the requested number of most recent gaps", () => {
    const data = [
      bar(1, 10, 10, 10, 10),
      bar(2, 12, 12, 12, 12),
      bar(3, 14, 14, 14, 14),
      bar(4, 16, 16, 16, 16),
    ];
    expect(findGaps(data, 2)).toHaveLength(2);
  });
});

function fakeChart(): IChartApi {
  const series = () => ({
    setData: vi.fn(),
    applyOptions: vi.fn(),
  });
  // One pane exists (the candles); addPane/removePane mirror the real API so
  // the layer can give every oscillator its own pane.
  let paneCount = 1;
  const paneApi = (index: number) => ({
    paneIndex: () => index,
    setStretchFactor: vi.fn(),
    getHTMLElement: () => null,
  });
  return {
    addSeries: () => series(),
    removeSeries: vi.fn(),
    priceScale: () => ({ applyOptions: vi.fn() }),
    addPane: () => {
      paneCount += 1;
      return paneApi(paneCount - 1);
    },
    panes: () => Array.from({ length: paneCount }, (_, i) => paneApi(i)),
    removePane: () => {
      paneCount = Math.max(1, paneCount - 1);
    },
  } as unknown as IChartApi as IChartApi & { addSeries: () => ISeriesApi<SeriesType> };
}

describe("indicator legend values", () => {
  const candles = Array.from({ length: 40 }, (_, i) =>
    bar(1_700_000_000 + i * 60, 100 + i, 101 + i, 99 + i, 100.5 + i, 1000 + i * 10));

  it("reports MA, VOL and MACD with the crosshair bar's numbers", () => {
    const layer = new IndicatorLayer(fakeChart());
    layer.update(candles, defaultIndicators());
    const rows = layer.valuesAt(candles[candles.length - 1].time);
    const titles = rows.map((r) => r.title);
    expect(titles).toContain("MA");
    expect(titles).toContain("VOL");
    expect(titles.some((title) => title.startsWith("MACD"))).toBe(true);

    const vol = rows.find((r) => r.title === "VOL")!;
    expect(vol.items[0].value).toBe(1390);
    expect(vol.items[0].volume).toBe(true);

    const ma = rows.find((r) => r.title === "MA")!;
    expect(ma.items.map((i) => i.name)).toEqual(["MA5", "MA10", "MA20"]);
    // MA5 of a straight +1 close series is the middle close of the window.
    expect(ma.items[0].value).toBeCloseTo(137.5, 5);
  });

  it("uses the last bar when the pointer is off the data", () => {
    const layer = new IndicatorLayer(fakeChart());
    layer.update(candles, defaultIndicators());
    const rows = layer.valuesAt(undefined);
    expect(rows.find((r) => r.title === "VOL")!.items[0].value).toBe(1390);
  });

  it("stays empty when every indicator is off", () => {
    const layer = new IndicatorLayer(fakeChart());
    const config = defaultIndicators();
    config.ma.enabled = false;
    config.volume.enabled = false;
    config.macd.enabled = false;
    layer.update(candles, config);
    expect(layer.valuesAt(candles[0].time)).toEqual([]);
  });
});

describe("legend number formatting", () => {
  it("prints volumes with 亿 / 万 in Chinese and B / M / K in English", () => {
    expect(formatVolume(634626966, "zh")).toBe("6.35亿");
    expect(formatVolume(123456, "zh")).toBe("12.35万");
    expect(formatVolume(634626966, "en")).toBe("634.63M");
  });

  it("prints indicator values with two decimals", () => {
    expect(formatValue(12.345)).toBe("12.35");
    expect(formatValue(-3.1)).toBe("-3.10");
  });
});

describe("workspace reset", () => {
  it("drops every app key so the next load is a first run", async () => {
    const store = new Map<string, string>([
      ["lwcd.workspace", "{}"],
      ["lwcd.prefs", "{}"],
      ["lwcd.watchlist", "[]"],
      ["lwcd.lang", "en"],
      ["other.app", "keep"],
    ]);
    vi.stubGlobal("localStorage", {
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    const { clearLocalWorkspace } = await import("../demo/storage");
    clearLocalWorkspace();
    expect([...store.keys()]).toEqual(["other.app"]);
    vi.unstubAllGlobals();
  });
});
