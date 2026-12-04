import type { CandlestickData, IChartApi, ISeriesApi, Time } from "lightweight-charts";
import type { Candle } from "./data";

export type Gap = {
  start: Time;
  end: Time;
  /** The gap as it jumped — the original edges the remaining band is measured against. */
  top: number;
  bottom: number;
  /** What later bars have left of it — the band that is actually drawn. */
  remainTop: number;
  remainBottom: number;
  direction: "up" | "down";
  /** Index of the bar that jumped, so the overlay can tell whether it is on screen. */
  index: number;
};

/** Adjacent candles that do not overlap leave a price gap between them. The
 *  band shrinks as later bars trade back into it ("回补打薄"): a bar coming
 *  down into an up-gap eats the band from the top, a bar rising into a
 *  down-gap eats it from the bottom. Once the *whole* band is traded over the
 *  gap is closed and disappears from the chart, exactly like East Money. The
 *  printed range follows the band: it shows the interval that is still
 *  unfilled, so the numbers and the drawn band always say the same thing. */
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
    // Walk every later bar once: whichever side price came back from decides
    // the remaining band. A band narrower than a tick is a filled gap.
    let remainTop = top;
    let remainBottom = bottom;
    for (let j = i + 1; j < data.length; j++) {
      const bar = data[j];
      if (direction === "up") {
        const low = Number(bar.low);
        if (Number.isFinite(low) && low < remainTop) remainTop = low;
        if (remainTop <= remainBottom) break;
      } else {
        const high = Number(bar.high);
        if (Number.isFinite(high) && high > remainBottom) remainBottom = high;
        if (remainBottom >= remainTop) break;
      }
    }
    if (direction === "up" ? remainTop <= remainBottom : remainBottom >= remainTop) continue;
    gaps.push({ start: prev.time, end: curr.time, top, bottom, remainTop, remainBottom, direction, index: i });
  }
  return gaps.slice(-Math.max(1, count));
}

/** Fallbacks when the stylesheet does not define the gap variables. */
const GAP_FILL_FALLBACK = "rgba(222, 227, 234, 0.22)";
const GAP_TEXT_FALLBACK = "#cdd2d8";

function price(value: number): string {
  return value >= 1000 ? value.toFixed(2) : value >= 10 ? value.toFixed(2) : value.toFixed(3);
}

/** Rough advance width of the numeric label at 10px, enough to reserve room
 *  for it without a canvas measure per frame. */
function labelWidth(text: string): number {
  return Array.from(text).reduce((w, ch) => w + (/[\u3000-\u9fff]/.test(ch) ? 9 : 5.4), 0);
}

/**
 * Light grey gap bands over the candles, East Money style: the band runs from
 * the jumping bar to the newest bar, as tall as what later bars have left of
 * the gap (回补打薄), with plain numbers written to its left stating the
 * still-unfilled interval — the band's own range. Fully filled gaps are
 * dropped.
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

    // Theme colours come from the stylesheet so the labels stay readable after
    // the appearance switch (light / dark / system).
    const css = getComputedStyle(this.layer);
    const fill = css.getPropertyValue("--gap-fill").trim() || GAP_FILL_FALLBACK;
    const textColor = css.getPropertyValue("--gap-label").trim() || GAP_TEXT_FALLBACK;

    let drawn = 0;
    const used: Array<[number, number, number, number]> = [];
    for (let i = candidates.length - 1; i >= 0 && drawn < this.count; i--) {
      const gap = candidates[i];
      const x1 = this.chart.timeScale().timeToCoordinate(gap.start);
      const x2 = this.chart.timeScale().timeToCoordinate(gap.end);
      // The band is what the later bars have left of the gap: an up-gap thins
      // from the top as price comes back down, a down-gap from the bottom.
      const remainTop = gap.direction === "up" ? gap.remainTop : gap.top;
      const remainBottom = gap.direction === "up" ? gap.bottom : gap.remainBottom;
      const y1 = this.series.priceToCoordinate(remainTop);
      const y2 = this.series.priceToCoordinate(remainBottom);
      if (x1 == null || x2 == null || y1 == null || y2 == null) continue;

      // Exact price range: a 0.01 gap still gets its 1 px sliver instead of
      // being inflated to a 5 px band that no longer matches its own numbers.
      const bandTop = Math.min(y1, y2);
      const bandHeight = Math.max(1, Math.abs(y2 - y1));
      const left = Math.min(x1, x2);
      const right = width - 2;
      if (right - left < 6) continue;

      const band = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      band.setAttribute("x", String(left));
      band.setAttribute("y", String(bandTop));
      band.setAttribute("width", String(right - left));
      band.setAttribute("height", String(bandHeight));
      band.setAttribute("fill", fill);
      svg.append(band);

      // East Money writes the numbers at the band's top-left corner, just
      // outside it. Anchoring there instead of vertically centred on the left
      // edge keeps the tag off the candles that lead into the gap. The range
      // follows the band: it is the interval still left unfilled.
      const drawnLow = gap.direction === "up" ? gap.bottom : gap.remainBottom;
      const drawnHigh = gap.direction === "up" ? gap.remainTop : gap.top;
      const text = `${price(drawnLow)}-${price(drawnHigh)}`;
      const w = labelWidth(text);
      let tagX = left + 2;
      let tagY = bandTop - 13;
      // Band at the very top of the pane: put the numbers underneath it.
      if (tagY < 1) tagY = bandTop + bandHeight + 1;
      // Gap starting near the right edge: slide the numbers left so the range
      // stays readable instead of being clipped away.
      if (tagX + w > width - 1) tagX = Math.max(2, width - w - 2);
      // Two gaps can stack up; nudge the newer tag up (then down) so each
      // number stays next to its own band.
      for (let guard = 0; guard < 4; guard++) {
        const clash = used.find(([lx, ly, rx, ry]) =>
          tagX < rx + 4 && tagX + w > lx - 4 && tagY + 12 > ly && tagY < ry);
        if (!clash) break;
        const up = clash[1] - 14;
        tagY = up >= 1 ? up : clash[3] + 2;
      }
      if (tagX < 2 || tagX + w > width - 1) continue;
      used.push([tagX, tagY, tagX + w, tagY + 12]);

      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.textContent = text;
      label.setAttribute("fill", textColor);
      label.setAttribute("font-size", "10");
      label.setAttribute("font-family", "inherit");
      label.setAttribute("x", String(tagX));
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
