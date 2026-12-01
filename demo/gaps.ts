import type { CandlestickData, IChartApi, ISeriesApi, Time } from "lightweight-charts";
import type { Candle } from "./data";

export type Gap = {
  start: Time;
  end: Time;
  top: number;
  bottom: number;
  direction: "up" | "down";
  /** Index of the bar that jumped, so the overlay can tell whether it is on screen. */
  index: number;
};

/** Adjacent candles that do not overlap leave a price gap between them. Only
 *  gaps that were never filled are returned: once a later bar trades back over
 *  the whole band the gap is closed and disappears from the chart. */
export function findGaps(data: Candle[], count: number): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 1; i < data.length; i++) {
    const prev = data[i - 1] as CandlestickData<Time>;
    const curr = data[i] as CandlestickData<Time>;
    let top: number;
    let bottom: number;
    let direction: "up" | "down";
    if (Number(curr.low) > Number(prev.high)) {
      top = Number(curr.low);
      bottom = Number(prev.high);
      direction = "up";
    } else if (Number(curr.high) < Number(prev.low)) {
      top = Number(prev.low);
      bottom = Number(curr.high);
      direction = "down";
    } else {
      continue;
    }
    // 回补 = a later bar trades back over the whole band. East Money stops
    // marking the gap at that point, so a filled gap must not be drawn at all.
    let filled = false;
    for (let j = i + 1; j < data.length; j++) {
      const bar = data[j];
      const closed = direction === "up" ? Number(bar.low) <= bottom : Number(bar.high) >= top;
      if (closed) { filled = true; break; }
    }
    if (filled) continue;
    gaps.push({ start: prev.time, end: curr.time, top, bottom, direction, index: i });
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
 * Light grey-white gap boxes over the candles, East Money style: the band runs
 * from the jumping bar to the newest bar while the gap stays open, with the
 * price range printed right beside it. Filled gaps are dropped by findGaps.
 */
export class GapOverlay {
  private data: Candle[] = [];
  /** Unfilled gaps over the whole series; recomputed only when data changes so
   *  panning and crosshair moves stay cheap. */
  private gaps: Gap[] = [];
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
    // Cached per data change: the fill scan has to look at every later bar, so
    // it must not run on pan / crosshair moves.
    this.gaps = findGaps(data, Math.max(count, 500));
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
    const candidates = this.gaps.filter((g) => g.index >= first && g.index <= last).slice(-Math.max(1, this.count));

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    let drawn = 0;
    // Labels stay level with their own band; when two would collide the later
    // one slides right instead of up, so the number never points at the wrong
    // pair of candles.
    const used: Array<[number, number, number, number]> = [];
    for (let i = candidates.length - 1; i >= 0 && drawn < this.count; i--) {
      const gap = candidates[i];
      const x1 = this.chart.timeScale().timeToCoordinate(gap.start);
      const x2 = this.chart.timeScale().timeToCoordinate(gap.end);
      const y1 = this.series.priceToCoordinate(gap.top);
      const y2 = this.series.priceToCoordinate(gap.bottom);
      if (x1 == null || x2 == null || y1 == null || y2 == null) continue;

      // Thin gaps (a fraction of a point) stay readable: at least 5 px tall,
      // centred on the real range.
      const mid = (y1 + y2) / 2;
      const bandHeight = Math.max(5, Math.abs(y2 - y1));
      const bandTop = mid - bandHeight / 2;
      const left = Math.min(x1, x2);
      const right = width - 2;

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

      const text = `缺口 ${price(gap.bottom)}-${price(gap.top)}`;
      const tagWidth = 10 + Array.from(text).reduce((w, ch) => w + (/[\u3000-\u9fff]/.test(ch) ? 10 : 5.6), 0);
      const tagY = Math.max(2, Math.min(height - 15, mid - 6.5));
      let tagX = Math.max(2, Math.min(width - tagWidth - 2, x2 + 6));
      for (let guard = 0; guard < 8; guard++) {
        const clash = used.find(([lx, ly, rx, ry]) =>
          tagX < rx + 3 && tagX + tagWidth > lx - 3 && tagY + 13 > ly && tagY < ry);
        if (!clash) break;
        tagX = Math.min(width - tagWidth - 2, clash[2] + 4);
        if (tagX >= width - tagWidth - 2) break;
      }
      tagX = Math.max(2, Math.min(width - tagWidth - 2, tagX));
      used.push([tagX, tagY, tagX + tagWidth, tagY + 13]);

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

  destroy(): void {
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.observer);
    this.chart.unsubscribeCrosshairMove(this.observer);
  }
}
