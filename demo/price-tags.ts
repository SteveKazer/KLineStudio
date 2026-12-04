/**
 * Price text for the price-level tools (horizontal line / horizontal ray /
 * cross line), East Money style: the number sits just above the line at the
 * left edge of the pane instead of in a box over the price scale on the right.
 *
 * Two rules, both learned from the previous version: the text never sits ON
 * the stroke (centred text crosses the line and hides it), and it has no
 * filled background (an opaque box cuts the line in two).
 *
 * The library keeps drawing its own axis label unless told otherwise, so the
 * manager is created with `priceAxisLabels` (see `hidesPriceAxisLabel`) and
 * this layer prints the same number as plain text.
 */
import type { IChartApi, ISeriesApi } from "lightweight-charts";
import type { Drawing, DrawingManager } from "../src";

/** Tools whose whole meaning is one price level: their number belongs on the
 *  line, not on the axis. */
const LEVEL_KINDS = new Set(["horizontal-line", "horizontal-ray", "cross-line"]);

const TAG_HEIGHT = 12;

export function hidesPriceAxisLabel(drawing: Drawing): boolean {
  return LEVEL_KINDS.has(drawing.kind);
}

export class PriceTagLayer {
  private readonly redraw: () => void;
  private readonly resize: ResizeObserver | null;
  private readonly offChange: () => void;

  constructor(
    private readonly layer: HTMLElement,
    private readonly chart: IChartApi,
    private readonly series: ISeriesApi<"Candlestick">,
    private readonly dm: DrawingManager,
  ) {
    this.redraw = () => this.refresh();
    chart.timeScale().subscribeVisibleLogicalRangeChange(this.redraw);
    chart.subscribeCrosshairMove(this.redraw);
    // Any edit (add / move / style / remove) moves or recolours a tag.
    this.offChange = dm.on("change", this.redraw);
    this.resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.refresh());
    this.resize?.observe(layer);
  }

  refresh(): void {
    if (!this.dm.drawingsVisible()) {
      this.layer.replaceChildren();
      return;
    }
    const height = this.layer.clientHeight;
    if (!height) return;

    // Collect first: placing a tag needs to know where the other lines are, so
    // no number ever lands on a stroke (its own or a neighbour's).
    const rows: Array<{ drawing: Drawing; price: number; y: number }> = [];
    for (const drawing of this.dm.drawings()) {
      if (!LEVEL_KINDS.has(drawing.kind)) continue;
      const price = drawing.points[0]?.price;
      if (typeof price !== "number" || !Number.isFinite(price)) continue;
      const y = this.series.priceToCoordinate(price);
      if (y == null || y < 0 || y > height) continue;
      rows.push({ drawing, price, y });
    }
    rows.sort((a, b) => a.y - b.y);

    // The support/resistance numbers sit in the same left gutter. They are a
    // separate layer, so this one cannot see them through `placed` — read
    // their boxes from the DOM instead of printing two numbers on top of
    // each other.
    const placed: Array<{ top: number; bottom: number }> = [
      ...document.querySelectorAll<HTMLElement>(".sr-tag"),
    ].map((el) => ({ top: el.offsetTop, bottom: el.offsetTop + el.offsetHeight }));
    const fragment = document.createDocumentFragment();
    for (const { drawing, price, y } of rows) {
      let top: number | null = null;
      // Above the line by default, below it when the pane has no room up
      // there. Both candidates are rejected if they would cross any stroke or
      // another number; the line itself stays readable either way.
      for (const candidate of [Math.round(y) - TAG_HEIGHT - 1, Math.round(y) + 2]) {
        if (candidate < 0 || candidate + TAG_HEIGHT > height) continue;
        if (placed.some((box) => candidate < box.bottom && candidate + TAG_HEIGHT > box.top)) continue;
        if (rows.some((row) => candidate <= row.y && row.y < candidate + TAG_HEIGHT)) continue;
        top = candidate;
        break;
      }
      if (top === null) continue;
      placed.push({ top, bottom: top + TAG_HEIGHT });

      const tag = document.createElement("div");
      tag.className = "pt-tag";
      tag.style.top = `${top}px`;
      tag.style.color = drawing.style.color ?? "#2962ff";
      tag.textContent = this.series.priceFormatter().format(price);
      fragment.append(tag);
    }
    this.layer.replaceChildren(fragment);
  }

  destroy(): void {
    this.chart.timeScale().unsubscribeVisibleLogicalRangeChange(this.redraw);
    this.chart.unsubscribeCrosshairMove(this.redraw);
    this.offChange();
    this.resize?.disconnect();
  }
}
