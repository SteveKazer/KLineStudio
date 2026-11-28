/*
 * Demo workbench for DrawingManager.
 *
 * East Money style chart terminal: full period list and custom periods,
 * multiple symbol panes, inverted K-line view, gaps, support/resistance,
 * configurable indicators, price adjustment, watchlists with groups, local
 * JSON import/export, WebDAV sync and complete zh/en UI.
 *
 * `window.dm` / `window.chart` / `window.series` always point at the active
 * pane; `window.lwcd` is the library module.
 */
import { CandlestickSeries, createChart, type IChartApi, type ISeriesApi } from "lightweight-charts";
import * as lwcd from "../src";
import { DrawingManager, isAnchorable, VERSION, type Drawing, type DrawingKind, type MagnetMode, type NewDrawing } from "../src";
import { ICONS } from "./icons";
import { TOOL_GROUPS, type ToolEntry } from "./tool-groups";
import {
  ADJUST_MODES, customPeriod, parseRawCsv, periodFromId, PRESET_PERIODS, SYMBOLS,
  type AdjustMode, type Candle, type PeriodSpec, type PeriodUnit, type RawCandle,
} from "./data";
import { groupName, placementText, sectionName, systemLang, t, toolName, type Lang } from "./i18n";
import { GapOverlay } from "./gaps";
import { loadCandles, loadDataSource, normalizeDataSource, saveDataSource, type DataSourceConfig } from "./provider";
import { EASTMONEY_MARKETS, fetchEastmoneyMarket, searchEastmoney, type EastmoneyMarket } from "./eastmoney";
import {
  INDICATOR_META, MAX_MA_LINES,
  defaultIndicators, IndicatorLayer, normalizeIndicators, type IndicatorConfig,
} from "./indicators";
import { applyStyleToDrawings, effectiveStyle, isChannelKind, type StylePatch } from "./drawing-style";
import { makeLabelFormatter } from "./labels";
import { SupportResistanceLayer } from "./support-resistance";
import {
  addToGroup, defaultWatchlist, isFavorite, loadWatchlist, newId, normalizeWatchlist,
  saveWatchlist, toggleFavorite, type Watchlist,
} from "./watchlist";
import {
  allCatalogSymbols, loadRecent, rememberSymbol, rememberSymbols, searchSymbols,
  symbolInfo, symbolName, type SymbolInfo,
} from "./symbols";
import {
  downloadSnapshot, loadWebDavConfig, parseSnapshot, saveWebDavConfig,
  webDavGet, webDavPut, type PaneSnapshot, type WorkspaceSnapshot,
} from "./storage";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

type PaneState = {
  symbol: string;
  period: PeriodSpec;
  invert: boolean;
  gapsOn: boolean;
  gapCount: number;
  adjust: AdjustMode;
  indicators: IndicatorConfig;
  srOn: boolean;
  srCount: number;
};

type Pane = {
  id: string;
  root: HTMLElement;
  chartWrap: HTMLElement;
  chart: IChartApi;
  series: ISeriesApi<"Candlestick">;
  dm: DrawingManager;
  gapOverlay: GapOverlay;
  indicatorLayer: IndicatorLayer;
  srLayer: SupportResistanceLayer;
  state: PaneState;
  drawingsBySymbol: Map<string, unknown[]>;
  candles: Candle[];
  symbolSelect: HTMLSelectElement;
  periodSelect: HTMLSelectElement;
  customWrap: HTMLElement;
  customNum: HTMLInputElement;
  customUnit: HTMLSelectElement;
  applyBtn: HTMLButtonElement;
  nameEl: HTMLElement;
  selbar: HTMLElement;
  editor: HTMLTextAreaElement;
  applyData: () => Promise<void>;
  applyInvert: () => void;
  applyGaps: () => void;
  applyIndicators: () => void;
  applySR: () => void;
  snapshot: () => PaneSnapshot;
};

const TOOLS = new Map<string, ToolEntry & { group: string }>();
for (const g of TOOL_GROUPS) {
  for (const s of g.sections) {
    for (const tool of s.tools) {
      if (tool.kind === "image") continue; // Image insertion is hidden in this workbench.
      TOOLS.set(tool.kind, { ...tool, group: g.title });
    }
  }
}

let lang: Lang = systemLang();
let keyboardOff = new URLSearchParams(location.search).get("keyboard") === "off";
let rawRows: RawCandle[] = [];
let activePane: Pane | null = null;
const panes: Pane[] = [];
let watchlist: Watchlist = defaultWatchlist();
let recentSymbols: string[] = loadRecent();
let dataSource: DataSourceConfig = loadDataSource();
const collapsedGroups = new Set<string>();

let magnetMode: Exclude<MagnetMode, "off"> = "weak";
let magnetOn = false;
let keep = false;
let channelCount = 2;
let showPriceLine = loadPriceLine();
let sidebarCollapsed = false;
let peekTimer = 0;
let searchOpen = false;

let note = "";
let noteTimer = 0;
let cursorBtn: HTMLButtonElement;
let magnetBtn: HTMLButtonElement;
let keepBtn: HTMLButtonElement;
let eyeBtn: HTMLButtonElement;
let groupBtns = new Map<string, HTMLElement>();

const flyout = $("flyout");
const contextMenu = $("context-menu");
const tooltip = $("tooltip");
const marketTabs = el("div", "market-tabs");
const marketButtons = new Map<EastmoneyMarket, HTMLButtonElement>();
let activeMarket: EastmoneyMarket | null = null;
let searchSeq = 0;
let openBtn: HTMLElement | null = null;

function flash(text: string): void {
  note = text;
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => { note = ""; refreshHint(); }, 4000);
  refreshHint();
}

function refreshHint(): void {
  const hint = $("hint");
  if (note) { hint.innerHTML = note; return; }
  const dm = activePane?.dm;
  const kind = dm?.tool();
  const entry = kind ? TOOLS.get(kind) : undefined;
  if (dm && entry) {
    hint.innerHTML = t(lang, "toolHint", { title: toolName(lang, entry.title), placement: placementText(lang, entry.placement) });
  } else if (dm?.selection().length) {
    hint.innerHTML = t(lang, "selectionHint");
  } else {
    hint.innerHTML = t(lang, "defaultHint");
  }
}

function refreshCount(): void {
  $("count").textContent = t(lang, "count", { n: activePane?.dm.drawings().length ?? 0, total: TOOLS.size });
}

function loadPriceLine(): boolean {
  try { return localStorage.getItem("lwcd.priceLine") === "1"; }
  catch { return false; }
}

function savePriceLine(on: boolean): void {
  showPriceLine = on;
  try { localStorage.setItem("lwcd.priceLine", on ? "1" : "0"); } catch { /* Preference is optional. */ }
}

function adjustName(mode: AdjustMode): string {
  return t(lang, `adjust${mode.charAt(0).toUpperCase()}${mode.slice(1)}`);
}

function refreshAdjustHint(): void {
  const select = $<HTMLSelectElement>("adjust-select");
  select.value = activePane?.state.adjust ?? "none";
  select.dataset.tip = t(lang, `adjust${select.value.charAt(0).toUpperCase()}${select.value.slice(1)}Tip`);
  $("hint-extra").textContent = t(lang, "adjustHint", { name: adjustName(select.value as AdjustMode) });
}

function showTooltip(target: HTMLElement, text: string): void {
  if (!text) return;
  tooltip.innerHTML = text;
  tooltip.hidden = false;
  const r = target.getBoundingClientRect();
  const w = tooltip.offsetWidth;
  const h = tooltip.offsetHeight;
  tooltip.style.left = `${Math.max(8, Math.min(r.right + 8, window.innerWidth - w - 8))}px`;
  tooltip.style.top = `${Math.max(8, Math.min(r.top, window.innerHeight - h - 8))}px`;
}

function hideTooltip(): void { tooltip.hidden = true; }

function closeFlyout(): void {
  flyout.hidden = true;
  openBtn?.classList.remove("open");
  openBtn = null;
  hideTooltip();
}

function openFlyout(btn: HTMLElement, fill: (f: HTMLElement) => void): void {
  if (openBtn === btn) { closeFlyout(); return; }
  closeFlyout();
  flyout.replaceChildren();
  fill(flyout);
  flyout.hidden = false;
  openBtn = btn;
  btn.classList.add("open");
  const main = $("main").getBoundingClientRect();
  const b = btn.getBoundingClientRect();
  flyout.style.left = `${b.right - main.left + 6}px`;
  const top = Math.max(6, Math.min(b.top - main.top, main.height - flyout.offsetHeight - 6));
  flyout.style.top = `${top}px`;
}

function flyItem(labelText: string, hintText: string, tip: string, onClick: () => void, active = false): HTMLButtonElement {
  const b = el("button", `fly-item${active ? " active" : ""}`);
  b.append(el("span", "", labelText));
  if (hintText) b.append(el("span", "hint", hintText));
  b.dataset.tip = tip;
  b.onclick = () => { closeFlyout(); onClick(); };
  return b;
}

function hideContextMenu(): void { contextMenu.hidden = true; }

function openContextMenu(x: number, y: number, pane: Pane): void {
  contextMenu.hidden = true;
  const ids = pane.dm.selection();
  contextMenu.replaceChildren();
  if (!ids.length) {
    contextMenu.append(flyItem(t(lang, "selectFirst"), "", t(lang, "selectFirst"), () => {}));
  } else {
    contextMenu.append(flyItem(t(lang, "styleOpen"), "", t(lang, "titleStyle"), () => {
      hideContextMenu();
      openStyleDialog(pane);
    }));
    contextMenu.append(flyItem(t(lang, "copy"), "Ctrl + drag", t(lang, "copy"), () => {
      const data = pane.series.data();
      const step = data.length > 1 ? Number(data[data.length - 1].time) - Number(data[data.length - 2].time) : 86400;
      for (const id of ids) {
        const d = pane.dm.get(id);
        if (!d || d.locked) continue;
        const { id: _id, ...rest } = d as Drawing;
        const points = (rest as unknown as { points: Array<Record<string, unknown>> }).points;
        pane.dm.add({ ...rest, points: points.map((p) => ({ ...p, time: Number(p.time) + step * 5 })) } as NewDrawing);
      }
      hideContextMenu();
    }));
    contextMenu.append(flyItem(t(lang, "remove"), "Del", t(lang, "remove"), () => {
      for (const id of ids) {
        const d = pane.dm.get(id);
        if (d && !d.locked) pane.dm.remove(id);
      }
      hideContextMenu();
    }));
  }
  contextMenu.hidden = false;
  contextMenu.style.left = `${Math.min(x, window.innerWidth - contextMenu.offsetWidth - 8)}px`;
  contextMenu.style.top = `${Math.min(y, window.innerHeight - contextMenu.offsetHeight - 8)}px`;
}

function setActivePane(pane: Pane): void {
  if (activePane === pane) { refreshAdjustHint(); return; }
  activePane?.root.classList.remove("active");
  activePane = pane;
  pane.root.classList.add("active");
  Object.assign(window, { dm: pane.dm, chart: pane.chart, series: pane.series, gapOverlay: pane.gapOverlay });
  closeFlyout();
  refreshRail();
  refreshHint();
  refreshCount();
  refreshAdjustHint();
  renderWatchlist();
}

function periodLabel(langNow: Lang, p: PeriodSpec): string {
  if (langNow === "zh") return p.label;
  if (p.id === "quarter") return "Quarter";
  if (p.id === "half") return "Half-year";
  if (p.id === "year") return "Year";
  const unit = p.unit === "m" ? "m" : p.unit === "h" ? "h" : p.unit === "d" ? "D" : p.unit === "w" ? "W" : "M";
  return `${p.count}${unit}`;
}

function unitOptions(langNow: Lang): Array<[PeriodUnit, string]> {
  return [
    ["m", t(langNow, "unitM")], ["h", t(langNow, "unitH")], ["d", t(langNow, "unitD")],
    ["w", t(langNow, "unitW")], ["mo", t(langNow, "unitMo")],
  ];
}

function allSymbols(): string[] {
  const out: string[] = [...allCatalogSymbols().map((s) => s.code), ...SYMBOLS];
  for (const g of watchlist.groups) for (const s of g.symbols) if (!out.includes(s)) out.push(s);
  for (const s of recentSymbols) if (!out.includes(s)) out.push(s);
  for (const p of panes) if (!out.includes(p.state.symbol)) out.push(p.state.symbol);
  return out;
}

function refreshSymbolOptions(pane: Pane): void {
  const current = pane.symbolSelect.value;
  pane.symbolSelect.replaceChildren(...allSymbols().map((s) => {
    const o = el("option", "", s);
    o.value = s;
    return o;
  }));
  pane.symbolSelect.value = current || pane.state.symbol;
}

function refreshPaneHeader(pane: Pane, index: number): void {
  // Show the actual symbol by default; the pane number stays in the tooltip.
  pane.nameEl.textContent = `${pane.state.symbol} · ${periodLabel(lang, pane.state.period)}`;
  pane.nameEl.title = t(lang, "pane", { n: index });
  pane.periodSelect.replaceChildren(
    ...PRESET_PERIODS.map((p) => {
      const o = el("option", "", periodLabel(lang, p));
      o.value = p.id;
      return o;
    }),
    Object.assign(el("option", "", t(lang, "custom")), { value: "custom" }),
  );
  const preset = PRESET_PERIODS.some((p) => p.id === pane.state.period.id);
  pane.periodSelect.value = preset ? pane.state.period.id : "custom";
  pane.customWrap.classList.toggle("show", !preset);
  pane.customNum.value = String(pane.state.period.count);
  pane.customUnit.replaceChildren(...unitOptions(lang).map(([value, label]) => {
    const o = el("option", "", label);
    o.value = value;
    return o;
  }));
  pane.customUnit.value = pane.state.period.unit;
  pane.applyBtn.textContent = t(lang, "apply");
  refreshSymbolOptions(pane);
}

function refreshAllHeaders(): void {
  panes.forEach((p, i) => refreshPaneHeader(p, i + 1));
}

function buildRail(): void {
  closeFlyout();
  const rail = $("rail");
  rail.replaceChildren();
  groupBtns = new Map();
  const railBtn = (icon: string, titleText: string, tip = titleText, more = false): HTMLButtonElement => {
    const b = el("button", "tool", icon);
    b.title = titleText;
    b.dataset.tip = tip;
    if (more) b.append(el("span", "more"));
    rail.append(b);
    return b;
  };
  const sep = () => rail.append(el("div", "rail-sep"));

  const arm = (kind: string): void => {
    closeFlyout();
    if (!activePane) return;
    if (kind === "multi-channel") {
      const raw = window.prompt(t(lang, "channelPrompt"), String(channelCount));
      if (raw == null) return;
      const n = Math.floor(Number(raw));
      if (!Number.isFinite(n)) return;
      channelCount = Math.max(1, Math.min(50, n));
    }
    activePane.dm.setTool(kind as DrawingKind);
    // A drawing tool is not a selection tool: hide the selection bar until
    // the user explicitly picks a line again with the cursor.
    activePane.dm.select([]);
    const entry = TOOLS.get(kind);
    if (entry) flash(`${toolName(lang, entry.title)} · ${placementText(lang, entry.placement)} · ${t(lang, "clickHint")}`);
  };

  cursorBtn = railBtn(ICONS.cursor, t(lang, "cursor"), `${t(lang, "cursor")} · ${t(lang, "clickHint")}`);
  cursorBtn.onclick = () => { closeFlyout(); activePane?.dm.setTool(null); };

  for (const g of TOOL_GROUPS) {
    const titleText = groupName(lang, g.title);
    const b = railBtn(ICONS[g.title] ?? ICONS.cursor, titleText, titleText, true);
    groupBtns.set(g.title, b);
    b.onclick = () => openFlyout(b, (f) => {
      for (const s of g.sections) {
        const tools = s.tools.filter((tool) => tool.kind !== "image");
        if (!tools.length) continue;
        f.append(el("div", "fly-head", lang === "zh" ? sectionName(lang, s.header ?? g.title) : s.header ?? titleText));
        for (const tool of tools) {
          const name = toolName(lang, tool.title);
          const tip = `${name} · ${placementText(lang, tool.placement)} · ${t(lang, "clickHint")}`;
          f.append(flyItem(name, placementText(lang, tool.placement), tip, () => arm(tool.kind), activePane?.dm.tool() === tool.kind));
        }
      }
    });
  }
  sep();

  magnetBtn = railBtn(ICONS.magnet, t(lang, "magnet"), t(lang, "magnet"), true);
  const refreshMagnet = () => {
    magnetBtn.classList.toggle("active", magnetOn);
    const text = `${t(lang, "magnet")}: ${magnetOn ? (magnetMode === "weak" ? t(lang, "weakMagnet") : t(lang, "strongMagnet")) : t(lang, "magnetOff")}`;
    magnetBtn.title = text;
    magnetBtn.dataset.tip = text;
  };
  const setMagnet = (on: boolean): void => {
    magnetOn = on;
    for (const p of panes) p.dm.setMagnet(on ? magnetMode : "off");
    refreshMagnet();
  };
  magnetBtn.onclick = (e) => {
    if ((e.target as HTMLElement).classList.contains("more")) {
      openFlyout(magnetBtn, (f) => {
        f.append(el("div", "fly-head", t(lang, "magnet")));
        f.append(flyItem(t(lang, "weakMagnet"), "OHLC", t(lang, "weakMagnet"), () => { magnetMode = "weak"; setMagnet(true); }, magnetOn && magnetMode === "weak"));
        f.append(flyItem(t(lang, "strongMagnet"), "OHLC", t(lang, "strongMagnet"), () => { magnetMode = "strong"; setMagnet(true); }, magnetOn && magnetMode === "strong"));
        f.append(flyItem(t(lang, "magnetOff"), "", t(lang, "magnetOff"), () => setMagnet(false), !magnetOn));
      });
      return;
    }
    closeFlyout();
    setMagnet(!magnetOn);
  };
  refreshMagnet();

  keepBtn = railBtn(ICONS.keep, t(lang, "keepDrawing"), t(lang, "keepDrawing"));
  keepBtn.classList.toggle("active", keep);
  keepBtn.onclick = () => {
    keep = !keep;
    for (const p of panes) p.dm.setStayInDrawingMode(keep);
    keepBtn.classList.toggle("active", keep);
  };

  eyeBtn = railBtn(ICONS.eye, t(lang, "hideDrawings"), t(lang, "hideDrawings"), true);
  const eyeMore = eyeBtn.lastElementChild!;
  eyeBtn.onclick = (e) => {
    if (e.target === eyeMore) {
      openFlyout(eyeBtn, (f) => {
        const hidden = activePane?.dm.drawings().filter((d) => d.hidden) ?? [];
        f.append(el("div", "fly-head", t(lang, "hiddenDrawings")));
        if (!hidden.length) f.append(flyItem(t(lang, "noHidden"), "", t(lang, "noHidden"), () => {}));
        for (const d of hidden) f.append(flyItem(TOOLS.get(d.kind)?.title ?? d.kind, t(lang, "show"), t(lang, "show"), () => activePane?.dm.setHidden(d.id, false)));
        if (hidden.length > 1) f.append(flyItem(t(lang, "showAll"), "", t(lang, "showAll"), () => {
          for (const d of hidden) activePane?.dm.setHidden(d.id, false);
        }));
      });
      return;
    }
    closeFlyout();
    if (activePane) activePane.dm.setDrawingsVisible(!activePane.dm.drawingsVisible());
  };

  const trashBtn = railBtn(ICONS.trash, t(lang, "removeDrawings"), t(lang, "removeDrawings"), true);
  trashBtn.onclick = () => openFlyout(trashBtn, (f) => {
    const n = activePane?.dm.drawings().length ?? 0;
    f.append(flyItem(n ? t(lang, "removeN", { n }) : t(lang, "noDrawings"), "", t(lang, "removeDrawings"), () => {
      if (n) activePane?.dm.clear();
    }));
  });
}

function refreshRail(): void {
  const dm = activePane?.dm;
  cursorBtn?.classList.toggle("active", !!dm && !dm.tool());
  const kind = dm?.tool();
  const group = kind ? TOOLS.get(kind)?.group : undefined;
  for (const [title, b] of groupBtns) {
    b.classList.toggle("active", title === group);
    if (title === group && kind) b.title = `${groupName(lang, title)}: ${toolName(lang, TOOLS.get(kind)?.title ?? kind)}`;
  }
  refreshEye();
}

function refreshEye(): void {
  if (!eyeBtn) return;
  const on = activePane?.dm.drawingsVisible() ?? true;
  eyeBtn.firstElementChild!.outerHTML = on ? ICONS.eye : ICONS.eyeOff;
  eyeBtn.classList.toggle("active", !on);
  eyeBtn.title = on ? t(lang, "hideDrawings") : t(lang, "show");
  eyeBtn.dataset.tip = eyeBtn.title;
}

/** The last close line is opt-in: the top-bar button controls every pane. */
function applyPriceLine(): void {
  for (const p of panes) {
    p.series.applyOptions({ priceLineVisible: showPriceLine, lastValueVisible: showPriceLine });
  }
  const btn = $("price-line");
  btn.classList.toggle("active", showPriceLine);
  btn.dataset.tip = t(lang, "titlePriceLine");
}

function refreshSelbar(pane: Pane): void {
  const { selbar, dm } = pane;
  const ds = dm.selection().map((id) => dm.get(id)).filter((d): d is Drawing => !!d);
  selbar.hidden = ds.length === 0;
  if (!ds.length) return;
  selbar.replaceChildren();
  const one = ds.length === 1 ? ds[0] : undefined;
  selbar.append(el("span", "title", one ? toolName(lang, TOOLS.get(one.kind)?.title ?? one.kind) : `${ds.length} drawings`));
  if (one && isAnchorable(one.kind)) {
    const a = el("button", `tool${one.anchored ? " active" : ""}`, ICONS.anchor);
    a.title = one.anchored ? t(lang, "anchored") : t(lang, "anchor");
    a.onclick = () => dm.toggleAnchored(one.id);
    selbar.append(a);
  }
  const styleBtn = el("button", "tool", ICONS.Patterns);
  styleBtn.title = t(lang, "titleStyle");
  styleBtn.dataset.tip = styleBtn.title;
  styleBtn.onclick = () => openStyleDialog(pane);
  selbar.append(styleBtn);
  const hide = el("button", "tool", ICONS.eyeOff);
  hide.title = t(lang, "hide");
  hide.onclick = () => { for (const d of ds) dm.setHidden(d.id, true); };
  selbar.append(hide);
  const del = el("button", "tool", ICONS.trash);
  del.title = t(lang, "remove");
  del.onclick = () => { for (const d of ds) if (!d.locked) dm.remove(d.id); };
  selbar.append(del);
}

/** Drawings belong to one symbol only: park the current symbol's lines and
 *  restore the ones saved for the symbol being opened. */
function setPaneSymbol(pane: Pane, symbol: string): void {
  if (symbol === pane.state.symbol) return;
  pane.drawingsBySymbol.set(pane.state.symbol, JSON.parse(pane.dm.exportJSON()) as unknown[]);
  pane.state.symbol = symbol;
  pane.dm.cancelPending();
  pane.dm.importJSON(pane.drawingsBySymbol.get(symbol) ?? []);
  pane.dm.setDrawingsVisible(true);
  refreshSymbolOptions(pane);
  pane.symbolSelect.value = symbol;
  void pane.applyData();
  refreshPaneHeader(pane, panes.indexOf(pane) + 1);
  refreshCount();
}

function selectSymbol(symbol: string): void {
  recentSymbols = rememberSymbol(symbol, recentSymbols);
  if (!panes.length) createPane({ symbol });
  const pane = activePane ?? panes[0];
  setPaneSymbol(pane, symbol);
  setActivePane(pane);
  renderWatchlist();
  renderSearchResults();
}

function makeStarButton(symbol: string, cls: string): HTMLButtonElement {
  const fav = isFavorite(watchlist, symbol);
  const star = el("button", `${cls} fav-star${fav ? " on" : ""}`, fav ? "★" : "☆");
  star.title = t(lang, fav ? "titleUnfavorite" : "titleFavorite");
  star.onclick = (e) => {
    e.stopPropagation();
    toggleFavorite(watchlist, symbol);
    renderWatchlist();
    renderSearchResults();
  };
  return star;
}

function makeWatchRow(symbol: string, group?: WatchGroupLike): HTMLElement {
  const row = el("div", `watch-symbol${activePane?.state.symbol === symbol ? " active" : ""}`);
  row.title = t(lang, "openChart", { symbol });
  const code = el("span", "code", symbol);
  const name = el("span", "sname", symbolName(symbol, lang));
  row.append(code, name, makeStarButton(symbol, "fav-star"));
  if (group) {
    const del = el("button", "del", "×");
    del.title = t(lang, "removeSymbol");
    del.onclick = (e) => {
      e.stopPropagation();
      if (!window.confirm(t(lang, "confirmRemoveSymbol", { symbol }))) return;
      group.symbols = group.symbols.filter((s) => s !== symbol);
      saveWatchlist(watchlist);
      renderWatchlist();
      refreshAllHeaders();
    };
    row.append(del);
  }
  row.onclick = () => selectSymbol(symbol);
  return row;
}

type WatchGroupLike = { symbols: string[] };

function renderWatchlist(): void {
  const root = $("watchlist");
  root.replaceChildren();
  const favorites = watchlist.favorites ?? [];
  if (favorites.length) {
    const box = el("div", "watch-group fav-head");
    box.append(el("div", "watch-head", `★ ${t(lang, "favorites")}`));
    for (const symbol of favorites) box.append(makeWatchRow(symbol));
    root.append(box);
  }
  for (const group of watchlist.groups) {
    const box = el("div", "watch-group");
    const head = el("div", "watch-head");
    const collapsed = collapsedGroups.has(group.id);
    head.append(el("span", "caret", collapsed ? "▶" : "▼"), el("span", "gname", group.name));
    const add = el("button", "gbtn", "+");
    add.title = t(lang, "addSymbol");
    add.onclick = (e) => {
      e.stopPropagation();
      const symbol = window.prompt(t(lang, "symbolPrompt"))?.trim().toUpperCase();
      if (!symbol) return;
      if (!group.symbols.includes(symbol)) group.symbols.push(symbol);
      saveWatchlist(watchlist);
      refreshAllHeaders();
      renderWatchlist();
    };
    const rename = el("button", "gbtn", "✎");
    rename.title = t(lang, "renameGroup");
    rename.onclick = (e) => {
      e.stopPropagation();
      const name = window.prompt(t(lang, "renameGroupPrompt"), group.name)?.trim();
      if (!name) return;
      group.name = name;
      saveWatchlist(watchlist);
      renderWatchlist();
    };
    const remove = el("button", "gbtn", "×");
    remove.title = t(lang, "removeGroup");
    remove.onclick = (e) => {
      e.stopPropagation();
      if (!window.confirm(t(lang, "confirmRemoveGroup", { name: group.name }))) return;
      watchlist.groups = watchlist.groups.filter((g) => g.id !== group.id);
      saveWatchlist(watchlist);
      renderWatchlist();
      refreshAllHeaders();
    };
    head.append(add, rename, remove);
    head.onclick = () => {
      if (collapsed) collapsedGroups.delete(group.id); else collapsedGroups.add(group.id);
      renderWatchlist();
    };
    box.append(head);
    if (!collapsed) {
      if (!group.symbols.length) box.append(el("div", "watch-empty", t(lang, "watchlistEmpty")));
      for (const symbol of group.symbols) box.append(makeWatchRow(symbol, group));
    }
    root.append(box);
  }
}

function categoryName(code: string): string {
  const category = symbolInfo(code)?.category ?? "stock";
  const key = `category${category.charAt(0).toUpperCase()}${category.slice(1)}`;
  return t(lang, key);
}

function closeGroupPicker(): void {
  $("group-picker").hidden = true;
}

function openGroupPicker(anchor: HTMLElement, symbol: string): void {
  const picker = $("group-picker");
  picker.replaceChildren(el("div", "search-title", `${t(lang, "chooseGroup")} · ${symbol}`));
  for (const group of watchlist.groups) {
    const item = el("button", "fly-item", `${group.name}${group.symbols.includes(symbol) ? " ✓" : ""}`);
    item.onclick = (e) => {
      e.stopPropagation();
      const added = addToGroup(watchlist, group.id, symbol);
      closeGroupPicker();
      refreshAllHeaders();
      renderWatchlist();
      renderSearchResults();
      flash(t(lang, added ? "addedToGroup" : "alreadyInGroup", { name: group.name }));
    };
    picker.append(item);
  }
  const create = el("button", "fly-item", t(lang, "newGroupShort"));
  create.onclick = (e) => {
    e.stopPropagation();
    const name = window.prompt(t(lang, "newGroupPrompt"))?.trim();
    if (!name) return;
    const group = { id: newId("g"), name, symbols: [symbol] };
    watchlist.groups.push(group);
    saveWatchlist(watchlist);
    closeGroupPicker();
    refreshAllHeaders();
    renderWatchlist();
    renderSearchResults();
    flash(t(lang, "addedToGroup", { name }));
  };
  picker.append(create);
  const rect = anchor.getBoundingClientRect();
  picker.hidden = false;
  const width = picker.offsetWidth || 180;
  const height = picker.offsetHeight || 180;
  picker.style.left = `${Math.max(4, Math.min(window.innerWidth - width - 4, rect.left))}px`;
  picker.style.top = `${Math.max(4, Math.min(window.innerHeight - height - 4, rect.bottom + 4))}px`;
}

function refreshMarketTabs(): void {
  marketButtons.clear();
  marketTabs.replaceChildren();
  for (const def of EASTMONEY_MARKETS) {
    const b = el("button", `market-tab${activeMarket === def.id ? " active" : ""}`, t(lang, def.labelKey));
    b.dataset.tip = t(lang, def.labelKey);
    b.onclick = (e) => { e.stopPropagation(); void showMarketStocks(def.id); };
    marketButtons.set(def.id, b);
    marketTabs.append(b);
  }
}

function makeSearchRow(info: SymbolInfo): HTMLElement {
  const row = el("div", "search-row");
  row.append(el("span", "scode", info.code), el("span", "sname", symbolName(info.code, lang)), el("span", "scat", categoryName(info.code)));
  row.title = t(lang, "openChart", { symbol: info.code });
  row.append(makeStarButton(info.code, "search-btn"));
  const add = el("button", "search-btn", "+");
  add.title = t(lang, "titleAddToWatchlist");
  add.onclick = (e) => { e.stopPropagation(); openGroupPicker(add, info.code); };
  row.append(add);
  row.onclick = () => {
    closeGroupPicker();
    searchOpen = false;
    activeMarket = null;
    selectSymbol(info.code);
    $("search-results").hidden = true;
    $<HTMLInputElement>("symbol-search").blur();
  };
  return row;
}

async function showMarketStocks(market: EastmoneyMarket): Promise<void> {
  const seq = ++searchSeq;
  activeMarket = market;
  searchOpen = true;
  const box = $("search-results");
  box.replaceChildren(marketTabs);
  marketTabs.hidden = false;
  for (const [id, b] of marketButtons) b.classList.toggle("active", id === market);
  const def = EASTMONEY_MARKETS.find((m) => m.id === market)!;
  box.append(el("div", "search-title", t(lang, def.labelKey)), el("div", "watch-empty search-loading", t(lang, "loading")));
  box.hidden = false;
  try {
    const list = await fetchEastmoneyMarket(market);
    if (seq !== searchSeq || activeMarket !== market) return;
    rememberSymbols(list);
    refreshAllHeaders();
    renderWatchlist();
    box.querySelector(".search-loading")?.remove();
    if (!list.length) box.append(el("div", "watch-empty", t(lang, "searchEmpty")));
    for (const info of list) box.append(makeSearchRow(info));
  } catch (err) {
    if (seq !== searchSeq) return;
    const loading = box.querySelector(".search-loading");
    if (loading) loading.textContent = t(lang, "searchFailed", { msg: (err as Error).message });
  }
}

function renderSearchResults(): void {
  const seq = ++searchSeq;
  const box = $("search-results");
  const input = $<HTMLInputElement>("symbol-search");
  if (!searchOpen) {
    activeMarket = null;
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  const query = input.value.trim();
  activeMarket = null;
  box.replaceChildren(marketTabs);
  marketTabs.hidden = dataSource.provider !== "eastmoney";
  const local = query
    ? searchSymbols(query)
    : recentSymbols
      .filter((s) => !watchlist.groups.some((g) => g.symbols.includes(s)))
      .map((code) => symbolInfo(code) ?? ({ code, zh: code, en: code, category: "stock" } as SymbolInfo));
  box.append(el("div", "search-title", t(lang, query ? "searchResults" : "searchRecent")));
  if (!local.length && !(query && dataSource.provider === "eastmoney")) {
    box.append(el("div", "watch-empty", t(lang, query ? "searchEmpty" : "watchlistEmpty")));
  }
  for (const info of local) box.append(makeSearchRow(info));

  if (query && dataSource.provider === "eastmoney") {
    const loading = el("div", "watch-empty search-loading", t(lang, "searching"));
    box.append(loading);
    void searchEastmoney(query).then((found) => {
      if (seq !== searchSeq || !searchOpen || input.value.trim() !== query) return;
      rememberSymbols(found);
      refreshAllHeaders();
      const known = new Set(local.map((s) => s.code));
      loading.remove();
      for (const info of found) if (!known.has(info.code)) box.append(makeSearchRow(info));
      if (!local.length && !found.length) box.append(el("div", "watch-empty", t(lang, "searchEmpty")));
    }).catch((err: unknown) => {
      if (seq !== searchSeq) return;
      loading.textContent = t(lang, "searchFailed", { msg: (err as Error).message });
    });
  }
  box.hidden = false;
}

function wireSymbolSearch(): void {
  const input = $<HTMLInputElement>("symbol-search");
  input.placeholder = t(lang, "searchPlaceholder");
  input.addEventListener("focus", () => { searchOpen = true; renderSearchResults(); });
  input.addEventListener("input", () => { searchOpen = true; renderSearchResults(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      searchOpen = false;
      closeGroupPicker();
      input.value = "";
      $("search-results").hidden = true;
      input.blur();
    }
    if (e.key === "Enter") {
      const first = searchSymbols(input.value)[0];
      if (first) {
        searchOpen = false;
        input.value = "";
        selectSymbol(first.code);
        $("search-results").hidden = true;
        input.blur();
      }
    }
  });
  document.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (!target.closest(".side-search") && !target.closest("#group-picker")) {
      searchOpen = false;
      $("search-results").hidden = true;
      closeGroupPicker();
    }
  });
}

function createPane(initial?: Partial<PaneSnapshot>): Pane {
  const root = el("div", "pane");
  const header = el("div", "pane-header");
  const symbolSelect = el("select", "symbol-select");
  symbolSelect.title = t(lang, "symbol");
  const periodSelect = el("select", "period-select");
  periodSelect.title = t(lang, "period");
  const customWrap = el("label", "custom-period");
  customWrap.title = t(lang, "customPeriodTitle");
  const customNum = el("input");
  customNum.type = "number";
  customNum.min = "1";
  customNum.max = "999";
  customNum.value = "5";
  const customUnit = el("select");
  const applyBtn = el("button", "btn", t(lang, "apply"));
  applyBtn.type = "button";
  customWrap.append(customNum, customUnit, applyBtn);

  const nameEl = el("span", "pane-name");
  const closeBtn = el("button", "close-pane", "×");
  closeBtn.title = t(lang, "removePane");
  header.append(symbolSelect, periodSelect, customWrap, nameEl, closeBtn);

  const chartWrap = el("div", "pane-chart");
  const chartEl = el("div", "chart");
  const gapLayer = el("div", "gap-layer");
  const selbar = el("div", "selbar");
  selbar.hidden = true;
  const editor = el("textarea", "editor");
  editor.hidden = true;
  editor.spellcheck = false;
  chartWrap.append(chartEl, gapLayer, selbar, editor);
  root.append(header, chartWrap);
  $("workspace").append(root);

  const state: PaneState = {
    symbol: typeof initial?.symbol === "string" && initial.symbol.trim() ? initial.symbol.trim().toUpperCase() : "SPY",
    period: periodFromId(initial?.period?.id ?? "1d"),
    invert: initial?.invert ?? panes[0]?.state.invert ?? false,
    gapsOn: initial?.gapsOn ?? $<HTMLInputElement>("gaps-on").checked,
    gapCount: Math.max(1, Math.min(3, initial?.gapCount ?? 3)),
    adjust: ADJUST_MODES.includes(initial?.adjust as AdjustMode) ? initial!.adjust as AdjustMode : "none",
    indicators: normalizeIndicators(initial?.indicators ?? defaultIndicators()),
    srOn: initial?.srOn ?? $<HTMLInputElement>("sr-on").checked,
    srCount: Math.max(1, Math.min(3, initial?.srCount ?? 3)),
  };
  const drawingsBySymbol = new Map<string, unknown[]>();
  if (initial?.drawings?.length) drawingsBySymbol.set(state.symbol, initial.drawings);
  if (initial?.drawingsBySymbol) {
    for (const [symbol, drawings] of Object.entries(initial.drawingsBySymbol)) {
      if (Array.isArray(drawings)) drawingsBySymbol.set(symbol, drawings);
    }
  }
  symbolSelect.value = state.symbol;

  const chart = createChart(chartEl, {
    autoSize: true,
    layout: { background: { color: "#0f0f0f" }, textColor: "#dbdbdb", fontFamily: getComputedStyle(document.body).fontFamily, attributionLogo: false },
    grid: { vertLines: { color: "#1f1f1f" }, horzLines: { color: "#1f1f1f" } },
    rightPriceScale: { borderColor: "#2e2e2e", invertScale: state.invert },
    timeScale: { borderColor: "#2e2e2e", rightOffset: 12 },
    crosshair: { vertLine: { color: "#9598a1", labelBackgroundColor: "#363a45" }, horzLine: { color: "#9598a1", labelBackgroundColor: "#363a45" } },
  });
  const series = chart.addSeries(CandlestickSeries, {
    upColor: "#f23645", downColor: "#089981", borderVisible: false,
    wickUpColor: "#f23645", wickDownColor: "#089981",
    priceLineVisible: showPriceLine, lastValueVisible: showPriceLine,
  });
  const keyboardOff = new URLSearchParams(location.search).get("keyboard") === "off";
  const dm = new DrawingManager(chart, series, {
    magnet: magnetOn ? magnetMode : "off",
    keyboard: !keyboardOff,
    touchHitTolerance: 16,
    // Only an intentional click on the stroke selects it: a near miss must
    // not leave the selection toolbar (with its delete button) hanging around.
    mouseHitTolerance: 2,
    selectAfterPlacement: false,
  });
  dm.setStayInDrawingMode(keep);
  dm.setFormatLabel(makeLabelFormatter(lang));
  const gapOverlay = new GapOverlay(gapLayer, chart, series);
  const indicatorLayer = new IndicatorLayer(chart);
  const srLayer = new SupportResistanceLayer(series);

  const pane = {
    id: initial?.id ?? `pane-${Date.now().toString(36)}-${panes.length}`,
    root, chartWrap, chart, series, dm, gapOverlay, indicatorLayer, srLayer, state, drawingsBySymbol, candles: [] as Candle[],
    symbolSelect, periodSelect, customWrap, customNum, customUnit, applyBtn, nameEl, selbar, editor,
  } as unknown as Pane;

  let loadSeq = 0;
  pane.applyData = async () => {
    const seq = ++loadSeq;
    try {
      const candles = await loadCandles(rawRows, pane.state.symbol, pane.state.period, pane.state.adjust, dataSource);
      if (seq !== loadSeq) return;
      pane.candles = candles;
      series.setData(candles);
      // Each symbol has its own price range. Reset the autoscale so the right
      // axis ticks are recomputed from the newly loaded candles, not kept from
      // the previously viewed symbol.
      series.priceScale().applyOptions({ autoSize: true });
      const from = Math.max(0, candles.length - 160);
      chart.timeScale().setVisibleLogicalRange({ from, to: candles.length + 12 });
      pane.applyGaps();
      pane.applyIndicators();
      pane.applySR();
    } catch (err) {
      flash(t(lang, "dataSourceFailed", { msg: (err as Error).message }));
    }
  };
  pane.applyInvert = () => {
    chart.applyOptions({ rightPriceScale: { invertScale: pane.state.invert } });
    requestAnimationFrame(() => pane.applyGaps());
  };
  pane.applyGaps = () => gapOverlay.update(pane.candles, pane.state.gapCount, pane.state.gapsOn);
  pane.applyIndicators = () => indicatorLayer.update(pane.candles, pane.state.indicators);
  pane.applySR = () => srLayer.update(pane.candles, pane.state.srCount, pane.state.srOn, lang);
  pane.snapshot = () => ({
    id: pane.id,
    symbol: pane.state.symbol,
    period: pane.state.period,
    invert: pane.state.invert,
    gapsOn: pane.state.gapsOn,
    gapCount: pane.state.gapCount,
    adjust: pane.state.adjust,
    indicators: pane.state.indicators,
    srOn: pane.state.srOn,
    srCount: pane.state.srCount,
    drawings: (() => {
      const list = JSON.parse(dm.exportJSON()) as unknown[];
      pane.drawingsBySymbol.set(pane.state.symbol, list);
      return list;
    })(),
    drawingsBySymbol: Object.fromEntries(pane.drawingsBySymbol),
  });

  const savedDrawings = drawingsBySymbol.get(state.symbol);
  if (savedDrawings?.length) {
    try { dm.importJSON(savedDrawings); } catch { /* Ignore bad snapshot drawings. */ }
  }

  symbolSelect.onchange = () => { setPaneSymbol(pane, symbolSelect.value); setActivePane(pane); renderWatchlist(); };
  periodSelect.onchange = () => {
    pane.state.period = periodSelect.value === "custom"
      ? customPeriod(Number(customNum.value) || 5, customUnit.value as PeriodUnit)
      : periodFromId(periodSelect.value);
    refreshPaneHeader(pane, panes.indexOf(pane) + 1);
    void pane.applyData();
    setActivePane(pane);
  };
  applyBtn.onclick = () => {
    pane.state.period = customPeriod(Number(customNum.value) || 5, customUnit.value as PeriodUnit);
    refreshPaneHeader(pane, panes.indexOf(pane) + 1);
    void pane.applyData();
    setActivePane(pane);
  };
  closeBtn.onclick = () => destroyPane(pane);

  let pressed = false;
  window.addEventListener("pointerdown", () => { pressed = true; }, true);
  window.addEventListener("pointerup", () => { pressed = false; }, true);
  const afterRelease = (fn: () => void) => {
    if (!pressed) return fn();
    window.addEventListener("pointerup", () => setTimeout(fn), { once: true });
  };
  let commit: ((text: string) => void) | null = null;
  let cancel: (() => void) | null = null;
  const openEditor = (left: number, top: number, width: number, value: string, onCommit: (t: string) => void, onCancel: () => void) => {
    commit = (text) => { if (text !== value) onCommit(text); else onCancel(); };
    cancel = onCancel;
    const box = chartWrap.getBoundingClientRect();
    editor.style.left = `${Math.max(4, Math.min(left, box.width - 180))}px`;
    editor.style.top = `${Math.max(4, Math.min(top, box.height - 60))}px`;
    editor.style.width = `${Math.max(180, width)}px`;
    editor.value = value;
    editor.hidden = false;
    editor.focus();
    editor.select();
  };
  const closeEditor = (ok: boolean) => {
    if (editor.hidden) return;
    editor.hidden = true;
    const c = commit;
    const x = cancel;
    commit = cancel = null;
    if (ok) c?.(editor.value);
    else x?.();
  };
  editor.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); closeEditor(true); }
    else if (e.key === "Escape") { e.preventDefault(); closeEditor(false); }
  });
  editor.addEventListener("blur", () => closeEditor(true));
  const autoText = (): string | undefined => (window as unknown as { autoText?: string }).autoText;
  dm.on("textEdit", (d, p) => {
    const setText = (text: string) => { const cur = dm.get(d.id); if (cur && cur.text !== text) dm.update({ ...cur, text }); };
    const auto = autoText();
    if (auto != null) return setText(auto);
    afterRelease(() => openEditor(p.x + 8, p.y - 16, 0, d.text ?? "", setText, () => {}));
  });
  dm.on("tableEdit", (d, cell, box) => {
    const auto = autoText();
    if (auto != null) { dm.setTableCellText(d.id, cell, auto); dm.endTableEdit(); return; }
    const cells = (d.style as { tableCells?: string[][] }).tableCells;
    afterRelease(() => openEditor(box.left, box.top, box.width, cells?.[cell[0]]?.[cell[1]] ?? "", (text) => {
      dm.setTableCellText(d.id, cell, text);
      dm.endTableEdit();
    }, () => dm.endTableEdit()));
  });

  dm.on("change", () => { if (activePane === pane) refreshCount(); });
  dm.on("tool", () => { if (activePane === pane) { refreshRail(); refreshHint(); } });
  dm.on("selection", () => { refreshSelbar(pane); if (activePane === pane) refreshHint(); });
  dm.on("update", () => refreshSelbar(pane));
  dm.on("remove", () => refreshSelbar(pane));
  dm.on("visibility", () => { if (activePane === pane) refreshEye(); });

  root.addEventListener("pointerdown", () => setActivePane(pane));
  root.addEventListener("focusin", () => setActivePane(pane));
  chartWrap.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    setActivePane(pane);
    openContextMenu(e.clientX, e.clientY, pane);
  });

  panes.push(pane);
  refreshPaneHeader(pane, panes.length);
  void pane.applyData();
  setActivePane(pane);
  return pane;
}

function destroyPane(pane: Pane): void {
  pane.gapOverlay.destroy();
  pane.srLayer.destroy();
  pane.indicatorLayer.destroy();
  pane.dm.destroy();
  pane.chart.remove();
  pane.root.remove();
  const i = panes.indexOf(pane);
  if (i >= 0) panes.splice(i, 1);
  if (activePane === pane) {
    const next = panes[Math.max(0, i - 1)] ?? panes[0];
    if (next) setActivePane(next);
    else {
      activePane = null;
      Object.assign(window, { dm: undefined, chart: undefined, series: undefined, gapOverlay: undefined });
    }
  }
  refreshAllHeaders();
}

function buildSnapshot(): WorkspaceSnapshot {
  return {
    format: "lwcd-workbench",
    version: 2,
    savedAt: new Date().toISOString(),
    language: lang,
    panes: panes.map((p) => p.snapshot()),
    watchlist,
    dataSource,
    priceLine: showPriceLine,
  };
}

function restoreSnapshot(snapshot: WorkspaceSnapshot): void {
  while (panes.length) destroyPane(panes[panes.length - 1]);
  lang = snapshot.language === "en" ? "en" : "zh";
  localStorage.setItem("lwcd.lang", lang);
  watchlist = normalizeWatchlist(snapshot.watchlist);
  saveWatchlist(watchlist);
  dataSource = normalizeDataSource({
    provider: snapshot.dataSource?.provider,
    apiTemplate: snapshot.dataSource?.apiTemplate ?? "",
  });
  saveDataSource(dataSource);
  savePriceLine(snapshot.priceLine === true);
  for (const p of snapshot.panes.slice(0, 8)) createPane(p);
  if (!panes.length) createPane();
  applyLanguage();
  flash(t(lang, "imported", { name: "snapshot", n: panes.length }));
}

function refreshFullscreenBtn(): void {
  $("fullscreen").textContent = document.fullscreenElement ? t(lang, "exitFullscreen") : t(lang, "fullscreen");
}

function refreshKeyboardBtn(): void {
  const btn = $("keyboard-off");
  btn.textContent = t(lang, keyboardOff ? "keyboardOn" : "keyboardOff");
  btn.classList.toggle("active", keyboardOff);
}

function applyLanguage(): void {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = t(lang, "appTitle");
  for (const node of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    node.textContent = t(lang, node.dataset.i18n!);
  }
  for (const node of document.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    const text = t(lang, node.dataset.i18nTitle!);
    node.title = text;
    node.dataset.tip = text;
  }
  $<HTMLSelectElement>("language").value = lang;
  $("export").innerHTML = ICONS.download;
  $("import").innerHTML = ICONS.upload;
  $("new-pane").textContent = t(lang, "newPane");
  $("indicator-btn").textContent = t(lang, "indicators");
  $("dav-upload").textContent = t(lang, "save");
  $("dav-download").textContent = t(lang, "load");
  $("ind-apply").textContent = t(lang, "saveSettings");
  $("ind-reset").textContent = t(lang, "reset");
  $("ind-cancel").textContent = t(lang, "cancel");
  $("style-cancel").textContent = t(lang, "cancel");
  $("style-apply").textContent = t(lang, "saveSettings");
  $("data-apply").textContent = t(lang, "saveSettings");
  $("settings-close").textContent = t(lang, "settingsClose");
  $("workspace").dataset.empty = t(lang, "noPaneHint");
  $("side-toggle").textContent = sidebarCollapsed ? "›" : "«";
  for (const id of ["new-pane", "export", "import", "settings-btn", "indicator-btn", "fullscreen"]) {
    const node = $(id);
    node.dataset.tip = node.title || node.textContent || "";
  }
  for (const p of panes) {
    p.dm.setFormatLabel(makeLabelFormatter(lang));
    p.applySR();
  }
  $<HTMLInputElement>("symbol-search").placeholder = t(lang, "searchPlaceholder");
  refreshAllHeaders();
  renderSearchResults();
  buildRail();
  refreshRail();
  refreshHint();
  refreshCount();
  refreshAdjustHint();
  refreshFullscreenBtn();
  refreshKeyboardBtn();
  applyPriceLine();
  renderWatchlist();
  refreshMarketTabs();
}

let stylePane: Pane | null = null;

function hexColor(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#2962ff";
}

function openStyleDialog(pane: Pane): void {
  const ids = pane.dm.selection();
  if (!ids.length) { flash(t(lang, "selectFirst")); return; }
  stylePane = pane;
  const drawings = ids.map((id) => pane.dm.get(id)).filter((d): d is Drawing => !!d);
  if (!drawings.length) return;
  const first = effectiveStyle(drawings[0]);
  const hasChannel = drawings.some((d) => isChannelKind(d.kind));
  const hasMulti = drawings.some((d) => d.kind === "multi-channel");
  const root = $("style-fields");
  root.replaceChildren();
  root.dataset.channel = hasChannel ? "1" : "";
  root.dataset.multi = hasMulti ? "1" : "";

  const row = (labelKey: string): HTMLElement => {
    const r = el("label", "style-row");
    r.append(el("span", "", t(lang, labelKey)));
    root.append(r);
    return r;
  };
  const input = (type: string, id: string): HTMLInputElement => {
    const i = el("input");
    i.type = type;
    i.id = id;
    return i;
  };

  const color = input("color", "style-color");
  color.value = hexColor(first.color);
  row("styleColor").append(color);

  const line = el("select") as HTMLSelectElement;
  line.id = "style-line";
  for (const value of ["solid", "dashed", "dotted"] as const) {
    const option = el("option");
    option.value = value;
    option.textContent = t(lang, `line${value.charAt(0).toUpperCase()}${value.slice(1)}`);
    line.append(option);
  }
  line.value = first.lineStyle;
  row("styleLineStyle").append(line);

  const width = input("number", "style-width");
  width.min = "1"; width.max = "12"; width.step = "1";
  width.value = String(first.width);
  row("styleWidth").append(width);

  if (hasChannel) {
    const fill = input("checkbox", "style-fill");
    fill.checked = first.fillBackground;
    row("styleFill").append(fill);
    const bg = input("color", "style-bg");
    bg.value = hexColor(first.backgroundColor);
    row("styleBgColor").append(bg);
    const trans = input("range", "style-trans");
    trans.min = "0"; trans.max = "100"; trans.step = "5";
    trans.value = String(first.transparency);
    const value = el("span", "val", `${first.transparency}%`);
    trans.oninput = () => { value.textContent = `${trans.value}%`; };
    const transRow = row("styleTransparency");
    transRow.append(trans, value);
    if (hasMulti) {
      const channels = input("number", "style-channels");
      channels.min = "1"; channels.max = "50"; channels.step = "1";
      channels.value = String(first.channelCount);
      row("styleChannels").append(channels);
    }
  }
  $<HTMLDialogElement>("style-dialog").showModal();
}

function wireStyle(): void {
  const dialog = $<HTMLDialogElement>("style-dialog");
  $("style-cancel").onclick = () => dialog.close();
  $("style-apply").onclick = () => {
    if (!stylePane) return;
    const root = $("style-fields");
    const color = $<HTMLInputElement>("style-color");
    const line = $<HTMLSelectElement>("style-line");
    const width = $<HTMLInputElement>("style-width");
    const patch: StylePatch = {
      color: color.value,
      lineStyle: line.value as StylePatch["lineStyle"],
      width: Math.max(1, Math.min(12, Math.floor(Number(width.value) || 1))),
    };
    if (root.dataset.channel) {
      patch.fillBackground = $<HTMLInputElement>("style-fill").checked;
      patch.backgroundColor = $<HTMLInputElement>("style-bg").value;
      patch.transparency = Math.max(0, Math.min(100, Number($<HTMLInputElement>("style-trans").value) || 0));
      if (root.dataset.multi) {
        patch.channelCount = Math.max(1, Math.min(50, Math.floor(Number($<HTMLInputElement>("style-channels").value) || 2)));
      }
    }
    const changed = applyStyleToDrawings(stylePane.dm, stylePane.dm.selection(), patch);
    dialog.close();
    flash(t(lang, changed ? "styleApplied" : "styleLocked"));
  };
}

function wireIndicators(): void {
  const dialog = $<HTMLDialogElement>("indicator-dialog");
  const root = $("indicator-fields");
  let config: IndicatorConfig = defaultIndicators();

  const render = (cfg: IndicatorConfig): void => {
    config = normalizeIndicators(cfg);
    root.replaceChildren();
    for (const slot of ["main", "sub"] as const) {
      const section = el("div", "ind-section");
      section.append(el("h4", "", t(lang, slot === "main" ? "mainIndicators" : "subIndicators")));
      for (const meta of INDICATOR_META.filter((m) => m.slot === slot)) {
        const group = config[meta.key] as unknown as Record<string, unknown>;
        const row = el("div", "ind-row");
        const on = el("input");
        on.type = "checkbox";
        on.checked = group.enabled === true;
        on.dataset.key = meta.key;
        on.dataset.field = "enabled";
        row.append(on, el("span", "ind-name", t(lang, meta.nameKey)));
        for (const p of meta.params) {
          row.append(el("span", "ind-param", t(lang, p.labelKey)));
          const input = el("input");
          input.type = "number";
          input.min = String(p.min);
          input.max = String(p.max);
          input.step = p.float ? "0.01" : "1";
          input.value = String(group[p.key] ?? p.min);
          input.dataset.key = meta.key;
          input.dataset.param = p.key;
          row.append(input);
        }
        section.append(row);
        if (meta.special === "ma") {
          config.ma.lines.forEach((maLine, i) => {
            const r = el("div", "ind-row ma-row");
            const cb = el("input");
            cb.type = "checkbox";
            cb.checked = maLine.enabled;
            cb.dataset.maIndex = String(i);
            cb.dataset.maField = "enabled";
            r.append(cb, el("span", "ind-name", t(lang, "maNo", { i: i + 1 })));
            const period = el("input");
            period.type = "number";
            period.min = "2";
            period.max = "500";
            period.step = "1";
            period.value = String(maLine.period);
            period.dataset.maIndex = String(i);
            period.dataset.maField = "period";
            r.append(el("span", "ind-param", t(lang, "periodParam")), period);
            section.append(r);
          });
        }
      }
      root.append(section);
    }
  };

  const collect = (): IndicatorConfig => {
    const next = normalizeIndicators(config);
    for (const meta of INDICATOR_META) {
      const group = next[meta.key] as unknown as Record<string, unknown>;
      const on = root.querySelector<HTMLInputElement>(`input[data-key="${meta.key}"][data-field="enabled"]`);
      if (on) group.enabled = on.checked;
      for (const p of meta.params) {
        const input = root.querySelector<HTMLInputElement>(`input[data-key="${meta.key}"][data-param="${p.key}"]`);
        if (!input) continue;
        const n = Number(input.value);
        group[p.key] = Number.isFinite(n) ? (p.float ? Math.round(n * 100) / 100 : Math.floor(n)) : group[p.key];
      }
    }
    for (let i = 0; i < MAX_MA_LINES; i++) {
      const cb = root.querySelector<HTMLInputElement>(`input[data-ma-index="${i}"][data-ma-field="enabled"]`);
      const input = root.querySelector<HTMLInputElement>(`input[data-ma-index="${i}"][data-ma-field="period"]`);
      if (cb) next.ma.lines[i].enabled = cb.checked;
      if (input) next.ma.lines[i].period = Math.max(2, Math.min(500, Math.floor(Number(input.value) || 5)));
    }
    return normalizeIndicators(next);
  };

  $("indicator-btn").onclick = () => { render(activePane?.state.indicators ?? defaultIndicators()); dialog.showModal(); };
  $("ind-cancel").onclick = () => dialog.close();
  $("ind-reset").onclick = () => render(defaultIndicators());
  $("ind-apply").onclick = () => {
    if (!activePane) return;
    activePane.state.indicators = collect();
    activePane.applyIndicators();
    dialog.close();
  };
}

function wireDataSource(): void {
  const input = $<HTMLInputElement>("data-url");
  const select = $<HTMLSelectElement>("data-provider");
  select.value = dataSource.provider;
  $("data-apply").onclick = () => {
    dataSource = normalizeDataSource({ provider: select.value, apiTemplate: input.value.trim() });
    saveDataSource(dataSource);
    for (const p of panes) void p.applyData();
    renderSearchResults();
    const msg = dataSource.provider === "eastmoney"
      ? "dataSourceEastmoney"
      : dataSource.provider === "demo" ? "dataSourceDemo" : "dataSourceOK";
    flash(t(lang, msg));
  };
}

function wireShell(): void {
  // A click anywhere outside a chart (toolbar, side panel, dialog) dismisses
  // every stale selection toolbar, including ones left by another pane.
  document.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest(".chart") || target.closest(".selbar") || target.closest(".editor")) return;
    for (const pane of panes) if (pane.dm.selection().length) pane.dm.select([]);
  });

  $("version").textContent = `v${VERSION}`;
  $("github").setAttribute("href", "https://github.com/SteveKazer/lightweight-charts-drawing");
  $("github").innerHTML = `${ICONS.github} GitHub`;
  $("contact").setAttribute("href", "https://github.com/SteveKazer/lightweight-charts-drawing/issues");

  const settingsDialog = $<HTMLDialogElement>("settings-dialog");
  $("settings-btn").onclick = () => {
    $<HTMLInputElement>("data-url").value = dataSource.apiTemplate;
    $<HTMLSelectElement>("data-provider").value = dataSource.provider;
    const saved = loadWebDavConfig();
    $<HTMLInputElement>("dav-url").value = saved.url;
    $<HTMLInputElement>("dav-path").value = saved.path;
    $<HTMLInputElement>("dav-user").value = saved.user;
    $<HTMLInputElement>("dav-password").value = saved.password;
    settingsDialog.showModal();
  };
  $("settings-close").onclick = () => settingsDialog.close();

  $("keyboard-off").onclick = () => {
    const url = new URL(location.href);
    if (keyboardOff) url.searchParams.delete("keyboard");
    else url.searchParams.set("keyboard", "off");
    location.assign(url.toString());
  };
  refreshKeyboardBtn();

  // The channel count is asked when the multi-channel tool is selected, not
  // kept in the top bar.
  lwcd.setDefaultStyleOverride((kind) =>
    kind === "multi-channel"
      ? { ...lwcd.factoryStyleFor(kind), channelCount }
      : undefined,
  );

  $("new-pane").onclick = () => { const p = createPane(); flash(`${p.nameEl.textContent} · ${t(lang, "symbol")}: ${p.state.symbol}`); };
  const gapsToggle = $<HTMLInputElement>("gaps-on");
  const gapCountInput = $<HTMLInputElement>("gap-count");
  const applyGaps = () => {
    const count = Math.max(1, Math.min(3, Number(gapCountInput.value) || 3));
    gapCountInput.value = String(count);
    for (const p of panes) { p.state.gapsOn = gapsToggle.checked; p.state.gapCount = count; p.applyGaps(); }
  };
  gapsToggle.onchange = applyGaps;
  gapCountInput.onchange = applyGaps;

  const srToggle = $<HTMLInputElement>("sr-on");
  const srCountInput = $<HTMLInputElement>("sr-count");
  const applySR = () => {
    const count = Math.max(1, Math.min(3, Number(srCountInput.value) || 3));
    srCountInput.value = String(count);
    for (const p of panes) { p.state.srOn = srToggle.checked; p.state.srCount = count; p.applySR(); }
  };
  srToggle.onchange = applySR;
  srCountInput.onchange = applySR;

  const invertBtn = $("invert");
  invertBtn.onclick = () => {
    if (!panes.length) return;
    const next = !panes[0].state.invert;
    invertBtn.classList.toggle("active", next);
    for (const p of panes) { p.state.invert = next; p.applyInvert(); }
  };

  $("price-line").onclick = () => {
    savePriceLine(!showPriceLine);
    applyPriceLine();
  };

  $<HTMLSelectElement>("adjust-select").onchange = (e) => {
    if (!activePane) return;
    activePane.state.adjust = (e.target as HTMLSelectElement).value as AdjustMode;
    refreshAdjustHint();
    void activePane.applyData();
  };

  $("fullscreen").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      flash(t(lang, "fullscreenFail"));
    }
  };
  document.addEventListener("fullscreenchange", refreshFullscreenBtn);

  $<HTMLSelectElement>("language").onchange = (e) => {
    lang = (e.target as HTMLSelectElement).value === "en" ? "en" : "zh";
    localStorage.setItem("lwcd.lang", lang);
    applyLanguage();
  };

  const workspaceFile = $<HTMLInputElement>("workspaceFile");
  $("export").onclick = () => {
    const name = `kline-workbench-${new Date().toISOString().slice(0, 10)}.json`;
    downloadSnapshot(buildSnapshot(), name);
    flash(t(lang, "exported", { n: panes.length, name }));
  };
  $("import").onclick = () => workspaceFile.click();
  workspaceFile.onchange = async () => {
    const file = workspaceFile.files?.[0];
    workspaceFile.value = "";
    if (!file) return;
    try { restoreSnapshot(parseSnapshot(JSON.parse(await file.text()))); }
    catch (err) { flash(t(lang, "importFailed", { name: file.name, msg: (err as Error).message })); }
  };

  $("add-group").onclick = () => {
    const name = window.prompt(t(lang, "newGroupPrompt"))?.trim();
    if (!name) return;
    watchlist.groups.push({ id: newId("g"), name, symbols: [] });
    saveWatchlist(watchlist);
    renderWatchlist();
  };

  const main = $("main");
  const sidebar = $("sidebar");
  const edge = $("sidebar-edge");
  const peek = (on: boolean) => main.classList.toggle("side-peek", on);
  $("side-toggle").onclick = () => {
    sidebarCollapsed = !sidebarCollapsed;
    main.classList.toggle("side-collapsed", sidebarCollapsed);
    peek(false);
    $("side-toggle").textContent = sidebarCollapsed ? "›" : "«";
  };
  const endPeek = () => {
    if (!sidebarCollapsed) return;
    clearTimeout(peekTimer);
    peekTimer = window.setTimeout(() => peek(false), 180);
  };
  edge.addEventListener("pointerenter", () => { clearTimeout(peekTimer); peek(true); });
  edge.addEventListener("pointerleave", endPeek);
  sidebar.addEventListener("pointerenter", () => { if (sidebarCollapsed) { clearTimeout(peekTimer); peek(true); } });
  sidebar.addEventListener("pointerleave", endPeek);

  document.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (!contextMenu.hidden && !contextMenu.contains(target)) hideContextMenu();
    if (flyout.hidden) return;
    if (!flyout.contains(target) && !openBtn?.contains(target)) closeFlyout();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeFlyout();
    hideContextMenu();
    closeGroupPicker();
    searchOpen = false;
    $("search-results").hidden = true;
  });
  railHover();
  wireSymbolSearch();
  wireWebDav();
  wireIndicators();
  wireStyle();
  wireDataSource();
  applyPriceLine();
}

function railHover(): void {
  $("rail").addEventListener("pointerover", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (b) showTooltip(b, b.dataset.tip ?? "");
  });
  $("rail").addEventListener("pointerout", hideTooltip);
  flyout.addEventListener("pointerover", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (b) showTooltip(b, b.dataset.tip ?? "");
  });
  flyout.addEventListener("pointerout", hideTooltip);
  $("top").addEventListener("pointerover", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    if (b) showTooltip(b, b.dataset.tip ?? "");
  });
  $("top").addEventListener("pointerout", hideTooltip);
}

function wireWebDav(): void {
  const url = $<HTMLInputElement>("dav-url");
  const path = $<HTMLInputElement>("dav-path");
  const user = $<HTMLInputElement>("dav-user");
  const password = $<HTMLInputElement>("dav-password");
  const config = () => ({ url: url.value.trim(), path: path.value.trim(), user: user.value, password: password.value });

  $("dav-upload").onclick = async () => {
    const cfg = config();
    saveWebDavConfig(cfg);
    try { await webDavPut(cfg, buildSnapshot()); $<HTMLDialogElement>("settings-dialog").close(); flash(t(lang, "webdavSaved")); }
    catch (err) { flash(t(lang, "webdavFailed", { msg: (err as Error).message })); }
  };
  $("dav-download").onclick = async () => {
    const cfg = config();
    if (!cfg.url || !cfg.path) { flash(t(lang, "webdavMissing")); return; }
    saveWebDavConfig(cfg);
    try { restoreSnapshot(await webDavGet(cfg)); $<HTMLDialogElement>("settings-dialog").close(); flash(t(lang, "webdavLoaded")); }
    catch (err) { flash(t(lang, "webdavFailed", { msg: (err as Error).message })); }
  };
}

async function main(): Promise<void> {
  const savedLang = localStorage.getItem("lwcd.lang");
  if (savedLang === "zh" || savedLang === "en") lang = savedLang;
  watchlist = loadWatchlist();
  const csv = await (await fetch(`${import.meta.env.BASE_URL}SPY.csv`)).text();
  rawRows = parseRawCsv(csv);
  wireShell();
  createPane();
  applyLanguage();
  Object.assign(window, {
    __wb: {
      panes,
      getWatchlist: () => watchlist,
      getDataSource: () => dataSource,
      getRecent: () => recentSymbols,
      getLabelFormatter: () => makeLabelFormatter(lang),
    },
  });
}

void main();
