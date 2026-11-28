import type { CandlestickData, IChartApi, ISeriesApi, Time } from "lightweight-charts";
import type { Candle } from "./data";

export type Gap = {
  start: Time;
  end: Time;
  top: number;
  bottom: number;
  direction: "up" | "down";
};

/** Find the most recent `count` visible price gaps between adjacent candles. */
export function findGaps(data: Candle[], count: number): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 1; i < data.length; i++) {
    const prev = data[i - 1] as CandlestickData<Time>;
    const curr = data[i] as CandlestickData<Time>;
    if (curr.low > prev.high) {
      gaps.push({ start: prev.time, end: curr.time, top: curr.low, bottom: prev.high, direction: "up" });
    } else if (curr.high < prev.low) {
      gaps.push({ start: prev.time, end: curr.time, top: prev.low, bottom: curr.high, direction: "down" });
    }
  }
  return gaps.slice(-Math.max(1, count));
}

/** SVG overlay that follows chart pan/zoom and the inverted price scale. */
export class GapOverlay {
  private data: Candle[] = [];
  private count = 3;
  private visible = true;
  private readonly observer: () => void;

  constructor(
    private readonly layer: HTMLElement,
    private readonly chart: IChartApi,
    private readonly series: ISeriesApi<"Candlestick">,
  ) {
    this.observer = () => this.draw();
    chart.timeScale().subscribeVisibleLogicalRangeChange(this.observer);
    chart.subscribeCrosshairMove(this.observer);
    new ResizeObserver(() => this.draw()).observe(layer);
  }

  update(data: Candle[], count: number, visible: boolean): void {
    this.data = data;
    this.count = count;
    this.visible = visible;
    this.draw();
    // The chart may finish its first layout a frame later; redraw once more
    // so every visible gap gets coordinates.
    setTimeout(() => this.draw(), 150);
  }

  private draw(): void {
    if (!this.visible || !this.data.length) {
      this.layer.innerHTML = "";
      return;
    }
    const width = this.layer.clientWidth;
    const height = this.layer.clientHeight;
    if (!width || !height) return;
    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    ];
    // Scan enough recent gaps, then keep the latest ones that are actually
    // visible at the current zoom. Tiny sub-pixel gaps are skipped.
    const candidates = findGaps(this.data, Math.max(20, this.count * 20));
    let drawn = 0;
    for (let i = candidates.length - 1; i >= 0 && drawn < this.count; i--) {
      const gap = candidates[i];
      const x1 = this.chart.timeScale().timeToCoordinate(gap.start);
      const x2 = this.chart.timeScale().timeToCoordinate(gap.end);
      const y1 = this.series.priceToCoordinate(gap.top);
      const y2 = this.series.priceToCoordinate(gap.bottom);
      if (x1 == null || x2 == null || y1 == null || y2 == null) continue;
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const top = Math.min(y1, y2);
      const bottom = Math.max(y1, y2);
      if (right - left < 4 || bottom - top < 1) continue;
      const color = gap.direction === "up" ? "#f23645" : "#089981";
      parts.push(`<rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" fill="${color}" fill-opacity="0.08" stroke="${color}" stroke-width="1" stroke-dasharray="4 3" />`);
      parts.push(`<text x="${left + 3}" y="${Math.max(11, top - 4)}" fill="${color}" font-size="10">缺口 GAP</text>`);
      drawn++;
    }
    parts.push("</svg>");
    this.layer.innerHTML = parts.join("");
  }

  destroy(): void {
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.observer);
    this.chart.unsubscribeCrosshairMove(this.observer);
  }
}
