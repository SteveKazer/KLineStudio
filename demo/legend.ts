/** On-chart indicator legend: name + the value at the crosshair (or the last bar). */
import type { LegendRow } from "./indicators";
import type { Lang } from "./i18n";

const NUMBER = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatValue(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1e8) return NUMBER.format(value / 1e8) + "e8";
  return NUMBER.format(value);
}

/** Volume in 亿 / 万 (zh) or B / M / K (en), like a quote terminal. */
export function formatVolume(value: number, lang: Lang): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (lang === "zh") {
    if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万`;
    return String(Math.round(value));
  }
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  return String(Math.round(value));
}

export function renderLegend(root: HTMLElement, rows: LegendRow[], lang: Lang): void {
  if (!rows.length) {
    root.hidden = true;
    root.replaceChildren();
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const line = document.createElement("div");
    line.className = "legend-row";
    const title = document.createElement("span");
    title.className = "legend-title";
    title.textContent = row.title;
    line.append(title);
    for (const item of row.items) {
      const entry = document.createElement("span");
      entry.className = "legend-item";
      const dot = document.createElement("i");
      dot.style.background = item.color;
      const name = document.createElement("span");
      name.className = "legend-name";
      name.textContent = item.name;
      const value = document.createElement("b");
      value.textContent = item.volume ? formatVolume(item.value, lang) : formatValue(item.value);
      entry.append(dot, name, value);
      line.append(entry);
    }
    fragment.append(line);
  }
  root.replaceChildren(fragment);
  root.hidden = false;
}
