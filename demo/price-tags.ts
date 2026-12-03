/**
 * Price text for the price-level tools (horizontal line / horizontal ray /
 * cross line), East Money style: the number sits ON the line at the left edge
 * of the pane instead of in a box over the price scale on the right.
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
    const fragment = document.createDocumentFragment();
    for (const drawing of this.dm.drawings()) {
      if (!LEVEL_KINDS.has(drawing.kind)) continue;
      const price = drawing.points[0]?.price;
      if (typeof price !== "number" || !Number.isFinite(price)) continue;
      const y = this.series.priceToCoordinate(price);
      if (y == null || y < 0 || y > height) continue;
      const tag = document.createElement("div");
      tag.className = "pt-tag";
      tag.style.top = `${Math.round(y) - 7}px`;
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
