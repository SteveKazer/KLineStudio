import type { CandlestickData, IChartApi, ISeriesApi, Time } from "lightweight-charts";
import type { Candle } from "./data";

export type Gap = {
  start: Time;
  end: Time;
  top: number;
  bottom: number;
  direction: "up" | "down";
};

/** Adjacent candles that do not overlap leave a price gap between them. */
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

const GAP_FILL = "rgba(222, 227, 234, 0.22)";
const GAP_STROKE = "rgba(226, 231, 238, 0.82)";
const GAP_TEXT = "#e4e8ee";

function price(value: number): string {
  return value >= 1000 ? value.toFixed(2) : value >= 10 ? value.toFixed(2) : value.toFixed(3);
}

/**
 * Light grey-white gap boxes over the candles, East Money style: one box per
 * gap between the two bars, with the price range printed next to it. The
 * overlay follows pan / zoom and the inverted price scale.
 */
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
    requestAnimationFrame(() => this.draw());
    window.setTimeout(() => this.draw(), 180);
  }

  private draw(): void {
    if (!this.visible || !this.data.length) {
      this.layer.replaceChildren();
      return;
    }
    const width = this.layer.clientWidth;
    const height = this.layer.clientHeight;
    if (!width || !height) return;

    // Gaps are only drawn for bars inside the window the user is looking at,
    // so panning back in time reveals the older ones.
    const range = this.chart.timeScale().getVisibleLogicalRange();
    const first = range ? Math.max(0, Math.floor(range.from) - 1) : 0;
    const last = range ? Math.min(this.data.length - 1, Math.ceil(range.to) + 1) : this.data.length - 1;
    const window = this.data.slice(first, last + 1);
    const candidates = findGaps(window, Math.max(this.count, 8));

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    let drawn = 0;
    // Labels are stacked so three nearby gaps never print on top of each other.
    const used: Array<[number, number]> = [];
    for (let i = candidates.length - 1; i >= 0 && drawn < this.count; i--) {
      const gap = candidates[i];
      const x1 = this.chart.timeScale().timeToCoordinate(gap.start);
      const x2 = this.chart.timeScale().timeToCoordinate(gap.end);
      const y1 = this.series.priceToCoordinate(gap.top);
      const y2 = this.series.priceToCoordinate(gap.bottom);
      if (x1 == null || x2 == null || y1 == null || y2 == null) continue;

      // A gap is drawn as a band that runs to the right until price comes back
      // into it (or to the newest bar): that is the zone the gap left open.
      const endIndex = this.fillIndex(gap, first);
      const xEnd = this.chart.timeScale().timeToCoordinate(this.data[endIndex].time) ?? width;
      const left = Math.min(x1, x2);
      const right = Math.min(width - 2, Math.max(x2 + 14, xEnd));
      // Thin gaps (a fraction of a point) stay readable: at least 5 px tall,
      // centred on the real range.
      const mid = (y1 + y2) / 2;
      const bandHeight = Math.max(5, Math.abs(y2 - y1));
      const bandTop = mid - bandHeight / 2;

      const box = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      box.setAttribute("x", String(left));
      box.setAttribute("y", String(bandTop));
      box.setAttribute("width", String(Math.max(8, right - left)));
      box.setAttribute("height", String(bandHeight));
      box.setAttribute("fill", GAP_FILL);
      box.setAttribute("stroke", GAP_STROKE);
      box.setAttribute("stroke-width", "1");
      box.setAttribute("stroke-dasharray", "3 2");
      svg.append(box);

      // A tag with the price range, kept clear of the support / resistance
      // labels that live on the right edge of the plot.
      const text = `缺口 ${price(gap.bottom)}–${price(gap.top)}`;
      const tagWidth = 10 + Array.from(text).reduce((w, ch) => w + (/[\u3000-\u9fff]/.test(ch) ? 10 : 5.6), 0);
      const tagMaxRight = Math.max(tagWidth + 4, width - 178);
      const tagX = Math.max(2, Math.min(tagMaxRight - tagWidth, Math.max(2, right + 4)));
      let tagY = Math.min(height - 14, Math.max(2, mid - 7));
      for (let guard = 0; guard < 12; guard++) {
        const clash = used.find(([a, b]) => tagY + 15 > a && tagY < b);
        if (!clash) break;
        tagY = clash[1] + 1;
      }
      tagY = Math.min(height - 14, Math.max(2, tagY));
      used.push([tagY, tagY + 15]);

      const tagBg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      tagBg.setAttribute("x", String(tagX));
      tagBg.setAttribute("y", String(tagY));
      tagBg.setAttribute("width", String(tagWidth));
      tagBg.setAttribute("height", "13");
      tagBg.setAttribute("rx", "2");
      tagBg.setAttribute("fill", "rgba(20, 21, 23, 0.82)");
      tagBg.setAttribute("stroke", GAP_STROKE);
      svg.append(tagBg);

      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.textContent = text;
      label.setAttribute("fill", GAP_TEXT);
      label.setAttribute("font-size", "10");
      label.setAttribute("font-family", "inherit");
      label.setAttribute("x", String(tagX + 5));
      label.setAttribute("y", String(tagY + 9.5));
      svg.append(label);
      drawn++;
    }
    this.layer.replaceChildren(svg);
  }

  /** The last bar still inside the gap (the newest bar when it was never filled). */
  private fillIndex(gap: Gap, from: number): number {
    const start = this.data.findIndex((c) => Number(c.time) >= Number(gap.end));
    if (start < 0) return this.data.length - 1;
    // The gap bar itself is above / below the band, never inside it.
    for (let i = start + 1; i < this.data.length; i++) {
      const c = this.data[i];
      if (Number(c.low) <= gap.top && Number(c.high) >= gap.bottom) {
        return Math.max(from, i - 1);
      }
    }
    return this.data.length - 1;
  }

  destroy(): void {
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.observer);
    this.chart.unsubscribeCrosshairMove(this.observer);
  }
}
