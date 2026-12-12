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
import { CandlestickSeries, createChart, CrosshairMode, type ChartOptions, type DeepPartial, type IChartApi, type ISeriesApi } from "lightweight-charts";
import * as lwcd from "../src";
import { DrawingManager, isAnchorable, VERSION, type Drawing, type DrawingKind, type DrawingStyle, type MagnetMode, type NewDrawing } from "../src";
import { ICONS } from "./icons";
import { toolShape } from "./tool-shapes";
import { TOOL_GROUPS, type ToolEntry } from "./tool-groups";
import {
  ADJUST_MODES, customPeriod, periodFromId, PRESET_PERIODS,
  type AdjustMode, type Candle, type PeriodSpec, type PeriodUnit,
} from "./data";
import { groupName, placementText, sectionName, systemLang, t, toolName, type Lang } from "./i18n";
import { GapOverlay } from "./gaps";
import {
  loadCandlesWithSource, loadDataSource, loadQuotes, normalizeDataSource, resetEastmoneyCircuit, saveDataSource,
  type DataSourceConfig, type DataSourceProvider,
} from "./provider";
import { AKSHARE_DEFAULT_BASE, probeAkshare } from "./akshare";
import { resolveEastmoneySymbol, searchEastmoney, type Quote } from "./eastmoney";
import {
  INDICATOR_META, MAX_MA_LINES,
  defaultIndicators, IndicatorLayer, normalizeIndicators, type IndicatorConfig,
} from "./indicators";
import { applyStyleToDrawings, effectiveStyle, isChannelKind, type StylePatch } from "./drawing-style";
import { askConfirm, askText } from "./dialog";
import { makeLabelFormatter } from "./labels";
import {
  coversGrain, grainCandles, resolvePivotGrain, SupportResistanceLayer,
  type PivotGrain,
} from "./support-resistance";
import { PriceTagLayer, hidesPriceAxisLabel } from "./price-tags";
import { isDesktopShell } from "./net";
import {
  INDEX_GROUP_ID, addGroup, addToGroup, defaultWatchlist, isFavorite,
  loadWatchlist, normalizeWatchlist, removeFromGroup, removeGroup, renameGroup,
  saveWatchlist, toggleFavorite, type WatchGroup, type Watchlist,
} from "./watchlist";
import {
  coreSymbols, displayCode, loadRecent, rememberSymbol, rememberSymbols,
  searchSymbols, symbolInfo, symbolName, type SymbolInfo,
} from "./symbols";
import {
  clearLocalWorkspace, downloadSnapshot, loadLocalWorkspace, loadWebDavConfig, parseSnapshot,
  saveLocalWorkspace, saveWebDavConfig, webDavGet, webDavPut, webDavTest,
  type PaneSnapshot, type WebDavConfig, type WorkbenchSettings, type WorkspaceSnapshot,
} from "./storage";
import { klineStoreKey, loadKline, mergeCandles, saveKline } from "./kline-store";
import { candlesToCsv, parseCandleFile, parseCandleGrid } from "./kline-io";
import { matchWatchRows, parseWatchGrid, parseWatchTable, type WatchRow } from "./watchlist-io";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

const PIVOT_DAY = periodFromId("1d");

/** Pivot-grain candles already fetched, keyed like the kline store. */
const pivotBarCache = new Map<string, Candle[]>();

type PaneState = {
  symbol: string;
  period: PeriodSpec;
  invert: boolean;
  gapsOn: boolean;
  gapCount: number;
  adjust: AdjustMode;
  indicators: IndicatorConfig;
  srOn: boolean;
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
  priceTags: PriceTagLayer;
  state: PaneState;
  drawingsBySymbol: Map<string, unknown[]>;
  candles: Candle[];
  /** Daily candles the pivot grain is grouped from, and the grain itself. */
  srBasis: Candle[];
  srGrain: PivotGrain;
  /** The symbol switcher: a button + searchable dropdown panel (品种多了上方有搜索框). */
  symbolSelect: HTMLButtonElement;
  symbolPanel: HTMLElement;
  symbolSearch: HTMLInputElement;
  symbolList: HTMLElement;
  periodBar: HTMLElement;
  customWrap: HTMLElement;
  customToggle: HTMLButtonElement;
  customNum: HTMLInputElement;
  customUnit: HTMLSelectElement;
  applyBtn: HTMLButtonElement;
  chartNameEl: HTMLElement;
  chartStar: HTMLButtonElement;
  ohlcEl: HTMLElement;
  indbar: HTMLElement;
  legendEl: HTMLElement;
  selbar: HTMLElement;
  editor: HTMLTextAreaElement;
  applyData: () => Promise<void>;
  applyInvert: () => void;
  applyGaps: () => void;
  applyIndicators: () => void;
  applyOhlc: (time?: unknown) => void;
  applySR: () => void;
  refreshIndBar: () => void;
  loadSrBasis: () => Promise<void>;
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

const PREFS_KEY = "lwcd.prefs";

type ThemeMode = "system" | "light" | "dark";

type Prefs = {
  /** Drawing keyboard shortcuts (Escape / Delete / Backspace). */
  keyboard: boolean;
  /** Keep one set of drawings for every period of a symbol. */
  periodSync: boolean;
  sidebarCollapsed: boolean;
  /** Watchlist groups the user folded away. */
  collapsedGroups: string[];
  /** 浅色 / 深色 / 跟随系统. */
  theme: ThemeMode;
  /** Hover tooltips on the rail / toolbar. */
  tooltips: boolean;
  /** Check GitHub for a newer desktop release on launch. Default off. */
  autoUpdate: boolean;
};

function loadPrefs(): Prefs {
  const fallback: Prefs = {
    keyboard: true, periodSync: false, sidebarCollapsed: false,
    collapsedGroups: [], theme: "dark", tooltips: true, autoUpdate: false,
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      keyboard: typeof parsed.keyboard === "boolean" ? parsed.keyboard : true,
      periodSync: parsed.periodSync === true,
      sidebarCollapsed: parsed.sidebarCollapsed === true,
      collapsedGroups: Array.isArray(parsed.collapsedGroups)
        ? parsed.collapsedGroups.filter((id): id is string => typeof id === "string")
        : [],
      // Dark is the default face of the app. Snapshots saved before this
      // default existed recorded "system", which resolved to a light window on
      // most desktops; those read as dark too — anyone who actually wants
      // 跟随系统 picks it again and it is kept from then on.
      theme: parsed.theme === "light" ? "light" : "dark",
      tooltips: parsed.tooltips !== false,
      autoUpdate: parsed.autoUpdate === true,
    };
  } catch {
    return fallback;
  }
}

let lang: Lang = systemLang();
let prefs: Prefs = loadPrefs();
// Old link (?keyboard=off) still turns the shortcuts off for this session.
if (new URLSearchParams(location.search).get("keyboard") === "off") prefs.keyboard = false;
let activePane: Pane | null = null;
const panes: Pane[] = [];
let watchlist: Watchlist = defaultWatchlist();
let recentSymbols: string[] = loadRecent();
let dataSource: DataSourceConfig = loadDataSource();
let saveTimer = 0;
let restoring = false;
/** Set while a reset is wiping storage: the unload save must not resurrect it. */
let resetting = false;
/** Set by wireShell: opens the settings dialog on a given tab (also used by #settings). */
let openSettings: ((pane?: string) => void) | null = null;
/** Set by wireIndicators: opens the indicator parameter dialog for the active pane. */
let openIndicatorDialog: (() => void) | null = null;

let magnetMode: Exclude<MagnetMode, "off"> = "weak";
let magnetOn = false;
let keep = false;
let channelCount = 2;
/** Default 支撑压力 state for new panes (was the header checkbox; the toggle
 *  now lives on the bottom indicator bar of every pane). */
let defaultSrOn = true;
let sidebarCollapsed = prefs.sidebarCollapsed;
let peekTimer = 0;
/** Last press position, so prompts can open next to the button that asked. */
const lastPointer = { x: 0, y: 0 };
let searchOpen = false;

let note = "";
let noteTimer = 0;
let cursorBtn: HTMLButtonElement;
let magnetBtn: HTMLButtonElement;
let keepBtn: HTMLButtonElement;
let eyeBtn: HTMLButtonElement;
let syncBtn: HTMLButtonElement;
let groupBtns = new Map<string, HTMLElement>();

const flyout = $("flyout");
const contextMenu = $("context-menu");
const tooltip = $("tooltip");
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

function savePrefs(): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* Preference is optional. */ }
}

/** Debounced autosave: a reload or a restart brings the whole workspace back. */
function scheduleSave(): void {
  if (restoring || resetting) return;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (restoring || resetting) return;
    saveLocalWorkspace(buildSnapshot());
    autoSyncDav();
  }, 350);
}

function saveNow(): void {
  if (restoring || resetting) return;
  window.clearTimeout(saveTimer);
  saveLocalWorkspace(buildSnapshot());
  autoSyncDav();
}

/* ── WebDAV auto sync ─────────────────────────────────────────────────────────
 * Off by default: the toggle in the settings only pushes the workspace to the
 * user's own drive after changes, and says when it last succeeded. A failed
 * push never blocks the local save. */
let davSyncTimer = 0;
let davSyncRunning = false;

function autoSyncDav(): void {
  const cfg = loadWebDavConfig();
  if (!cfg.auto || !cfg.url.trim() || !cfg.path.trim()) return;
  window.clearTimeout(davSyncTimer);
  davSyncTimer = window.setTimeout(() => {
    if (davSyncRunning) return;
    davSyncRunning = true;
    webDavPut(cfg, buildSnapshot())
      .then(() => {
        davSyncRunning = false;
        const box = $("dav-sync-status");
        if (box) {
          box.hidden = false;
          box.className = "dav-status ok";
          box.textContent = t(lang, "webdavAutoSynced", {
            time: new Date().toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-US"),
          });
        }
      })
      .catch((err) => {
        davSyncRunning = false;
        flash(t(lang, "webdavAutoSyncFailed", { msg: (err as Error).message }));
      });
  }, 2500);
}

function adjustName(mode: AdjustMode): string {
  return t(lang, `adjust${mode.charAt(0).toUpperCase()}${mode.slice(1)}`);
}

/* ── Last good candles ───────────────────────────────────────────────────────
 * The free quote API drops connections now and then. Keeping the last answer
 * per symbol / period means a failed request shows the previous chart (with a
 * note in the status bar) instead of an empty pane or a raw "Failed to fetch". */

/**
 * Full-history K-line persistence lives in `kline-store.ts` (K线单独保存 under
 * `lwcd.klines.v1`, one entry per symbol/period/adjust). Every successful load
 * is merged into the store: freshly fetched bars win on overlap, bars older
 * than the fetch window survive, so a source answering with a short table
 * (Tencent caps at 640 daily bars) or a dead CDN can no longer shrink the
 * chart and orphan the drawings anchored to old times.
 */

/** A raw browser network failure is not something a user can act on. */
function friendlyDataError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(message)) {
    return t(lang, "networkError");
  }
  return message;
}

function refreshAdjustHint(): void {
  const select = $<HTMLSelectElement>("adjust-select");
  select.value = activePane?.state.adjust ?? "none";
  select.dataset.tip = t(lang, `adjust${select.value.charAt(0).toUpperCase()}${select.value.slice(1)}Tip`);
  $("hint-extra").textContent = t(lang, "adjustHint", { name: adjustName(select.value as AdjustMode) });
}

function showTooltip(target: HTMLElement, text: string): void {
  // 外观 → 关闭悬浮提示: no popup at all, not an empty one.
  if (!text || !prefs.tooltips) return;
  tooltip.innerHTML = text;
  tooltip.hidden = false;
  const r = target.getBoundingClientRect();
  const w = tooltip.offsetWidth;
  const h = tooltip.offsetHeight;
  tooltip.style.left = `${Math.max(8, Math.min(r.right + 8, window.innerWidth - w - 8))}px`;
  tooltip.style.top = `${Math.max(8, Math.min(r.top, window.innerHeight - h - 8))}px`;
}

function hideTooltip(): void { tooltip.hidden = true; }

/* ── Appearance: 浅色 / 深色 / 跟随系统 ──────────────────────────────────── */

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** Chart canvas colours come from the same CSS variables as the chrome, so a
 *  theme switch repaints the axes, grid and crosshair too. */
function chartTheme(): DeepPartial<ChartOptions> {
  const grid = cssVar("--chart-grid", "#1f1f1f");
  const border = cssVar("--chart-border", "#2e2e2e");
  return {
    layout: {
      background: { color: cssVar("--chart-bg", "#0f0f0f") },
      textColor: cssVar("--chart-text", "#dbdbdb"),
      fontFamily: getComputedStyle(document.body).fontFamily,
      attributionLogo: false,
    },
    grid: { vertLines: { color: grid }, horzLines: { color: grid } },
    rightPriceScale: { borderColor: border },
    timeScale: { borderColor: border },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: cssVar("--crosshair", "#9598a1"), labelBackgroundColor: cssVar("--crosshair-label", "#363a45") },
      horzLine: { color: cssVar("--crosshair", "#9598a1"), labelBackgroundColor: cssVar("--crosshair-label", "#363a45") },
    },
  };
}

function resolvedTheme(): "light" | "dark" {
  if (prefs.theme === "light" || prefs.theme === "dark") return prefs.theme;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

/** Paint the whole workbench: chrome (CSS variables via data-theme) and every
 *  chart already on screen. */
function applyTheme(): void {
  document.documentElement.dataset.theme = resolvedTheme();
  const theme = chartTheme();
  const border = cssVar("--chart-border", "#2e2e2e");
  for (const pane of panes) {
    pane.chart.applyOptions({
      layout: theme.layout,
      grid: theme.grid,
      crosshair: theme.crosshair,
      rightPriceScale: { ...theme.rightPriceScale, invertScale: pane.state.invert, borderColor: border },
      timeScale: { ...theme.timeScale, borderColor: border },
    });
    pane.applyGaps();
    pane.priceTags.refresh();
  }
}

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

function flyItem(
  labelText: string,
  hintText: string,
  tip: string,
  onClick: () => void,
  active = false,
  shape = "",
): HTMLButtonElement {
  const b = el("button", `fly-item${active ? " active" : ""}`);
  b.append(el("span", "", labelText));
  if (shape) b.insertAdjacentHTML("beforeend", `<span class="fly-shape">${shape}</span>`);
  if (hintText) b.append(el("span", "hint", hintText));
  b.dataset.tip = tip;
  b.onclick = () => { closeFlyout(); onClick(); };
  return b;
}

function hideContextMenu(): void { contextMenu.hidden = true; }

function hideWatchMenu(): void {
  const menu = document.getElementById("watch-menu");
  if (menu) menu.hidden = true;
}

/** Sidebar row menu: move the symbol to another group, star it, or drop it. */
function openWatchMenu(x: number, y: number, group: WatchGroup, symbol: string): void {
  const menu = $("watch-menu");
  menu.replaceChildren();
  const title = el("div", "menu-title");
  title.append(el("b", "", symbolName(symbol, lang)), document.createTextNode(`  ${displayCode(symbol)}`));
  menu.append(title);

  // One "move" row with a hover submenu: the group list can grow long, so the
  // submenu scrolls instead of stretching the menu itself.
  const targets = watchlist.groups.filter((target) =>
    target.id !== group.id && !(target.id === INDEX_GROUP_ID && isFavorite(watchlist, symbol)));
  if (targets.length) {
    const move = el("button", "fly-item has-sub");
    move.append(el("span", "", t(lang, "watchMenuMoveTo")), el("span", "submenu-arrow", "▸"));
    const sub = el("div", "menu-sub");
    for (const target of targets) {
      const item = el("button", "fly-item sub-item");
      item.append(el("span", "", groupTitle(target)));
      item.onclick = () => {
        hideWatchMenu();
        if (addToGroup(watchlist, target.id, symbol)) {
          flash(t(lang, "addedToGroupShort", { name: groupTitle(target) }));
        } else {
          flash(t(lang, "alreadyInGroup", { name: groupTitle(target) }));
        }
        renderWatchlist();
        refreshAllHeaders();
        refreshQuotes();
        scheduleSave();
      };
      sub.append(item);
    }
    move.append(sub);
    // Show on hover, clamp the panel inside the viewport and flip it left when
    // the menu hugs the right edge of the screen. The panel is positioned
    // relative to the ROW (its `position: relative` offset parent), so compute
    // viewport targets and convert them into row-relative coordinates — doing
    // the math in menu coordinates put the panel half a screen above the row.
    // Visibility stays owned by the `sub-open` class (added on enter, removed
    // on leave); this handler only measures and positions while the panel is
    // briefly invisible.
    move.addEventListener("mouseenter", () => {
      move.classList.add("sub-open");
      sub.style.visibility = "hidden";
      const rowRect = move.getBoundingClientRect();
      const subW = sub.offsetWidth;
      const subH = Math.min(sub.scrollHeight, sub.clientHeight);
      let viewTop = rowRect.top;
      if (viewTop + subH > window.innerHeight - 8) viewTop = Math.max(8, window.innerHeight - 8 - subH);
      sub.style.top = `${viewTop - rowRect.top}px`;
      const fitsRight = rowRect.right + subW <= window.innerWidth - 8;
      sub.style.left = fitsRight ? `${rowRect.width}px` : `${-subW}px`;
      sub.style.visibility = "";
    });
    move.addEventListener("mouseleave", () => { move.classList.remove("sub-open"); });
    menu.append(move);
  }

  const fav = isFavorite(watchlist, symbol);
  menu.append(flyItem(t(lang, fav ? "watchMenuUnstar" : "watchMenuStar"), "", "", () => {
    hideWatchMenu();
    toggleFavorite(watchlist, symbol);
    renderWatchlist();
    refreshAllHeaders();
    scheduleSave();
  }));

  menu.append(el("div", "menu-sep"));
  const del = flyItem(t(lang, "watchMenuRemove", { name: groupTitle(group) }), "", "", () => {
    hideWatchMenu();
    removeFromGroup(watchlist, group.id, symbol);
    renderWatchlist();
    refreshAllHeaders();
    scheduleSave();
  });
  del.classList.add("danger");
  menu.append(del);

  menu.hidden = false;
  menu.style.left = `${Math.min(x, window.innerWidth - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - menu.offsetHeight - 8)}px`;
}

function openContextMenu(x: number, y: number, pane: Pane): void {
  contextMenu.hidden = true;
  const ids = pane.dm.selection();
  // Nothing is selected: there is no drawing to act on, so no menu either.
  if (!ids.length) { hideContextMenu(); return; }
  contextMenu.replaceChildren();
  {
    // Style editing lives on the selection bar (the pencil); the context menu
    // only carries the two actions that need the pointer's position.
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
    const del = flyItem(t(lang, "remove"), "Del", t(lang, "remove"), () => {
      for (const id of ids) {
        const d = pane.dm.get(id);
        if (d && !d.locked) pane.dm.remove(id);
      }
      hideContextMenu();
    });
    del.classList.add("danger");
    contextMenu.append(del);
  }
  contextMenu.hidden = false;
  contextMenu.style.left = `${Math.min(x, window.innerWidth - contextMenu.offsetWidth - 8)}px`;
  contextMenu.style.top = `${Math.min(y, window.innerHeight - contextMenu.offsetHeight - 8)}px`;
}

function setActivePane(pane: Pane): void {
  if (activePane === pane) { refreshAdjustHint(); return; }
  // Only the active pane may keep a selection: another pane's toolbar would
  // otherwise linger above the chart the user is now looking at.
  for (const other of panes) if (other !== pane && other.dm.selection().length) other.dm.select([]);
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
  const out: string[] = coreSymbols().map((s) => s.code);
  for (const g of watchlist.groups) for (const s of g.symbols) if (!out.includes(s)) out.push(s);
  for (const s of recentSymbols) if (!out.includes(s)) out.push(s);
  for (const p of panes) if (!out.includes(p.state.symbol)) out.push(p.state.symbol);
  return out;
}

/** Picker label: 东财 style "名称 (代码)"; a bare code when no name is known yet. */
function symbolLabel(symbol: string): string {
  const name = symbolName(symbol, lang);
  const code = displayCode(symbol);
  return name === code ? code : `${name} (${code})`;
}

function refreshSymbolOptions(pane: Pane): void {
  pane.symbolSelect.textContent = symbolLabel(pane.state.symbol);
  pane.symbolSelect.title = symbolLabel(pane.state.symbol);
  if (!pane.symbolPanel.hidden) renderSymbolList(pane);
}

/** The dropdown rows: every known symbol, narrowed by the search box. */
function renderSymbolList(pane: Pane): void {
  const query = pane.symbolSearch.value.trim().toLowerCase();
  const hits = allSymbols().filter((s) => {
    if (!query) return true;
    return displayCode(s).toLowerCase().includes(query) || symbolName(s, lang).toLowerCase().includes(query);
  });
  pane.symbolList.replaceChildren(...hits.map((s) => {
    const row = el("button", `symbol-item${s === pane.state.symbol ? " active" : ""}`);
    row.type = "button";
    row.append(el("span", "code", displayCode(s)), el("span", "name", symbolName(s, lang)));
    row.title = symbolLabel(s);
    row.onclick = () => {
      closeSymbolPanel(pane);
      setActivePane(pane);
      setPaneSymbol(pane, s);
      renderWatchlist();
    };
    return row;
  }));
  if (!hits.length) pane.symbolList.append(el("div", "symbol-empty", t(lang, "symbolNoMatch")));
}

function closeSymbolPanel(pane: Pane): void {
  pane.symbolPanel.hidden = true;
}

function toggleSymbolPanel(pane: Pane): void {
  const show = pane.symbolPanel.hidden;
  for (const other of panes) closeSymbolPanel(other);
  pane.symbolPanel.hidden = !show;
  if (show) {
    pane.symbolSearch.value = "";
    renderSymbolList(pane);
    pane.symbolSearch.focus();
  }
}

/** The full symbol name and the favorite toggle live at the chart's top-right. */
function refreshChartMeta(pane: Pane): void {
  const name = symbolName(pane.state.symbol, lang);
  const full = displayCode(pane.state.symbol) === name ? name : `${name} (${displayCode(pane.state.symbol)})`;
  pane.chartNameEl.textContent = full;
  pane.chartNameEl.title = full;
  // A restored pane may only carry a code: look the name up in the background.
  ensureName(pane.state.symbol);
  const fav = isFavorite(watchlist, pane.state.symbol);
  pane.chartStar.textContent = fav ? "★" : "☆";
  pane.chartStar.classList.toggle("on", fav);
  pane.chartStar.title = t(lang, fav ? "titleUnfavorite" : "titleFavorite");
}

function refreshPaneHeader(pane: Pane, index = 1): void {
  pane.root.dataset.pane = String(index);
  refreshChartMeta(pane);
  // The period strip sits in the pane header, right of the symbol switcher
  // (东财 style: every preset is a click, no dropdown round trip). 自定义
  // toggles the custom input row at the strip's end.
  pane.periodBar.replaceChildren(
    ...PRESET_PERIODS.map((p) => {
      const b = el("button", `pbtn${p.id === pane.state.period.id ? " active" : ""}`, periodLabel(lang, p));
      b.type = "button";
      b.title = periodLabel(lang, p);
      b.onclick = () => setPanePeriod(pane, periodFromId(p.id));
      return b;
    }),
    pane.customToggle,
  );
  pane.customToggle.textContent = t(lang, "customPeriodBtn");
  pane.customToggle.title = t(lang, "customPeriodTitle");
  pane.customToggle.classList.toggle("active", pane.customWrap.classList.contains("show"));
  pane.customToggle.onclick = () => {
    const show = !pane.customWrap.classList.contains("show");
    pane.customWrap.classList.toggle("show", show);
    pane.customToggle.classList.toggle("active", show);
    if (show) pane.customNum.focus();
  };
  pane.periodBar.append(pane.customWrap);
  const preset = PRESET_PERIODS.some((p) => p.id === pane.state.period.id);
  // On a custom period the input row stays open; otherwise it only shows when
  // the 自定义 toggle asked for it.
  pane.customWrap.classList.toggle("show", !preset || pane.customWrap.classList.contains("show"));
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

  const arm = async (kind: string): Promise<void> => {
    closeFlyout();
    if (!activePane) return;
    if (kind === "multi-channel") {
      const raw = await askText({
        title: t(lang, "channelPrompt"),
        value: String(channelCount),
        ok: t(lang, "ok"),
        cancel: t(lang, "cancel"),
        at: { ...lastPointer },
      });
      if (raw == null || raw === "") return;
      const n = Math.floor(Number(raw));
      if (!Number.isFinite(n)) return;
      channelCount = Math.max(1, Math.min(50, n));
      if (!activePane) return;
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
          // The click count is the part the user asked to see again: keep it
          // bold at the front of the right-hand hover tooltip.
          const tip = `${name} · <b>${placementText(lang, tool.placement)}</b> · ${t(lang, "clickHint")}`;
          // The row's right-hand slot shows what the tool draws; the click
          // count it used to print lives in the tooltip and the status bar.
          f.append(flyItem(name, "", tip, () => arm(tool.kind), activePane?.dm.tool() === tool.kind, toolShape(tool.kind)));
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
      if (n) { activePane?.dm.clear(); scheduleSave(); }
    }));
  });

  // 连续划线 sits between 删除 and 周期同步: draw line after line without
  // re-picking the tool.
  keepBtn = railBtn(ICONS.keep, t(lang, "keepDrawing"), t(lang, "keepDrawing"));
  keepBtn.classList.toggle("active", keep);
  keepBtn.onclick = () => {
    closeFlyout();
    keep = !keep;
    for (const p of panes) p.dm.setStayInDrawingMode(keep);
    keepBtn.classList.toggle("active", keep);
    flash(t(lang, keep ? "keepOn" : "keepOff"));
  };

  // Period sync sits right under the delete button: off by default, so every
  // period keeps its own lines; on, one set of lines is shared by the symbol.
  syncBtn = railBtn(ICONS.sync, t(lang, "periodSync"), t(lang, "titlePeriodSync"));
  syncBtn.onclick = () => { closeFlyout(); setPeriodSync(!prefs.periodSync); };
  refreshSync();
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
  refreshSync();
}

function refreshSync(): void {
  if (!syncBtn) return;
  syncBtn.classList.toggle("active", prefs.periodSync);
  syncBtn.title = `${t(lang, "periodSync")}: ${t(lang, prefs.periodSync ? "syncOn" : "syncOff")}`;
  syncBtn.dataset.tip = t(lang, "titlePeriodSync");
}

function refreshEye(): void {
  if (!eyeBtn) return;
  const on = activePane?.dm.drawingsVisible() ?? true;
  eyeBtn.firstElementChild!.outerHTML = on ? ICONS.eye : ICONS.eyeOff;
  eyeBtn.classList.toggle("active", !on);
  eyeBtn.title = on ? t(lang, "hideDrawings") : t(lang, "show");
  eyeBtn.dataset.tip = eyeBtn.title;
}

function refreshSelbar(pane: Pane): void {
  const { selbar, dm } = pane;
  // The toolbar has exactly one source of truth: the line's selected state.
  // Hidden or removed lines cannot keep it alive.
  const ds = dm.selection().map((id) => dm.get(id)).filter((d): d is Drawing => !!d && !d.hidden);
  if (ds.length !== dm.selection().length) {
    dm.select(ds.map((d) => d.id));
    return;
  }
  if (!ds.length) {
    selbar.hidden = true;
    selbar.replaceChildren();
    return;
  }
  selbar.hidden = false;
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

/** Drawings belong to one symbol (and period, unless 周期同步 is on): park the
 *  current bucket and restore the one saved for what is being opened. */
function setPaneSymbol(pane: Pane, symbol: string): void {
  if (symbol === pane.state.symbol) return;
  parkDrawings(pane);
  pane.state.symbol = symbol;
  loadDrawings(pane);
  refreshSymbolOptions(pane);
  void pane.applyData();
  refreshPaneHeader(pane, panes.indexOf(pane) + 1);
  refreshCount();
  scheduleSave();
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
  const star = el("button", `${["fav-star", cls].filter(Boolean).join(" ")}${fav ? " on" : ""}`, fav ? "★" : "☆");
  star.title = t(lang, fav ? "titleUnfavorite" : "titleFavorite");
  star.onclick = (e) => {
    e.stopPropagation();
    toggleFavorite(watchlist, symbol);
    renderWatchlist();
    renderSearchResults();
    refreshAllHeaders();
    refreshQuotes();
    scheduleSave();
  };
  return star;
}

function groupTitle(group: WatchGroup): string {
  return group.id === INDEX_GROUP_ID ? t(lang, "indexGroup") : group.name;
}

/** Codes whose name we are fetching right now, so a re-render cannot spam the
 *  search endpoint. */
const namePending = new Set<string>();

/** Fill in a missing display name once, then repaint the parts that show it. */
function ensureName(code: string): void {
  if (symbolInfo(code) || namePending.has(code)) return;
  namePending.add(code);
  void (async () => {
    try {
      const found = await searchEastmoney(displayCode(code));
      const hit = found.find((s) => s.code.replace(/^[^.]*\./, "") === displayCode(code)) ?? found[0];
      if (hit) {
        rememberSymbols([{ ...hit, code }]);
        refreshAllHeaders();
        renderWatchlist();
      }
    } catch {
      // Offline: the code alone is still a valid label.
    } finally {
      namePending.delete(code);
    }
  })();
}

/** Today's quotes for the watchlist rows (price + price change + percent). */
let quotes = new Map<string, Quote>();
let quotesSeq = 0;
const QUOTE_FMT = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Quote cells of the rows on screen, so a refresh only rewrites the numbers
 *  instead of rebuilding the whole panel (and dropping its scroll position). */
const quoteCells = new Map<string, HTMLElement>();

/** Latest price (left of the change stack) and change columns of a row. */
function paintQuote(symbol: string, box: HTMLElement): void {
  const quote = quotes.get(symbol);
  box.className = `quote${!quote ? "" : quote.change > 0 ? " up" : quote.change < 0 ? " down" : ""}`;
  box.replaceChildren();
  if (!quote) return;
  const sign = quote.change > 0 ? "+" : "";
  const stack = el("span", "chg-col");
  stack.append(el("span", "chg", `${sign}${quote.percent.toFixed(2)}%`), el("span", "amt", `${sign}${quote.change.toFixed(2)}`));
  box.append(el("b", "px", QUOTE_FMT.format(quote.price)), stack);
  box.title = quoteText(quote);
}

/** One batched request for every symbol in the panel; failures keep the old
 *  numbers instead of blanking the rows. */
function refreshQuotes(): void {
  // AKShare serves candles only; the watchlist quotes still come from the
  // built-in quote feed, so only a fully custom provider skips them.
  if (dataSource.provider === "custom") return;
  const codes = [...new Set(watchlist.groups.flatMap((g) => g.symbols))];
  if (!codes.length) return;
  const seq = ++quotesSeq;
  void loadQuotes(codes).then((found) => {
    if (seq !== quotesSeq) return;
    quotes = found;
    if (quoteCells.size) {
      for (const [symbol, box] of quoteCells) paintQuote(symbol, box);
      return;
    }
    renderWatchlist();
  }).catch(() => {
    // Offline or throttled: names and codes still identify the row.
  });
}

function quoteText(q: Quote): string {
  const sign = q.change > 0 ? "+" : "";
  return t(lang, "quoteChange", { change: `${sign}${q.change.toFixed(2)}`, percent: `${sign}${q.percent.toFixed(2)}%` });
}

function makeWatchRow(group: WatchGroup, symbol: string): HTMLElement {
  const row = el("div", `watch-symbol${activePane?.state.symbol === symbol ? " active" : ""}`);
  row.title = t(lang, "openChart", { symbol: symbolLabel(symbol) });
  row.append(el("span", "code", displayCode(symbol)), el("span", "sname", symbolName(symbol, lang)));
  ensureName(symbol);
  const quoteBox = el("span", "quote");
  paintQuote(symbol, quoteBox);
  quoteCells.set(symbol, quoteBox);
  row.append(quoteBox);

  const star = makeStarButton(symbol, "");
  star.dataset.symbol = symbol;
  row.append(star);

  const del = el("button", "del", "×");
  del.title = t(lang, "removeFromGroup");
  del.onclick = (e) => {
    e.stopPropagation();
    removeFromGroup(watchlist, group.id, symbol);
    renderWatchlist();
    refreshAllHeaders();
    scheduleSave();
  };
  row.append(del);
  row.onclick = () => selectSymbol(symbol);
  // Right-click is ours: the browser's own menu (返回 / 刷新 / 打印) has no
  // meaning here, and moving a symbol between groups is the actual action.
  row.oncontextmenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openWatchMenu(e.clientX, e.clientY, group, symbol);
  };
  return row;
}

/** A long press on a group header lifts it; dropping reorders the panel. */
let dragGroupId: string | null = null;
/** Timestamp of the last drop, so the click that ends a drag does not fold. */
let groupDragEndedAt = 0;

function dragGroupTo(clientY: number): void {
  if (!dragGroupId) return;
  const root = $("watchlist");
  const boxes = [...root.querySelectorAll<HTMLElement>(".watch-group")];
  const source = boxes.find((b) => b.dataset.groupId === dragGroupId);
  if (!source) return;
  let before: HTMLElement | null = null;
  for (const box of boxes) {
    if (box === source) continue;
    const rect = box.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) { before = box; break; }
  }
  if (before) {
    if (before !== source.nextElementSibling) root.insertBefore(source, before);
  } else if (root.lastElementChild !== source) {
    root.append(source);
  }
}

function commitGroupOrder(): void {
  const root = $("watchlist");
  const ids = [...root.querySelectorAll<HTMLElement>(".watch-group")].map((box) => box.dataset.groupId ?? "");
  const order = (id: string): number => {
    const index = ids.indexOf(id);
    return index < 0 ? ids.length : index;
  };
  // 收藏 always sits on top, no matter where it was dropped.
  watchlist.groups.sort((a, b) => order(a.id) - order(b.id));
  const favIndex = watchlist.groups.findIndex((g) => g.id === INDEX_GROUP_ID);
  if (favIndex > 0) watchlist.groups.unshift(...watchlist.groups.splice(favIndex, 1));
  renderWatchlist();
  scheduleSave();
}

/** One collapsible group block: name plus add / rename / delete. */
function makeGroupBlock(group: WatchGroup): HTMLElement {
  const isFav = group.id === INDEX_GROUP_ID;
  const folded = prefs.collapsedGroups.includes(group.id);
  const box = el("div", "watch-group");
  box.dataset.groupId = group.id;
  const head = el("div", `watch-head${isFav ? " fav-head" : ""}`);
  head.append(el("span", "caret", folded ? "▸" : "▾"));
  head.append(el("span", "gname", isFav ? `★ ${groupTitle(group)}` : groupTitle(group)));
  if (folded && group.symbols.length) head.append(el("span", "gcount", String(group.symbols.length)));
  head.title = t(lang, folded ? "expandGroup" : "collapseGroup");

  // Click folds / unfolds, long press lifts the group for reordering.
  head.onclick = (e) => {
    if ((e.target as HTMLElement).closest(".gbtn")) return;
    if (performance.now() - groupDragEndedAt < 250) return;
    const next = new Set(prefs.collapsedGroups);
    if (next.has(group.id)) next.delete(group.id); else next.add(group.id);
    prefs.collapsedGroups = [...next];
    savePrefs();
    renderWatchlist();
  };
  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".gbtn")) return;
    const startY = e.clientY;
    let dragging = false;
    const timer = window.setTimeout(() => {
      dragging = true;
      dragGroupId = group.id;
      box.classList.add("group-dragging");
      document.body.classList.add("group-drag-active");
    }, 240);
    const stop = () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (!dragging) return;
      box.classList.remove("group-dragging");
      document.body.classList.remove("group-drag-active");
      dragGroupId = null;
      groupDragEndedAt = performance.now();
      commitGroupOrder();
    };
    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) > 6) stop();
        return;
      }
      ev.preventDefault();
      dragGroupTo(ev.clientY);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  });

  // The favorites group is filled by starring, so it gets no ＋ button.
  if (!isFav) {
    const add = el("button", "gbtn", "＋");
    add.title = t(lang, "addCurrentSymbol");
    add.onclick = (e) => {
      e.stopPropagation();
      const symbol = activePane?.state.symbol;
      if (!symbol) return;
      if (addToGroup(watchlist, group.id, symbol)) {
        flash(t(lang, "addedToGroupShort", { name: groupTitle(group) }));
        renderWatchlist();
        refreshAllHeaders();
        refreshQuotes();
        scheduleSave();
      } else {
        flash(t(lang, "alreadyInGroup", { name: groupTitle(group) }));
      }
    };
    head.append(add);
  }

  if (group.id !== INDEX_GROUP_ID) {
    const rename = el("button", "gbtn", "✎");
    rename.title = t(lang, "renameGroup");
    rename.onclick = async (e) => {
      e.stopPropagation();
      const name = await askText({
        title: t(lang, "renameGroup"),
        value: group.name,
        ok: t(lang, "ok"),
        cancel: t(lang, "cancel"),
        at: { ...lastPointer },
      });
      if (name == null || !name) return;
      renameGroup(watchlist, group.id, name);
      renderWatchlist();
      scheduleSave();
    };
    head.append(rename);

    const del = el("button", "gbtn", "×");
    del.title = t(lang, "removeGroup");
    del.onclick = (e) => {
      e.stopPropagation();
      removeGroup(watchlist, group.id);
      renderWatchlist();
      scheduleSave();
    };
    head.append(del);
  }

  box.append(head);
  if (!folded) {
    if (!group.symbols.length) box.append(el("div", "watch-empty", t(lang, "groupEmpty")));
    for (const symbol of group.symbols) box.append(makeWatchRow(group, symbol));
  }
  return box;
}

function renderWatchlist(): void {
  const root = $("watchlist");
  // A quote refresh must not scroll the panel back to the top.
  const top = root.scrollTop;
  quoteCells.clear();
  root.replaceChildren();
  for (const group of watchlist.groups) root.append(makeGroupBlock(group));
  root.scrollTop = top;
}

function categoryName(code: string): string {
  const category = symbolInfo(code)?.category ?? "stock";
  const key = `category${category.charAt(0).toUpperCase()}${category.slice(1)}`;
  return t(lang, key);
}

function closeGroupPicker(): void {
  $("group-picker").hidden = true;
}

function makeSearchRow(info: SymbolInfo): HTMLElement {
  const row = el("div", "search-row");
  row.append(el("span", "scode", displayCode(info.code)), el("span", "sname", symbolName(info.code, lang)), el("span", "scat", categoryName(info.code)));
  row.title = t(lang, "openChart", { symbol: symbolLabel(info.code) });
  row.append(makeStarButton(info.code, "search-btn"));
  row.onclick = () => {
    closeGroupPicker();
    searchOpen = false;
    selectSymbol(info.code);
    $("search-results").hidden = true;
    $<HTMLInputElement>("symbol-search").blur();
  };
  return row;
}

/** One aggregated query over every market — no board / market tabs. */
function renderSearchResults(): void {
  const seq = ++searchSeq;
  const box = $("search-results");
  const input = $<HTMLInputElement>("symbol-search");
  if (!searchOpen) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  const query = input.value.trim();
  const local = query
    ? searchSymbols(query)
    : [...recentSymbols, ...(watchlist.favorites ?? [])]
      .filter((s, i, all) => all.indexOf(s) === i)
      .map((code) => symbolInfo(code) ?? ({ code, zh: code, en: code, category: "stock" } as SymbolInfo));
  box.replaceChildren();
  box.append(el("div", "search-title", t(lang, query ? "searchResults" : "searchRecent")));
  if (!local.length && !(query && dataSource.provider !== "custom")) {
    box.append(el("div", "watch-empty", t(lang, query ? "searchEmpty" : "watchlistEmpty")));
  }
  for (const info of local) box.append(makeSearchRow(info));

  if (query && dataSource.provider !== "custom") {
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
      const q = input.value.trim();
      if (!q) return;
      const open = (code: string) => {
        searchOpen = false;
        input.value = "";
        selectSymbol(code);
        $("search-results").hidden = true;
        input.blur();
      };
      const first = searchSymbols(q)[0];
      if (first) open(first.code);
      else if (dataSource.provider !== "custom") {
        void resolveEastmoneySymbol(q).then((code) => {
          if (code) open(code); else flash(t(lang, "searchEmpty"));
        }).catch(() => flash(t(lang, "searchEmpty")));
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
    if (!target.closest("#watch-menu")) hideWatchMenu();
  });
  // The browser menu is meaningless in the panel; rows open our own menu.
  $("watchlist").addEventListener("contextmenu", (e) => e.preventDefault());
  $("watchlist").addEventListener("scroll", () => hideWatchMenu());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideWatchMenu(); });
}

/**
 * Drawings are stored per symbol + period. With 周期同步 on, one bucket per
 * symbol is used, so a line drawn on 1h shows on every other period too.
 */
function drawingKey(symbol: string, period: PeriodSpec): string {
  return prefs.periodSync ? symbol : `${symbol}|${period.id}`;
}

function parkDrawings(pane: Pane): void {
  pane.drawingsBySymbol.set(
    drawingKey(pane.state.symbol, pane.state.period),
    JSON.parse(pane.dm.exportJSON()) as unknown[],
  );
}

function loadDrawings(pane: Pane): void {
  const key = drawingKey(pane.state.symbol, pane.state.period);
  // No symbol-only fallback: that shared bucket belongs to 周期同步 and made a
  // "sync off" symbol look synced again. Legacy keys are migrated on restore.
  const list = pane.drawingsBySymbol.get(key) ?? [];
  pane.dm.cancelPending();
  if (pane.dm.selection().length) pane.dm.select([]);
  pane.dm.importJSON(list);
  pane.dm.setDrawingsVisible(true);
}

function setPanePeriod(pane: Pane, period: PeriodSpec): void {
  if (period.id === pane.state.period.id) return;
  parkDrawings(pane);
  pane.state.period = period;
  loadDrawings(pane);
  refreshPaneHeader(pane, panes.indexOf(pane) + 1);
  void pane.applyData();
  setActivePane(pane);
  scheduleSave();
}

/** Toggle the rail's 周期同步 button.
 *
 *  On: the per-period buckets are merged into one shared bucket, so lines drawn
 *  on any timeframe show up everywhere. The per-period buckets are kept, so
 *  turning sync off can hand each timeframe its own earlier lines back.
 *  Off: the shared bucket dies. What is on screen now is written to the
 *  *current* period only, and every other period shows its own bucket again —
 *  "off" really means off, no drawing leaks across timeframes. */
function setPeriodSync(on: boolean): void {
  if (on === prefs.periodSync) return;
  const open = panes.map((pane) => ({ pane, list: JSON.parse(pane.dm.exportJSON()) as unknown[] }));
  prefs.periodSync = on;
  savePrefs();
  for (const { pane, list } of open) {
    const symbol = pane.state.symbol;
    const prefix = `${symbol}|`;
    if (on) {
      const merged = [...list];
      for (const [key, bucket] of pane.drawingsBySymbol) {
        if (key.startsWith(prefix)) merged.push(...bucket);
      }
      // Drop geometrically identical copies coming from several period buckets.
      const seen = new Set<string>();
      const dedup: unknown[] = [];
      for (const d of merged) {
        const sig = JSON.stringify(d);
        if (seen.has(sig)) continue;
        seen.add(sig);
        dedup.push(d);
      }
      pane.drawingsBySymbol.set(symbol, dedup);
    } else {
      // Keep the lines that are visible right now on this timeframe, then
      // forget the shared bucket so nothing else inherits them.
      pane.drawingsBySymbol.set(`${symbol}|${pane.state.period.id}`, list);
      pane.drawingsBySymbol.delete(symbol);
    }
    // The bucket keys just changed: reload so what is on screen matches the
    // bucket the pane now reads from.
    loadDrawings(pane);
  }
  refreshRail();
  scheduleSave();
  flash(t(lang, on ? "periodSyncOn" : "periodSyncOff"));
}

function createPane(initial?: Partial<PaneSnapshot>): Pane {
  const root = el("div", "pane");
  const header = el("div", "pane-header");
  // Symbol switcher: a button that opens a searchable dropdown (品种多了
  // 上方有搜索框) instead of a bare <select> without search.
  const symbolSelect = el("button", "symbol-select") as HTMLButtonElement;
  symbolSelect.type = "button";
  symbolSelect.title = t(lang, "symbol");
  const symbolPanel = el("div", "symbol-picker");
  symbolPanel.hidden = true;
  const symbolSearch = el("input", "symbol-picker-search") as HTMLInputElement;
  symbolSearch.type = "search";
  symbolSearch.placeholder = t(lang, "symbolSearchPlaceholder");
  symbolSearch.spellcheck = false;
  symbolSearch.autocomplete = "off";
  const symbolList = el("div", "symbol-picker-list");
  symbolPanel.append(symbolSearch, symbolList);
  // Periods sit in the header, right of the symbol switcher. Custom periods
  // stay at the strip's end behind the 自定义 toggle.
  const periodBar = el("div", "periodbar");
  const customToggle = el("button", "pbtn custom-toggle") as HTMLButtonElement;
  customToggle.type = "button";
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
  periodBar.append(customWrap);

  const chartNameEl = el("span", "chart-name");
  const chartStar = el("button", "chart-star", "☆");
  chartStar.type = "button";
  const paneMeta = el("div", "pane-meta");
  paneMeta.append(chartNameEl, chartStar);
  const closeBtn = el("button", "close-pane", "×");
  closeBtn.title = t(lang, "removePane");
  header.append(symbolSelect, symbolPanel, periodBar, paneMeta, closeBtn);

  const chartWrap = el("div", "pane-chart");
  const chartEl = el("div", "chart");
  const gapLayer = el("div", "gap-layer");
  const srLayerEl = el("div", "sr-layer");
  const priceTagEl = el("div", "pt-layer");
  // 东财 style OHLC readout: the hovered bar's 开 / 高 / 低 / 收 / 涨跌幅,
  // falling back to the latest bar when the crosshair leaves the chart.
  const ohlcEl = el("div", "ohlc-bar");
  const legendEl = el("div", "chart-legend");
  // No `hidden`: the legend hides itself while empty (`:empty { display: none }`)
  // and the indicator layer fills it as soon as an overlay is switched on.
  const selbar = el("div", "selbar");
  selbar.hidden = true;
  const editor = el("textarea", "editor");
  editor.hidden = true;
  editor.spellcheck = false;
  // Bottom indicator bar (指标 / 恢复默认 / every toggle / 支撑压力 / 更多),
  // where the time axis area used to end; the chart's own axis sits above it.
  const indbar = el("div", "indbar");
  chartWrap.append(chartEl, gapLayer, srLayerEl, priceTagEl, ohlcEl, legendEl, selbar, editor);
  root.append(header, chartWrap, indbar);
  $("workspace").append(root);

  const state: PaneState = {
    symbol: typeof initial?.symbol === "string" && initial.symbol.trim() ? initial.symbol.trim().toUpperCase() : "1.000001",
    period: periodFromId(initial?.period?.id ?? "1d"),
    invert: initial?.invert ?? panes[0]?.state.invert ?? false,
    gapsOn: initial?.gapsOn ?? $<HTMLInputElement>("gaps-on").checked,
    gapCount: Math.max(1, Math.min(3, initial?.gapCount ?? 3)),
    adjust: ADJUST_MODES.includes(initial?.adjust as AdjustMode) ? initial!.adjust as AdjustMode : "none",
    indicators: normalizeIndicators(initial?.indicators ?? defaultIndicators()),
    srOn: initial?.srOn ?? defaultSrOn,
  };
  const drawingsBySymbol = new Map<string, unknown[]>();
  if (initial?.drawings?.length) drawingsBySymbol.set(drawingKey(state.symbol, state.period), initial.drawings);
  if (initial?.drawingsBySymbol) {
    for (const [key, drawings] of Object.entries(initial.drawingsBySymbol)) {
      if (!Array.isArray(drawings)) continue;
      if (key.includes("|") || prefs.periodSync) {
        drawingsBySymbol.set(key, drawings);
        continue;
      }
      // Legacy snapshot: drawings used to be keyed by the symbol alone, i.e.
      // shared by every timeframe. Give them to each preset period so the old
      // lines do not vanish, while future edits stay per-period.
      for (const p of PRESET_PERIODS) drawingsBySymbol.set(`${key}|${p.id}`, drawings);
      drawingsBySymbol.set(`${key}|${state.period.id}`, drawings);
    }
  }
  symbolSelect.textContent = symbolLabel(state.symbol);
  symbolSelect.title = symbolLabel(state.symbol);

  /** 中国习惯的日期显示（轴 + 悬浮标签一致）：日线 2021年8月23日，
   *  盘中 2021年8月23日 09:31。The stamps are true instants (see `utcSeconds`
   *  in eastmoney.ts) while lightweight-charts prints UTC, so the wall-clock
   *  parts are read with the *local* getters — a UTC+8 desktop then sees the
   *  same 09:31 the quote feed talks about, on the axis and the crosshair. */
  const cnParts = (time: unknown): { y: number; mo: number; d: number; hh: number; mm: number } | null => {
    if (time == null) return null;
    if (typeof time === "object") {
      const b = time as { year: number; month: number; day: number };
      return { y: b.year, mo: b.month, d: b.day, hh: 0, mm: 0 };
    }
    const n = Number(time);
    if (!Number.isFinite(n)) return null;
    const dt = new Date(n * 1000);
    return { y: dt.getFullYear(), mo: dt.getMonth() + 1, d: dt.getDate(), hh: dt.getHours(), mm: dt.getMinutes() };
  };
  const intraday = state.period.unit === "m" || state.period.unit === "h";
  const pad2 = (n: number): string => String(n).padStart(2, "0");
  const cnCrosshair = (time: unknown): string => {
    const p = cnParts(time);
    if (!p) return "";
    const date = `${p.y}年${p.mo}月${p.d}日`;
    return intraday && (p.hh !== 0 || p.mm !== 0) ? `${date} ${pad2(p.hh)}:${pad2(p.mm)}` : date;
  };
  const cnTick = (time: unknown, tickMarkType: number): string => {
    const p = cnParts(time);
    if (!p) return "";
    // TickMarkType: 0 年 1 月 2 日 3 时间 4 带秒时间 — compact like 东财.
    if (tickMarkType === 0) return `${p.y}年`;
    if (tickMarkType === 1) return `${p.mo}月`;
    if (tickMarkType === 3) return `${pad2(p.hh)}:${pad2(p.mm)}`;
    if (tickMarkType === 4) return `${pad2(p.hh)}:${pad2(p.mm)}:00`;
    return `${p.mo}月${p.d}日`;
  };

  const chart = createChart(chartEl, {
    autoSize: true,
    ...chartTheme(),
    localization: lang === "zh" ? { timeFormatter: cnCrosshair } : {},
    rightPriceScale: { ...chartTheme().rightPriceScale, invertScale: state.invert },
    timeScale: lang === "zh"
      ? { ...chartTheme().timeScale, rightOffset: 12, tickMarkFormatter: cnTick }
      : { ...chartTheme().timeScale, rightOffset: 12 },
  });
  const series = chart.addSeries(CandlestickSeries, {
    upColor: "#f23645", downColor: "#089981", borderVisible: false,
    wickUpColor: "#f23645", wickDownColor: "#089981",
    // No last-close line and no last-value tag on the axis: the price scale
    // already shows the current price under the crosshair, and the line only
    // added clutter on top of the candles.
    priceLineVisible: false,
    lastValueVisible: false,
  });
  const dm = new DrawingManager(chart, series, {
    magnet: magnetOn ? magnetMode : "off",
    keyboard: prefs.keyboard,
    touchHitTolerance: 16,
    // Only an intentional click on the stroke selects it: a near miss must
    // not leave the selection toolbar (with its delete button) hanging around.
    mouseHitTolerance: 2,
    selectAfterPlacement: false,
    // Horizontal lines print their price on the line at the left; leaving the
    // library's axis label on would cover the right price scale.
    priceAxisLabels: (d) => !hidesPriceAxisLabel(d),
  });
  dm.setStayInDrawingMode(keep);
  dm.setFormatLabel(makeLabelFormatter(lang));
  const gapOverlay = new GapOverlay(gapLayer, chart, series);
  const indicatorLayer = new IndicatorLayer(chart, legendEl);
  const srLayer = new SupportResistanceLayer(srLayerEl, chart, series);
  const priceTags = new PriceTagLayer(priceTagEl, chart, series, dm);
  // Hovering any pane prints that bar's values on every legend: the candles
  // carry the overlays, each oscillator legend sits in its own pane.
  chart.subscribeCrosshairMove((param) => {
    indicatorLayer.refreshLegendValues(param.time, lang);
    updateOhlc(param.time);
  });

  /** 东财 readout: 开 / 高 / 低 / 收 of the hovered (or latest) bar, each
   *  coloured against the previous close, plus the 涨跌幅. */
  const ohlcFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const updateOhlc = (time?: unknown): void => {
    const candles = pane.candles;
    if (!candles.length) { ohlcEl.replaceChildren(); return; }
    let idx = candles.length - 1;
    if (time != null) {
      const found = candles.findIndex((c) => Number(c.time) === Number(time));
      if (found >= 0) idx = found;
    }
    const c = candles[idx];
    const prev = idx > 0 ? Number(candles[idx - 1].close) : Number(c.open);
    const chg = Number(c.close) - prev;
    const pct = prev !== 0 ? (chg / prev) * 100 : 0;
    const item = (label: string, value: number, ref: number): HTMLElement => {
      const s = el("span", `ohlc-item ${value >= ref ? "up" : "down"}`);
      s.append(el("i", "ohlc-label", label), el("b", "", ohlcFmt.format(value)));
      return s;
    };
    const chgEl = el("span", `ohlc-item ${chg >= 0 ? "up" : "down"}`);
    chgEl.append(el("i", "ohlc-label", t(lang, "pctChange")), el("b", "", `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`));
    const row = el("span", "ohlc-row");
    row.append(
      item(t(lang, "ohlcOpen"), Number(c.open), prev),
      item(t(lang, "ohlcHigh"), Number(c.high), prev),
      item(t(lang, "ohlcLow"), Number(c.low), prev),
      item(t(lang, "ohlcClose"), Number(c.close), prev),
      chgEl,
    );
    ohlcEl.replaceChildren(row);
    ohlcEl.hidden = false;
  };

  /* ── 底部指标条 ─────────────────────────────────────────────────────────────
   * 东财 style: 指标 | 恢复默认 | one toggle per indicator | 支撑压力 | 更多.
   * A click flips the indicator for this pane and repaints; 更多 opens the
   * parameter dialog for the pane (it becomes the active pane first). */
  const IND_BAR: Array<[keyof IndicatorConfig, string]> = [
    ["volume", "volume"], ["ma", "ma"], ["boll", "boll"], ["expma", "expma"], ["sar", "sar"],
    ["macd", "macd"], ["kdj", "kdj"], ["rsi", "rsi"], ["bias", "bias"], ["cci", "cci"],
    ["dmi", "dmi"], ["obv", "obv"], ["wr", "wr"], ["psy", "psy"],
  ];
  const refreshIndBar = (): void => {
    indbar.replaceChildren();
    indbar.append(el("span", "indbar-tag", t(lang, "indicators")));
    const reset = el("button", "ind-btn ind-reset", t(lang, "restoreDefault"));
    reset.type = "button";
    reset.onclick = () => {
      pane.state.indicators = defaultIndicators();
      pane.applyIndicators();
      scheduleSave();
    };
    indbar.append(reset, el("span", "indbar-sep"));
    for (const [key, nameKey] of IND_BAR) {
      const on = (pane.state.indicators[key] as { enabled?: boolean }).enabled === true;
      const b = el("button", `ind-btn${on ? " active" : ""}`, t(lang, nameKey));
      b.type = "button";
      b.onclick = () => {
        const group = pane.state.indicators[key] as { enabled?: boolean };
        group.enabled = !group.enabled;
        pane.applyIndicators();
        scheduleSave();
      };
      indbar.append(b);
    }
    indbar.append(el("span", "indbar-sep"));
    const srBtn = el("button", `ind-btn${pane.state.srOn ? " active" : ""}`, t(lang, "supportResistance"));
    srBtn.type = "button";
    srBtn.onclick = async () => {
      pane.state.srOn = !pane.state.srOn;
      await pane.loadSrBasis();
      pane.applySR();
      refreshIndBar();
      scheduleSave();
    };
    const more = el("button", "ind-btn", t(lang, "indMore"));
    more.type = "button";
    more.onclick = () => { setActivePane(pane); openIndicatorDialog?.(); };
    indbar.append(srBtn, more);
  };

  const pane = {
    id: initial?.id ?? `pane-${Date.now().toString(36)}-${panes.length}`,
    root, chartWrap, chart, series, dm, gapOverlay, indicatorLayer, srLayer, priceTags, state, drawingsBySymbol,
    candles: [] as Candle[], srBasis: [] as Candle[], srGrain: "day" as PivotGrain,
    symbolSelect, symbolPanel, symbolSearch, symbolList, periodBar, customWrap, customToggle, customNum, customUnit, applyBtn, chartNameEl, chartStar,
    ohlcEl, indbar, legendEl, selbar, editor,
  } as unknown as Pane;

  let loadSeq = 0;
  pane.applyData = async () => {
    const seq = ++loadSeq;
    // A reload changes the coordinates under the toolbar; drop the selection
    // so it can only come back from a deliberate click on a line.
    if (dm.selection().length) dm.select([]);
    try {
      const loaded = await loadCandlesWithSource(pane.state.symbol, pane.state.period, pane.state.adjust, dataSource);
      if (seq !== loadSeq) return;
      // Merge with the persistent full history: fetched bars win on overlap,
      // bars older than this fetch's window come back from the store.
      const candles = mergeCandles(loadKline(pane.state.symbol, pane.state.period, pane.state.adjust), loaded.candles);
      pane.candles = candles;
      series.setData(candles);
      saveKline(pane.state.symbol, pane.state.period, pane.state.adjust, candles);
      // East Money unreachable? Say so once instead of looking like magic.
      if (loaded.source === "tencent") flash(t(lang, "dataSourceTencent"));
      else if (dataSource.provider === "akshare" && loaded.source !== "akshare") {
        flash(t(lang, "dataSourceAkshare"));
      }
      // Each symbol has its own price range; setData recomputes the axis scale.
      const from = Math.max(0, candles.length - 160);
      chart.timeScale().setVisibleLogicalRange({ from, to: candles.length + 12 });
      pane.applyGaps();
      pane.applyIndicators();
      updateOhlc(undefined);
      // A 5-minute chart measures its pivots on a daily bar, so that bar has to
      // be fetched before the levels can be drawn.
      await pane.loadSrBasis();
      if (seq !== loadSeq) return;
      pane.applySR();
      scheduleSave();
    } catch (err) {
      if (seq !== loadSeq) return;
      // Offline / throttled: keep what is already drawn, or fall back to the
      // stored full history so the pane is never blank.
      const message = friendlyDataError(err);
      const cached = loadKline(pane.state.symbol, pane.state.period, pane.state.adjust);
      if (!pane.candles.length && cached?.length) {
        pane.candles = cached;
        series.setData(cached);
        const from = Math.max(0, cached.length - 160);
        chart.timeScale().setVisibleLogicalRange({ from, to: cached.length + 12 });
        pane.applyGaps();
        pane.applyIndicators();
        updateOhlc(undefined);
        // The stale pane may still hold the previous symbol's basis bar.
        await pane.loadSrBasis();
        if (seq !== loadSeq) return;
        pane.applySR();
        flash(t(lang, "dataSourceCached", { msg: message }));
        return;
      }
      flash(t(lang, "dataSourceFailed", { msg: message }));
    }
  };
  pane.applyInvert = () => {
    chart.applyOptions({ rightPriceScale: { invertScale: pane.state.invert } });
    requestAnimationFrame(() => {
      pane.applyGaps();
      // The price lines flip with the scale on their own; the number tags need
      // an explicit relayout or they lag one mouse-move behind.
      srLayer.refresh();
    });
  };
  pane.applyGaps = () => gapOverlay.update(pane.candles, pane.state.gapCount, pane.state.gapsOn);
  pane.applyOhlc = (time?: unknown) => updateOhlc(time);
  pane.refreshIndBar = () => refreshIndBar();
  pane.applyIndicators = () => {
    indicatorLayer.update(pane.candles, pane.state.indicators, lang);
    refreshIndBar();
  };
  /**
   * Fetches the daily candles and groups them into the grain the pivots are
   * measured on (see `resolvePivotGrain`). Only one extra request is needed per
   * symbol, and a daily chart already holds those bars as its own data.
   */
  pane.loadSrBasis = async () => {
    const grain = resolvePivotGrain(pane.state.period);
    pane.srGrain = grain;
    if (!pane.state.srOn) {
      pane.srBasis = [];
      return;
    }
    // A daily chart *is* the daily series: no second request, no round trip.
    const nativeDaily = pane.state.period.unit === "d" && pane.state.period.count === 1;
    if (nativeDaily && pane.candles.length) {
      pane.srBasis = grainCandles(pane.candles, grain);
      return;
    }
    const key = klineStoreKey(pane.state.symbol, PIVOT_DAY, pane.state.adjust);
    const cached = pivotBarCache.get(key) ?? loadKline(pane.state.symbol, PIVOT_DAY, pane.state.adjust);
    // The persistent store keeps the full daily history once it has been
    // downloaded: enough for every grain, including the yearly pivot whose
    // two bars span ~500 sessions.
    if (cached?.length && coversGrain(cached, grain)) {
      pane.srBasis = grainCandles(cached, grain);
      return;
    }
    try {
      const loaded = await loadCandlesWithSource(pane.state.symbol, PIVOT_DAY, pane.state.adjust, dataSource);
      pivotBarCache.set(key, loaded.candles);
      saveKline(pane.state.symbol, PIVOT_DAY, pane.state.adjust, loaded.candles);
      pane.srBasis = grainCandles(loaded.candles, grain);
    } catch {
      // No basis bar, no honest pivot: an empty pane beats levels measured on
      // the wrong timeframe (or, worse, on the previous symbol).
      pane.srBasis = [];
    }
  };
  pane.applySR = () => srLayer.update(
    pane.candles, pane.srBasis, pane.srGrain, pane.state.srOn, lang,
  );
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
    drawings: (() => {
      const list = JSON.parse(dm.exportJSON()) as unknown[];
      pane.drawingsBySymbol.set(drawingKey(pane.state.symbol, pane.state.period), list);
      return list;
    })(),
    drawingsBySymbol: Object.fromEntries(pane.drawingsBySymbol),
  });

  loadDrawings(pane);

  chartStar.onclick = () => {
    toggleFavorite(watchlist, pane.state.symbol);
    renderWatchlist();
    refreshChartMeta(pane);
    renderSearchResults();
  };
  // Symbol picker: the button toggles the panel, the search box narrows the
  // list live, Enter opens the first hit, Escape closes it.
  symbolSelect.onclick = () => toggleSymbolPanel(pane);
  symbolSearch.oninput = () => renderSymbolList(pane);
  symbolSearch.onkeydown = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); closeSymbolPanel(pane); symbolSelect.focus(); }
    if (e.key === "Enter") {
      const first = pane.symbolList.querySelector<HTMLButtonElement>("button.symbol-item");
      first?.click();
    }
  };
  applyBtn.onclick = () => setPanePeriod(pane, customPeriod(Number(customNum.value) || 5, customUnit.value as PeriodUnit));
  closeBtn.onclick = () => destroyPane(pane);

  // The selection toolbar floats over the chart; drag it anywhere by its frame
  // (not its buttons) so it never covers the line being edited.
  selbar.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const box = chartWrap.getBoundingClientRect();
    const rect = selbar.getBoundingClientRect();
    const dx = e.clientX - rect.left;
    const dy = e.clientY - rect.top;
    selbar.style.transform = "none";
    selbar.style.left = `${Math.max(4, rect.left - box.left)}px`;
    selbar.style.top = `${Math.max(4, rect.top - box.top)}px`;
    const move = (ev: PointerEvent): void => {
      const x = Math.max(4, Math.min(ev.clientX - box.left - dx, box.width - rect.width - 4));
      const y = Math.max(4, Math.min(ev.clientY - box.top - dy, box.height - rect.height - 4));
      selbar.style.left = `${x}px`;
      selbar.style.top = `${y}px`;
    };
    const up = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });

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

  dm.on("change", () => { if (activePane === pane) refreshCount(); scheduleSave(); });
  dm.on("tool", () => { if (activePane === pane) { refreshRail(); refreshHint(); } });
  dm.on("selection", () => { refreshSelbar(pane); if (activePane === pane) refreshHint(); });
  dm.on("update", () => refreshSelbar(pane));
  dm.on("remove", () => { refreshSelbar(pane); scheduleSave(); });
  dm.on("visibility", () => { if (activePane === pane) refreshEye(); scheduleSave(); });

  root.addEventListener("pointerdown", () => setActivePane(pane));
  root.addEventListener("focusin", () => setActivePane(pane));
  chartWrap.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    setActivePane(pane);
    // Right-click on empty space while a tool waits for its next point drops
    // the pending point and disarms the tool (TV cascade); a right-click on a
    // selected line keeps the copy / delete menu.
    if (!pane.dm.selection().length && pane.dm.tool()) {
      pane.dm.cancelPending();
      pane.dm.setTool(null);
      hideContextMenu();
      flash(t(lang, "toolCancelled"));
      return;
    }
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
  pane.priceTags.destroy();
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
  scheduleSave();
}

function currentSettings(): WorkbenchSettings {
  return {
    periodSync: prefs.periodSync,
    keyboard: prefs.keyboard,
    gapsOn: $<HTMLInputElement>("gaps-on").checked,
    gapCount: Math.max(1, Math.min(3, Number($<HTMLInputElement>("gap-count").value) || 3)),
    srOn: panes[0]?.state.srOn ?? defaultSrOn,
    sidebarCollapsed,
  };
}

function applySettings(settings: WorkbenchSettings | undefined): void {
  if (!settings) return;
  prefs.keyboard = settings.keyboard !== false;
  prefs.periodSync = settings.periodSync === true;
  prefs.sidebarCollapsed = settings.sidebarCollapsed === true;
  sidebarCollapsed = prefs.sidebarCollapsed;
  savePrefs();
  for (const p of panes) p.dm.setKeyboard(prefs.keyboard);
  $<HTMLInputElement>("gaps-on").checked = settings.gapsOn !== false;
  $<HTMLInputElement>("gap-count").value = String(Math.max(1, Math.min(3, settings.gapCount || 3)));
  defaultSrOn = settings.srOn !== false;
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
    settings: currentSettings(),
    activePane: activePane?.id,
  };
}

function restoreSnapshot(snapshot: WorkspaceSnapshot, quiet = false): void {
  restoring = true;
  try {
    while (panes.length) destroyPane(panes[panes.length - 1]);
    lang = snapshot.language === "en" ? "en" : "zh";
    localStorage.setItem("lwcd.lang", lang);
    watchlist = normalizeWatchlist(snapshot.watchlist);
    saveWatchlist(watchlist);
    dataSource = normalizeDataSource({
      provider: snapshot.dataSource?.provider,
      apiTemplate: snapshot.dataSource?.apiTemplate ?? "",
      akshareBase: snapshot.dataSource?.akshareBase ?? "",
    });
    saveDataSource(dataSource);
    applySettings(snapshot.settings);
    for (const p of snapshot.panes.slice(0, 8)) createPane(p);
    if (!panes.length) createPane();
    applyLanguage();
    const wanted = snapshot.activePane ? panes.find((p) => p.id === snapshot.activePane) : undefined;
    if (wanted) setActivePane(wanted);
    if (!quiet) flash(t(lang, "imported", { name: "snapshot", n: panes.length }));
  } finally {
    restoring = false;
  }
}

const SHORTCUTS: Array<[string, string]> = [
  ["Esc", "shortcutEscape"],
  ["Del", "shortcutDelete"],
  ["Ctrl + drag", "shortcutCtrlDrag"],
  ["Shift", "shortcutShift"],
  ["Double-click", "shortcutDoubleClick"],
  ["Right-click", "shortcutRightClick"],
];

/** The settings → shortcuts tab: one row per key binding plus the on/off switch. */
function refreshShortcutPanel(): void {
  const body = $("shortcut-rows");
  body.replaceChildren();
  for (const [key, labelKey] of SHORTCUTS) {
    const tr = el("tr");
    const keys = el("td");
    keys.append(el("kbd", "", key));
    tr.append(keys, el("td", "", t(lang, labelKey)));
    body.append(tr);
  }
  body.closest("table")?.classList.toggle("off", !prefs.keyboard);
  $<HTMLInputElement>("shortcut-enabled").checked = prefs.keyboard;
}

/** Switching language keeps every select and every drawing label in sync. */
function setLanguage(next: Lang): void {
  lang = next;
  try { localStorage.setItem("lwcd.lang", lang); } catch { /* optional */ }
  $<HTMLSelectElement>("language").value = lang;
  $<HTMLSelectElement>("settings-language").value = lang;
  applyLanguage();
  scheduleSave();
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
  $<HTMLSelectElement>("settings-language").value = lang;
  $("export").innerHTML = ICONS.download;
  $("import").innerHTML = ICONS.upload;
  $("new-pane").textContent = t(lang, "newPane");
  $("dav-test").textContent = t(lang, "webdavTest");
  $("dav-upload").textContent = t(lang, "save");
  $("dav-download").textContent = t(lang, "load");
  $("ind-apply").textContent = t(lang, "saveSettings");
  $("ind-reset").textContent = t(lang, "reset");
  $("ind-cancel").textContent = t(lang, "cancel");
  $("style-cancel").textContent = t(lang, "cancel");
  const bridgeHint = $("data-bridge-hint");
  bridgeHint.textContent = t(lang, "dataSourceBridge");
  bridgeHint.hidden = !isDesktopShell();
  $("style-apply").textContent = t(lang, "saveSettings");
  $("data-apply").textContent = t(lang, "saveSettings");
  // The data-source row is shared by three providers; its label and
  // placeholder depend on the current language *and* the selection.
  syncDataSourceFields();
  $("reset-workspace").textContent = t(lang, "resetWorkspace");
  $("workspace").dataset.empty = t(lang, "noPaneHint");
  $("side-toggle").textContent = sidebarCollapsed ? "›" : "«";
  for (const id of ["new-pane", "export", "import", "settings-btn"]) {
    const node = $(id);
    node.dataset.tip = node.title || node.textContent || "";
  }
  for (const p of panes) {
    p.dm.setFormatLabel(makeLabelFormatter(lang));
    p.applySR();
    p.refreshIndBar();
    p.indicatorLayer.refreshLegendValues(undefined, lang);
    p.applyOhlc(undefined);
  }
  $<HTMLInputElement>("symbol-search").placeholder = t(lang, "searchPlaceholder");
  refreshAllHeaders();
  renderSearchResults();
  buildRail();
  refreshRail();
  refreshHint();
  refreshCount();
  refreshAdjustHint();
  refreshShortcutPanel();
  renderWatchlist();
}

let stylePane: Pane | null = null;
/** The drawings the dialog was opened on. Kept here (instead of re-reading the
 *  selection later) so a focus change in the WebView can never turn 应用 into
 *  a no-op. */
let styleIds: string[] = [];
/** Style of every drawing the dialog opened on, so 取消 can put it back. */
let styleUndo: Array<{ id: string; style: DrawingStyle }> = [];

function hexColor(value: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#2962ff";
}

/** Colour palette for the style dialog: no native picker, no WebView quirks. */
const STYLE_PALETTE = [
  "#2962ff", "#00bcd4", "#089981", "#4caf50", "#f5a623",
  "#ff9800", "#f23645", "#e91e63", "#b07cff", "#9c9c9c", "#ffffff", "#000000",
];

function openStyleDialog(pane: Pane): void {
  const ids = pane.dm.selection();
  if (!ids.length) { flash(t(lang, "selectFirst")); return; }
  stylePane = pane;
  const drawings = ids.map((id) => pane.dm.get(id)).filter((d): d is Drawing => !!d);
  if (!drawings.length) return;
  styleIds = drawings.map((d) => d.id);
  styleUndo = drawings.map((d) => ({ id: d.id, style: JSON.parse(JSON.stringify(d.style)) as DrawingStyle }));
  const first = effectiveStyle(drawings[0]);
  const hasChannel = drawings.some((d) => isChannelKind(d.kind));
  const hasMulti = drawings.some((d) => d.kind === "multi-channel");
  const root = $("style-fields");
  root.replaceChildren();
  root.dataset.channel = hasChannel ? "1" : "";
  root.dataset.multi = hasMulti ? "1" : "";

  const row = (labelKey: string, cls = ""): HTMLElement => {
    const r = el("label", `style-row${cls ? ` ${cls}` : ""}`);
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

  /** Swatches + a hex field. Clicking a swatch is a plain click handler, so an
   *  unsupported native colour dialog can never swallow the edit again. */
  const colorControl = (id: string, value: string): HTMLInputElement => {
    const hex = input("text", id);
    hex.className = "hex";
    hex.spellcheck = false;
    hex.maxLength = 7;
    hex.value = hexColor(value).toUpperCase();
    const box = el("span", "swatches");
    const mark = (): void => {
      const now = hexColor(hex.value).toLowerCase();
      for (const node of Array.from(box.children) as HTMLElement[]) {
        node.classList.toggle("on", (node.dataset.color ?? "") === now);
      }
    };
    for (const c of STYLE_PALETTE) {
      const b = el("button", "swatch") as HTMLButtonElement;
      b.type = "button";
      b.dataset.color = c;
      b.style.background = c;
      b.title = c;
      b.onclick = () => {
        hex.value = c.toUpperCase();
        mark();
        previewStyle();
      };
      box.append(b);
    }
    hex.oninput = () => { mark(); };
    hex.onblur = () => {
      hex.value = hexColor(hex.value).toUpperCase();
      mark();
    };
    mark();
    return Object.assign(hex, { __swatches: box }) as HTMLInputElement & { __swatches: HTMLElement };
  };

  const colorRow = (labelKey: string, id: string, value: string): { hex: HTMLInputElement; row: HTMLElement } => {
    const r = row(labelKey, "color-row");
    const hex = colorControl(id, value);
    const box = (hex as unknown as { __swatches: HTMLElement }).__swatches;
    r.append(box, hex);
    return { hex, row: r };
  };

  const main = colorRow("styleColor", "style-color", first.color);

  // Line style as a list of samples: a native <select> can only show words,
  // and "dashed / dotted" are hard to picture. Every sample is the same size
  // and right-aligned, so the three strokes line up for comparison.
  const line = el("input") as HTMLInputElement;
  line.type = "hidden";
  line.id = "style-line";
  line.value = first.lineStyle;
  const picker = el("div", "line-picker");
  const sample = (kind: string): SVGSVGElement => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "line-sample");
    svg.setAttribute("viewBox", "0 0 72 14");
    svg.setAttribute("width", "72");
    svg.setAttribute("height", "14");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "line");
    path.setAttribute("x1", "1");
    path.setAttribute("y1", "7");
    path.setAttribute("x2", "71");
    path.setAttribute("y2", "7");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", kind === "solid" ? "round" : "butt");
    if (kind === "dashed") path.setAttribute("stroke-dasharray", "7 4");
    if (kind === "dotted") path.setAttribute("stroke-dasharray", "1.6 3.4");
    svg.append(path);
    return svg;
  };
  for (const value of ["solid", "dashed", "dotted"] as const) {
    const option = el("button", `line-opt${value === first.lineStyle ? " on" : ""}`) as HTMLButtonElement;
    option.type = "button";
    option.dataset.value = value;
    option.append(el("span", "line-name", t(lang, `line${value.charAt(0).toUpperCase()}${value.slice(1)}`)), sample(value));
    option.onclick = () => {
      line.value = value;
      for (const node of Array.from(picker.children) as HTMLElement[]) {
        node.classList.toggle("on", node.dataset.value === value);
      }
      previewStyle();
    };
    picker.append(option);
  }
  const lineRow = row("styleLineStyle");
  lineRow.append(picker, line);

  const width = input("number", "style-width");
  width.min = "1"; width.max = "12"; width.step = "1";
  width.value = String(first.width);
  row("styleWidth").append(width);

  if (hasChannel) {
    const fill = input("checkbox", "style-fill");
    fill.checked = first.fillBackground;
    row("styleFill").append(fill);
    const bg = colorRow("styleBgColor", "style-bg", first.backgroundColor);
    const trans = input("range", "style-trans");
    trans.min = "0"; trans.max = "100"; trans.step = "5";
    trans.value = String(first.transparency);
    const value = el("span", "val", `${first.transparency}%`);
    trans.oninput = () => { value.textContent = `${trans.value}%`; };
    const transRow = row("styleTransparency");
    transRow.append(trans, value);
    // Fill off means these two rows do nothing: grey them out instead of
    // leaving the user wondering why the band is still there.
    const syncFillRows = (): void => {
      bg.row.classList.toggle("disabled", !fill.checked);
      transRow.classList.toggle("disabled", !fill.checked);
    };
    fill.onchange = () => { syncFillRows(); previewStyle(); };
    syncFillRows();
    if (hasMulti) {
      const channels = input("number", "style-channels");
      channels.min = "1"; channels.max = "50"; channels.step = "1";
      channels.value = String(first.channelCount);
      row("styleChannels").append(channels);
    }
  }
  // Live preview: every edit repaints the selection immediately, so 关闭填充 /
  // 改颜色 no longer needs an extra click to become visible.
  root.oninput = previewStyle;
  root.onchange = previewStyle;
  $<HTMLDialogElement>("style-dialog").showModal();
  main.hex.focus();
  main.hex.select();
}

/** A full `#rrggbb` or null while the user is still typing one. */
function readHexColor(id: string): string | null {
  const value = $<HTMLInputElement>(id)?.value.trim() ?? "";
  return /^#[0-9a-f]{6}$/i.test(value) ? value : null;
}

/** The style dialog's current controls as a patch. A half-typed colour is left
 *  out, so previewing never flashes an unintended default. */
function stylePatchFromForm(): StylePatch {
  const patch: StylePatch = {
    lineStyle: $<HTMLInputElement>("style-line").value as StylePatch["lineStyle"],
    width: Math.max(1, Math.min(12, Math.floor(Number($<HTMLInputElement>("style-width").value) || 1))),
  };
  const color = readHexColor("style-color");
  if (color) patch.color = color;
  const root = $("style-fields");
  if (root.dataset.channel) {
    patch.fillBackground = $<HTMLInputElement>("style-fill").checked;
    const background = readHexColor("style-bg");
    if (background) patch.backgroundColor = background;
    patch.transparency = Math.max(0, Math.min(100, Number($<HTMLInputElement>("style-trans").value) || 0));
    if (root.dataset.multi) {
      patch.channelCount = Math.max(1, Math.min(50, Math.floor(Number($<HTMLInputElement>("style-channels").value) || 2)));
    }
  }
  return patch;
}

function previewStyle(): void {
  if (!stylePane) return;
  applyStyleToDrawings(stylePane.dm, styleIds, stylePatchFromForm());
}

/** Put every drawing back the way the dialog found it. */
function undoStylePreview(): void {
  if (!stylePane) return;
  for (const { id, style } of styleUndo) {
    const d = stylePane.dm.get(id);
    if (d) stylePane.dm.update({ ...d, style } as Drawing);
  }
}

function wireStyle(): void {
  const dialog = $<HTMLDialogElement>("style-dialog");
  $("style-cancel").onclick = () => {
    undoStylePreview();
    dialog.close();
  };
  $("style-reset").onclick = () => {
    // Restore what was there before the dialog opened, then rebuild the
    // controls from that state so the form matches the chart again.
    undoStylePreview();
    flash(t(lang, "styleReverted"));
    dialog.close();
    if (stylePane) openStyleDialog(stylePane);
  };
  $("style-apply").onclick = () => {
    if (!stylePane) return;
    const changed = applyStyleToDrawings(stylePane.dm, styleIds, stylePatchFromForm());
    // Mark the workspace dirty explicitly: the change event covers the live
    // preview, but an apply with no edits still has to survive a restart.
    scheduleSave();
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
          // Two columns (左列 MA1-4，右列 MA5-8): eight stacked rows waste
          // half the dialog; a column-flow grid keeps the numbering order.
          const grid = el("div", "ma-grid");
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
            grid.append(r);
          });
          section.append(grid);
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

  // The pane's bottom bar 更多 opens this dialog; the dialog always edits the
  // active pane's parameters.
  openIndicatorDialog = () => { render(activePane?.state.indicators ?? defaultIndicators()); dialog.showModal(); };
  $("ind-close").onclick = () => dialog.close();
  $("ind-cancel").onclick = () => dialog.close();
  $("ind-reset").onclick = () => render(defaultIndicators());
  $("ind-apply").onclick = () => {
    if (!activePane) return;
    activePane.state.indicators = collect();
    activePane.applyIndicators();
    dialog.close();
  };
}

/**
 * One input row serves three providers: East Money needs nothing, the custom
 * API needs a URL template, the AKShare bridge needs its local address. The
 * label, placeholder and visibility of the hint / test button follow the
 * selection, so the pane never shows a field that does not apply.
 */
function syncDataSourceFields(): void {
  const select = $<HTMLSelectElement>("data-provider");
  const input = $<HTMLInputElement>("data-url");
  const label = $("data-url-label");
  const provider = select.value;
  const isAkshare = provider === "akshare";
  const isCustom = provider === "custom";
  label.dataset.i18n = isCustom ? "dataSourceUrlTemplate" : "akshareAddress";
  label.textContent = t(lang, label.dataset.i18n);
  $("data-akshare-hint").hidden = !isAkshare;
  $<HTMLButtonElement>("data-test").hidden = !isAkshare;
  input.disabled = !isAkshare && !isCustom;
  input.placeholder = isAkshare ? AKSHARE_DEFAULT_BASE : isCustom ? t(lang, "dataSourcePlaceholder") : "";
  input.value = isAkshare ? dataSource.akshareBase : isCustom ? dataSource.apiTemplate : "";
  $("data-test-status").hidden = true;
}

/** K线文件导入导出（设置 → 数据）。导入的行与本地 K 线库合并：新数据覆盖
 *  重叠时间戳，本地独有老数据保留——无论数据源当次回答多短，图不再变短。 */
function wireKlineIo(): void {
  const tauri = (window as unknown as { __TAURI__?: { core?: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> } } }).__TAURI__?.core;
  const dirEl = $("data-dir");
  dirEl.textContent = tauri ? "…" : t(lang, "dataDirBrowser");
  if (tauri) {
    void tauri.invoke<string>("kline_data_dir").then((p) => { dirEl.textContent = p; }).catch(() => {});
    dirEl.title = t(lang, "dataStoragePath");
  }

  $("kline-import").onclick = () => $<HTMLInputElement>("klineFile").click();
  $<HTMLInputElement>("klineFile").onchange = async () => {
    const input = $<HTMLInputElement>("klineFile");
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const pane = activePane;
    if (!pane) { flash(t(lang, "klineNeedPane")); return; }
    try {
      let parsed;
      if (/\.xlsx$/i.test(file.name)) {
        const XLSX = await import("xlsx");
        const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array" });
        const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" }) as unknown[][];
        parsed = parseCandleGrid(grid);
      } else {
        parsed = parseCandleFile(await file.text());
      }
      if (!parsed.candles.length) { flash(t(lang, "klineImportNone")); return; }
      saveKline(pane.state.symbol, pane.state.period, pane.state.adjust, parsed.candles);
      void pane.applyData();
      flash(t(lang, "klineImported", { n: parsed.candles.length, skip: parsed.skipped }));
    } catch (err) {
      flash(t(lang, "klineImportFail", { msg: friendlyDataError(err) }));
    }
  };

  $("kline-export").onclick = () => {
    const pane = activePane;
    if (!pane) return;
    // Export the union: stored full history + whatever this pane holds.
    const full = mergeCandles(loadKline(pane.state.symbol, pane.state.period, pane.state.adjust), pane.candles);
    if (!full.length) { flash(t(lang, "klineImportNone")); return; }
    const intraday = pane.state.period.unit === "m" || pane.state.period.unit === "h";
    const url = URL.createObjectURL(new Blob(["\ufeff" + candlesToCsv(full, intraday)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `kline_${displayCode(pane.state.symbol)}_${pane.state.period.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash(t(lang, "klineExported", { n: full.length }));
  };
}

/** 自选导入（侧栏 ⇩）：东财客户端导出的 xlsx/csv（有 代码 或 名称 列即可），
 *  代码优先、名称兜底匹配，识别结果进一个以文件名命名的新分组。 */
function wireWatchImport(): void {
  $("import-watchlist").onclick = () => $<HTMLInputElement>("watchFile").click();
  $<HTMLInputElement>("watchFile").onchange = async () => {
    const input = $<HTMLInputElement>("watchFile");
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    flash(t(lang, "watchImporting"));
    try {
      let rows: WatchRow[] = [];
      if (/\.xlsx?$/i.test(file.name)) {
        const XLSX = await import("xlsx");
        const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array" });
        const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" }) as unknown[][];
        rows = parseWatchGrid(grid);
      } else {
        rows = parseWatchTable(await file.text());
      }
      const matches = await matchWatchRows(rows);
      const hits = matches.filter((m) => m.symbol);
      if (!hits.length) { flash(t(lang, "watchImportNone")); return; }
      const base = (file.name.replace(/\.[^.]+$/, "").trim() || t(lang, "importedGroup")).slice(0, 20);
      const group = addGroup(watchlist, base);
      for (const m of hits) if (m.symbol) addToGroup(watchlist, group.id, m.symbol.code);
      saveWatchlist(watchlist);
      renderWatchlist();
      refreshQuotes();
      scheduleSave();
      flash(t(lang, "watchImported", { n: hits.length, skip: matches.length - hits.length }));
    } catch (err) {
      flash(t(lang, "klineImportFail", { msg: friendlyDataError(err) }));
    }
  };
}

function wireDataSource(): void {
  const input = $<HTMLInputElement>("data-url");
  const select = $<HTMLSelectElement>("data-provider");
  const status = $("data-test-status");
  select.value = dataSource.provider;
  syncDataSourceFields();
  select.onchange = () => syncDataSourceFields();

  $<HTMLButtonElement>("data-test").onclick = async () => {
    const button = $<HTMLButtonElement>("data-test");
    button.disabled = true;
    status.hidden = false;
    status.className = "dav-status";
    status.textContent = t(lang, "akshareTesting");
    const probe = await probeAkshare(input.value);
    status.className = `dav-status ${probe.ok ? "ok" : "err"}`;
    status.textContent = probe.ok
      ? t(lang, "akshareOk", { engine: probe.engine ?? "akshare" })
      : t(lang, "akshareFail", { msg: probe.message });
    button.disabled = false;
  };

  $("data-apply").onclick = () => {
    const provider = select.value as DataSourceProvider;
    const value = input.value.trim();
    dataSource = normalizeDataSource({
      provider,
      apiTemplate: provider === "custom" ? value : dataSource.apiTemplate,
      akshareBase: provider === "akshare" ? value : dataSource.akshareBase,
    });
    saveDataSource(dataSource);
    syncDataSourceFields();
    // Saving the settings is the user asking for a fresh attempt, so drop the
    // "East Money is down" memo instead of serving Tencent for another 5 minutes.
    resetEastmoneyCircuit();
    for (const p of panes) void p.applyData();
    renderSearchResults();
    const msg = provider === "eastmoney"
      ? "dataSourceEastmoney"
      : provider === "akshare" ? "dataSourceAkshareOK" : "dataSourceOK";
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
  $("github").setAttribute("href", "https://github.com/SteveKazer/KLineStudio");
  $("github").innerHTML = `${ICONS.github} GitHub`;
  // Contact mirrors the repo link for now: one address to keep in sync.
  $("contact").setAttribute("href", "https://github.com/SteveKazer/KLineStudio");
  // A desktop webview swallows `target="_blank"` (Tauri denies new windows), so
  // the About page's GitHub link "did nothing" there. Route the click through
  // the opener plugin, which hands the URL to the system browser.
  const openExternal = (a: HTMLAnchorElement): void => {
    a.addEventListener("click", (e) => {
      const href = a.getAttribute("href") ?? "";
      if (!href || href.startsWith("#")) return;
      const host = window as unknown as { __TAURI__?: { opener?: { openUrl(url: string): Promise<void> } } };
      const opener = host.__TAURI__?.opener;
      if (!opener) return; // plain browser: let the anchor do its job
      e.preventDefault();
      void opener.openUrl(href).catch(() => {});
    });
  };
  openExternal($<HTMLAnchorElement>("github"));
  openExternal($<HTMLAnchorElement>("contact"));

  /* ── 检测更新 ───────────────────────────────────────────────────────────────
   * The desktop release workflow publishes every build under a `desktop-vX.Y.Z`
   * tag, so the newest release tag IS the newest version. Manual check is a
   * button; auto update (off by default) runs the same check once per launch.
   * The single-file portable exe and the NSIS installer take different paths:
   * the installer keeps the release-page jump, the portable build links the
   * matching portable asset directly (no digging through the asset list). */
  const RELEASES_URL = "https://api.github.com/repos/SteveKazer/KLineStudio/releases/latest";
  type ReleaseInfo = { version: string; url: string; portableUrl?: string };

  async function fetchLatestDesktopRelease(): Promise<ReleaseInfo | null> {
    const res = await fetch(RELEASES_URL, { headers: { Accept: "application/vnd.github+json" } });
    if (res.status === 404) return null; // no release published yet
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json() as { tag_name?: unknown; html_url?: unknown; assets?: unknown };
    const match = /^desktop-v(\d[\w.]*)$/i.exec(String(body.tag_name ?? "").trim());
    if (!match) return null;
    // The portable download is a direct asset link; x64 is what almost every
    // user runs, so it wins when both architectures are attached.
    let portableUrl: string | undefined;
    for (const raw of Array.isArray(body.assets) ? body.assets : []) {
      const asset = raw as { name?: unknown; browser_download_url?: unknown };
      const name = String(asset.name ?? "");
      const url = String(asset.browser_download_url ?? "");
      if (!url || !/-portable\.exe$/i.test(name)) continue;
      if (!portableUrl || /-x64-portable\.exe$/i.test(name)) portableUrl = url;
    }
    return { version: match[1], url: String(body.html_url ?? "https://github.com/SteveKazer/KLineStudio/releases"), portableUrl };
  }

  /** portable = single-file exe (no uninstaller beside it), installer = NSIS
   *  setup. Only the desktop shell knows; a plain browser tab is "installer". */
  let appKind: "installer" | "portable" = "installer";
  {
    const tauri = (window as unknown as { __TAURI__?: { core?: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> } } }).__TAURI__?.core;
    if (tauri) void tauri.invoke<string>("kline_app_kind").then((kind) => { appKind = kind === "portable" ? "portable" : "installer"; }).catch(() => {});
  }

  function isNewerVersion(remote: string, current: string): boolean {
    const parts = (src: string): number[] => src.split(/[.\-+_]/).map((n) => Number.parseInt(n, 10) || 0);
    const a = parts(remote);
    const b = parts(current);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = (a[i] ?? 0) - (b[i] ?? 0);
      if (diff) return diff > 0;
    }
    return false;
  }

  const updateStatus = $("update-status");
  const reportUpdate = (ok: boolean, text: string): void => {
    updateStatus.hidden = false;
    updateStatus.className = `dav-status ${ok ? "ok" : "err"}`;
    updateStatus.textContent = text;
  };

  async function checkForUpdates(notifyWhenCurrent: boolean): Promise<void> {
    reportUpdate(true, t(lang, "updateChecking"));
    try {
      const release = await fetchLatestDesktopRelease();
      if (!release) {
        if (notifyWhenCurrent) reportUpdate(false, t(lang, "updateNone"));
        return;
      }
      if (!isNewerVersion(release.version, VERSION)) {
        if (notifyWhenCurrent) reportUpdate(true, t(lang, "updateLatest", { v: VERSION }));
        return;
      }
      // 便携版：直接给同架构便携包的下载链接；安装版：保持原样跳转发布页。
      const isPortable = appKind === "portable" && !!release.portableUrl;
      const link = document.createElement("a");
      link.href = isPortable ? release.portableUrl! : release.url;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = t(lang, isPortable ? "updateFoundPortable" : "updateFound", { v: release.version });
      openExternal(link);
      updateStatus.hidden = false;
      updateStatus.className = "dav-status ok";
      updateStatus.replaceChildren(link);
      flash(t(lang, isPortable ? "updateFoundPortable" : "updateFound", { v: release.version }));
    } catch (err) {
      reportUpdate(false, t(lang, "updateFailed", { msg: (err as Error).message }));
    }
  }

  $("check-update").onclick = () => void checkForUpdates(true);
  const autoUpdateBox = $<HTMLInputElement>("auto-update");
  autoUpdateBox.checked = prefs.autoUpdate === true;
  autoUpdateBox.onchange = () => {
    prefs.autoUpdate = autoUpdateBox.checked;
    savePrefs();
    flash(t(lang, autoUpdateBox.checked ? "autoUpdateOn" : "autoUpdateOff"));
  };
  if (prefs.autoUpdate) window.setTimeout(() => void checkForUpdates(false), 8000);

  const settingsDialog = $<HTMLDialogElement>("settings-dialog");
  const navItems = Array.from(settingsDialog.querySelectorAll<HTMLButtonElement>(".nav-item"));
  const settingsPanes = Array.from(settingsDialog.querySelectorAll<HTMLElement>(".settings-pane"));
  const showSettingsPane = (name: string): void => {
    for (const b of navItems) b.classList.toggle("active", b.dataset.pane === name);
    for (const s of settingsPanes) s.hidden = s.dataset.pane !== name;
  };
  for (const b of navItems) b.onclick = () => showSettingsPane(b.dataset.pane ?? "general");

  openSettings = (paneName = "general") => {
    $<HTMLSelectElement>("data-provider").value = dataSource.provider;
    syncDataSourceFields();
    $<HTMLSelectElement>("settings-language").value = lang;
    const saved = loadWebDavConfig();
    $<HTMLInputElement>("dav-url").value = saved.url;
    $<HTMLInputElement>("dav-path").value = saved.path;
    $<HTMLInputElement>("dav-user").value = saved.user;
    $<HTMLInputElement>("dav-password").value = saved.password;
    refreshShortcutPanel();
    syncAppearanceControls();
    showSettingsPane(paneName);
    if (!settingsDialog.open) settingsDialog.showModal();
  };

  const syncAppearanceControls = (): void => {
    for (const b of settingsDialog.querySelectorAll<HTMLButtonElement>("#theme-picker .theme-opt")) {
      b.classList.toggle("on", (b.dataset.themeValue ?? "system") === prefs.theme);
    }
    $<HTMLInputElement>("tooltips-enabled").checked = prefs.tooltips;
  };

  $("settings-btn").onclick = () => openSettings?.("general");
  $("settings-close").onclick = () => settingsDialog.close();

  for (const b of settingsDialog.querySelectorAll<HTMLButtonElement>("#theme-picker .theme-opt")) {
    b.onclick = () => {
      const value = b.dataset.themeValue;
      prefs.theme = value === "light" || value === "dark" ? value : "system";
      savePrefs();
      applyTheme();
      syncAppearanceControls();
      scheduleSave();
    };
  }

  $<HTMLInputElement>("tooltips-enabled").onchange = (e) => {
    prefs.tooltips = (e.target as HTMLInputElement).checked;
    if (!prefs.tooltips) hideTooltip();
    savePrefs();
    scheduleSave();
  };

  // The keyboard switch is live: no reload, no lost drawings.
  $<HTMLInputElement>("shortcut-enabled").onchange = (e) => {
    prefs.keyboard = (e.target as HTMLInputElement).checked;
    savePrefs();
    for (const p of panes) p.dm.setKeyboard(prefs.keyboard);
    refreshShortcutPanel();
    scheduleSave();
    flash(t(lang, "keyboardSaving"));
  };

  $("reset-workspace").onclick = async () => {
    if (!(await askConfirm({
      title: t(lang, "resetWorkspace"),
      note: t(lang, "resetWorkspaceConfirm"),
      ok: t(lang, "ok"),
      cancel: t(lang, "cancel"),
    }))) return;
    resetting = true;
    window.clearTimeout(saveTimer);
    clearLocalWorkspace();
    try { localStorage.removeItem("lwcd.watchlist"); } catch { /* optional */ }
    watchlist = defaultWatchlist();
    saveWatchlist(watchlist);
    window.location.reload();
  };

  $("add-group").onclick = async () => {
    const name = await askText({
      title: t(lang, "newGroup"),
      value: "",
      ok: t(lang, "ok"),
      cancel: t(lang, "cancel"),
      at: { ...lastPointer },
    });
    if (name == null) return;
    addGroup(watchlist, name || t(lang, "newGroup"));
    renderWatchlist();
    scheduleSave();
  };
  refreshShortcutPanel();

  // The channel count is asked when the multi-channel tool is selected, not
  // kept in the top bar.
  lwcd.setDefaultStyleOverride((kind) =>
    kind === "multi-channel"
      ? { ...lwcd.factoryStyleFor(kind), channelCount }
      : undefined,
  );

  $("new-pane").onclick = () => { const p = createPane(); flash(`${symbolName(p.state.symbol, lang)} · ${t(lang, "symbol")}: ${displayCode(p.state.symbol)}`); };
  const gapsToggle = $<HTMLInputElement>("gaps-on");
  const gapCountInput = $<HTMLInputElement>("gap-count");
  const applyGaps = () => {
    const count = Math.max(1, Math.min(3, Number(gapCountInput.value) || 3));
    gapCountInput.value = String(count);
    for (const p of panes) { p.state.gapsOn = gapsToggle.checked; p.state.gapCount = count; p.applyGaps(); }
    scheduleSave();
  };
  gapsToggle.onchange = applyGaps;
  gapCountInput.onchange = applyGaps;

  const invertBtn = $("invert");
  invertBtn.onclick = () => {
    if (!panes.length) return;
    const next = !panes[0].state.invert;
    invertBtn.classList.toggle("active", next);
    for (const p of panes) { p.state.invert = next; p.applyInvert(); }
    scheduleSave();
  };

  $<HTMLSelectElement>("adjust-select").onchange = (e) => {
    if (!activePane) return;
    activePane.state.adjust = (e.target as HTMLSelectElement).value as AdjustMode;
    refreshAdjustHint();
    void activePane.applyData();
    scheduleSave();
  };


  $<HTMLSelectElement>("language").onchange = (e) => setLanguage((e.target as HTMLSelectElement).value === "en" ? "en" : "zh");
  $<HTMLSelectElement>("settings-language").onchange = (e) => setLanguage((e.target as HTMLSelectElement).value === "en" ? "en" : "zh");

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

  const main = $("main");
  const sidebar = $("sidebar");
  const edge = $("sidebar-edge");
  const peekOn = (): boolean => main.classList.contains("side-peek");
  const peek = (on: boolean): void => { main.classList.toggle("side-peek", on); };
  $("side-toggle").onclick = () => {
    sidebarCollapsed = !sidebarCollapsed;
    prefs.sidebarCollapsed = sidebarCollapsed;
    savePrefs();
    main.classList.toggle("side-collapsed", sidebarCollapsed);
    peek(false);
    $("side-toggle").textContent = sidebarCollapsed ? "›" : "«";
    scheduleSave();
  };
  // Hover intent: the edge strip opens the panel, and it only folds again once
  // the pointer has actually left the panel for a moment. Leaving the 6px strip
  // is not "leaving" - the panel slides over it, which used to make the panel
  // vanish the instant it appeared.
  const PEEK_HOLD = 620;
  const PEEK_EDGE = 8;
  const peekShow = (): void => {
    if (!sidebarCollapsed) return;
    clearTimeout(peekTimer);
    if (!peekOn()) peek(true);
  };
  const peekHideSoon = (): void => {
    if (!sidebarCollapsed || !peekOn()) return;
    clearTimeout(peekTimer);
    peekTimer = window.setTimeout(() => peek(false), PEEK_HOLD);
  };
  document.addEventListener("pointermove", (e) => {
    if (!sidebarCollapsed) { clearTimeout(peekTimer); peek(false); return; }
    const right = peekOn() ? sidebar.getBoundingClientRect().right : PEEK_EDGE;
    if (e.clientX <= right) peekShow();
    else peekHideSoon();
  }, { passive: true });
  edge.addEventListener("pointerenter", peekShow);
  sidebar.addEventListener("pointerenter", peekShow);

  document.addEventListener("pointerdown", (e) => {
    lastPointer.x = e.clientX;
    lastPointer.y = e.clientY;
    const target = e.target as HTMLElement;
    if (!contextMenu.hidden && !contextMenu.contains(target)) hideContextMenu();
    for (const pane of panes) {
      if (pane.symbolPanel.hidden) continue;
      if (!pane.symbolPanel.contains(target) && !pane.symbolSelect.contains(target)) closeSymbolPanel(pane);
    }
    if (flyout.hidden) return;
    if (!flyout.contains(target) && !openBtn?.contains(target)) closeFlyout();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeFlyout();
    hideContextMenu();
    closeGroupPicker();
    for (const pane of panes) closeSymbolPanel(pane);
    searchOpen = false;
    $("search-results").hidden = true;
  });
  railHover();
  wireSymbolSearch();
  wireWebDav();
  wireIndicators();
  wireStyle();
  wireDataSource();
  wireKlineIo();
  wireWatchImport();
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
  const config = (): WebDavConfig => ({ url: url.value.trim(), path: path.value.trim(), user: user.value, password: password.value, auto: loadWebDavConfig().auto === true });

  /** The test result stays next to the buttons, and is repeated in the status
   *  bar so it is visible even when the dialog is tall. */
  const report = (ok: boolean, text: string): void => {
    const box = $("dav-status");
    box.textContent = text;
    box.className = `dav-status ${ok ? "ok" : "err"}`;
    box.hidden = false;
    flash(text);
  };

  $("dav-test").onclick = async () => {
    const cfg = config();
    if (!cfg.url) { report(false, t(lang, "webdavMissing")); return; }
    saveWebDavConfig(cfg);
    const box = $("dav-status");
    box.hidden = false;
    box.className = "dav-status";
    box.textContent = t(lang, "webdavTesting");
    try {
      const res = await webDavTest(cfg);
      if (res.ok) {
        report(true, t(lang, "webdavTestOk", { status: String(res.status ?? 207) }));
      } else if (res.reason === "auth") {
        report(false, t(lang, "webdavTestAuth", { status: String(res.status ?? 401) }));
      } else if (res.reason === "cors") {
        report(false, t(lang, "webdavTestCors"));
      } else if (res.reason === "http") {
        report(false, t(lang, "webdavTestHttp", { status: String(res.status ?? 0) }));
      } else {
        report(false, t(lang, "webdavTestNetwork"));
      }
    } catch (err) {
      report(false, t(lang, "webdavFailed", { msg: (err as Error).message }));
    }
  };

  $("dav-upload").onclick = async () => {
    const cfg = config();
    saveWebDavConfig(cfg);
    const box = $("dav-status");
    box.hidden = false;
    box.className = "dav-status";
    box.textContent = t(lang, "webdavUploading");
    try {
      const res = await webDavPut(cfg, buildSnapshot());
      // Say where the file went: "上传没用" usually meant the server took the
      // file somewhere the user was not looking.
      report(true, t(lang, "webdavUploaded", { url: res.url, status: String(res.status) }));
      $<HTMLDialogElement>("settings-dialog").close();
    } catch (err) {
      report(false, t(lang, "webdavFailed", { msg: (err as Error).message }));
    }
  };
  $("dav-download").onclick = async () => {
    const cfg = config();
    if (!cfg.url || !cfg.path) { flash(t(lang, "webdavMissing")); return; }
    saveWebDavConfig(cfg);
    try { restoreSnapshot(await webDavGet(cfg)); $<HTMLDialogElement>("settings-dialog").close(); flash(t(lang, "webdavLoaded")); }
    catch (err) { flash(t(lang, "webdavFailed", { msg: (err as Error).message })); }
  };

  // 自动同步: off until the user turns it on, and it needs a full config first.
  const autoBox = $<HTMLInputElement>("dav-auto");
  const syncStatus = $("dav-sync-status");
  const refreshAuto = (): void => {
    autoBox.checked = loadWebDavConfig().auto === true;
  };
  refreshAuto();
  autoBox.onchange = () => {
    const cfg = config();
    cfg.auto = autoBox.checked;
    saveWebDavConfig(cfg);
    if (autoBox.checked && (!cfg.url.trim() || !cfg.path.trim())) {
      report(false, t(lang, "webdavMissing"));
      autoBox.checked = false;
      saveWebDavConfig({ ...cfg, auto: false });
      return;
    }
    flash(t(lang, autoBox.checked ? "webdavAutoOn" : "webdavAutoOff"));
  };
  syncStatus.textContent = "";
}

/** Frameless Electron window: the page draws its own title bar and buttons. */
type DesktopShell = {
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  onMaximizeChange?(cb: (maximized: boolean) => void): void;
  platform?: string;
};

/** The desktop shell, whichever one is hosting us: the Electron preload
 *  (`window.klineDesktop`) or Tauri 2 (`window.__TAURI__.core.invoke`). */
function desktopShell(): DesktopShell | null {
  const host = window as unknown as {
    klineDesktop?: DesktopShell;
    __TAURI__?: { core?: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> } };
  };
  if (host.klineDesktop) return host.klineDesktop;
  const tauri = host.__TAURI__?.core;
  if (!tauri) return null;
  const call = (action: string): void => {
    void tauri.invoke("kline_window", { action }).catch(() => {});
  };
  return {
    platform: "tauri",
    minimize: () => call("minimize"),
    toggleMaximize: () => call("toggle-maximize"),
    close: () => call("close"),
    onMaximizeChange: (cb) => {
      let last = false;
      const sync = (): void => {
        void tauri.invoke<boolean>("kline_is_maximized").then((maximized) => {
          if (maximized !== last) {
            last = maximized;
            cb(maximized);
          }
        }).catch(() => {});
      };
      window.addEventListener("resize", sync);
      sync();
    },
  };
}

function wireDesktop(): void {
  const api = desktopShell();
  if (!api) return;
  document.body.classList.add("desktop");
  $("titlebar").hidden = false;
  $("win-min").onclick = () => api.minimize();
  $("win-max").onclick = () => api.toggleMaximize();
  $("win-close").onclick = () => api.close();
  // Tauri already turns a double click on a drag region into maximize/restore;
  // binding it here too would toggle twice and appear to do nothing.
  if (api.platform !== "tauri") {
    $("titlebar").addEventListener("dblclick", (e) => {
      if (!(e.target as HTMLElement).closest(".tb-btn")) api.toggleMaximize();
    });
  }
  api.onMaximizeChange?.((maximized) => {
    $("win-max").textContent = maximized ? "❐" : "□";
    $("win-max").title = t(lang, maximized ? "restoreWindow" : "maximizeWindow");
  });
}

async function main(): Promise<void> {
  const savedLang = localStorage.getItem("lwcd.lang");
  if (savedLang === "zh" || savedLang === "en") lang = savedLang;
  // Paint the chrome before the first pane is created: createChart reads the
  // chart colours from the same variables.
  applyTheme();
  window.matchMedia?.("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (prefs.theme === "system") applyTheme();
  });
  watchlist = loadWatchlist();
  wireDesktop();
  wireShell();
  // Everything the user drew or configured comes back after a restart.
  const saved = loadLocalWorkspace();
  let restored = false;
  if (saved) {
    try {
      restoreSnapshot(parseSnapshot(saved), true);
      restored = true;
    } catch {
      restored = false;
    }
  }
  if (!restored) {
    createPane();
    applyLanguage();
  }
  $("main").classList.toggle("side-collapsed", sidebarCollapsed);
  // Watchlist quotes: once at start, then a short poll while the window is
  // visible. Only the numbers are repainted, so this stays cheap.
  refreshQuotes();
  window.setInterval(() => {
    if (!document.hidden) refreshQuotes();
  }, 5_000);
  // Deep link (#settings / #settings-shortcuts) used by docs and screenshots.
  const hash = location.hash.replace(/^#/, "");
  if (hash.startsWith("settings")) openSettings?.(hash.split("-")[1] ?? "general");
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveNow(); });
  window.addEventListener("pagehide", () => saveNow());
  Object.assign(window, {
    __wb: {
      panes,
      getWatchlist: () => watchlist,
      getDataSource: () => dataSource,
      getRecent: () => recentSymbols,
      getLabelFormatter: () => makeLabelFormatter(lang),
      getPrefs: () => prefs,
      saveNow,
      setPeriodSync,
    },
  });
}

void main();
