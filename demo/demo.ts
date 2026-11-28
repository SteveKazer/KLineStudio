/*
 * Demo workbench for DrawingManager.
 *
 * Adds an East Money style chart terminal on top of the fork: period switcher
 * (including custom periods), multiple symbol panes, inverted K-line view,
 * recent gap boxes, local JSON import/export, WebDAV sync and zh/en UI.
 *
 * `window.dm` / `window.chart` / `window.series` always point at the active
 * pane; `window.lwcd` is the library module. `window.autoText` can answer the
 * text editor request without showing the editor, for scripted checks.
 */
import { CandlestickSeries, createChart, type IChartApi, type ISeriesApi } from "lightweight-charts";
import * as lwcd from "../src";
import { cacheImage, decodeImage, DrawingManager, isAnchorable, VERSION, type Drawing, type DrawingKind, type MagnetMode, type NewDrawing } from "../src";
import { ICONS } from "./icons";
import { TOOL_COUNT, TOOL_GROUPS, type ToolEntry } from "./tool-groups";
import {
  customPeriod, makeCandles, parseRawCsv, periodFromId, PRESET_PERIODS, SYMBOLS,
  type Candle, type PeriodSpec, type PeriodUnit, type RawCandle,
} from "./data";
import { groupName, placementText, systemLang, t, type Lang } from "./i18n";
import { GapOverlay } from "./gaps";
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
};

type Pane = {
  id: string;
  root: HTMLElement;
  chartWrap: HTMLElement;
  chart: IChartApi;
  series: ISeriesApi<"Candlestick">;
  dm: DrawingManager;
  gapOverlay: GapOverlay;
  state: PaneState;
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
  applyData: () => void;
  applyInvert: () => void;
  applyGaps: () => void;
  snapshot: () => PaneSnapshot;
};

const TOOLS = new Map<string, ToolEntry & { group: string }>();
for (const g of TOOL_GROUPS) for (const s of g.sections) for (const t0 of s.tools) TOOLS.set(t0.kind, { ...t0, group: g.title });
TOOLS.set("font-icon", { kind: "font-icon", title: "Emoji", placement: "1 click", group: "emoji" });

const EMOJIS = ["🚀", "📈", "📉", "💰", "💵", "🔥", "⚡", "🎯", "✅", "❌", "⚠️", "⭐", "🔔", "⏰", "💡", "📌",
  "🐂", "🐻", "🐳", "🦄", "👍", "👎", "👀", "💎", "😀", "😎", "🤔", "😱", "🤯", "🥳", "😭", "🙏"];

let lang: Lang = systemLang();
let rawRows: RawCandle[] = [];
let activePane: Pane | null = null;
const panes: Pane[] = [];

let magnetMode: Exclude<MagnetMode, "off"> = "weak";
let magnetOn = false;
let keep = false;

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
let openBtn: HTMLElement | null = null;

const autoText = (): string | undefined => (window as unknown as { autoText?: string }).autoText;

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
    hint.innerHTML = t(lang, "toolHint", { title: entry.title, placement: placementText(lang, entry.placement) });
  } else if (dm?.selection().length) {
    hint.innerHTML = t(lang, "selectionHint");
  } else {
    hint.innerHTML = t(lang, "defaultHint");
  }
}

function refreshCount(): void {
  const n = activePane?.dm.drawings().length ?? 0;
  $("count").textContent = t(lang, "count", { n, total: TOOL_COUNT });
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

function hideTooltip(): void {
  tooltip.hidden = true;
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

function flyItem(labelText: string, hintText: string, tip: string, onClick: () => void, active = false): HTMLButtonElement {
  const b = el("button", `fly-item${active ? " active" : ""}`);
  b.append(el("span", "", labelText));
  if (hintText) b.append(el("span", "hint", hintText));
  b.dataset.tip = tip;
  b.onclick = () => { closeFlyout(); onClick(); };
  return b;
}

function hideContextMenu(): void {
  contextMenu.hidden = true;
}

function openContextMenu(x: number, y: number, pane: Pane): void {
  contextMenu.hidden = true;
  const ids = pane.dm.selection();
  contextMenu.replaceChildren();
  if (!ids.length) {
    contextMenu.append(flyItem(t(lang, "selectFirst"), "", t(lang, "selectFirst"), () => {}));
  } else {
    contextMenu.append(flyItem(t(lang, "copy"), "Ctrl + drag", t(lang, "copy"), () => {
      const data = pane.series.data();
      const step = data.length > 1 ? Number(data[data.length - 1].time) - Number(data[data.length - 2].time) : 86400;
      for (const id of ids) {
        const d = pane.dm.get(id);
        if (!d || d.locked) continue;
        const { id: _id, ...rest } = d as Drawing;
        const points = (rest as unknown as { points: Array<Record<string, unknown>> }).points;
        const copy = {
          ...rest,
          points: points.map((p) => ({ ...p, time: Number(p.time) + step * 5 })),
        } as NewDrawing;
        pane.dm.add(copy);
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
  if (activePane === pane) return;
  activePane?.root.classList.remove("active");
  activePane = pane;
  pane.root.classList.add("active");
  Object.assign(window, { dm: pane.dm, chart: pane.chart, series: pane.series, gapOverlay: pane.gapOverlay });
  closeFlyout();
  refreshRail();
  refreshHint();
  refreshCount();
}

function unitOptions(langNow: Lang): Array<[PeriodUnit, string]> {
  return langNow === "zh"
    ? [["m", "分"], ["h", "小时"], ["d", "日"], ["w", "周"], ["mo", "月"]]
    : [["m", "min"], ["h", "hour"], ["d", "day"], ["w", "week"], ["mo", "month"]];
}

function refreshPaneHeader(pane: Pane, index: number): void {
  pane.nameEl.textContent = t(lang, "pane", { n: index + 1 });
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
    if (kind === "image") { $<HTMLInputElement>("imageFile").click(); return; }
    if (!activePane) return;
    activePane.dm.setTool(kind as DrawingKind);
    const entry = TOOLS.get(kind);
    if (entry) flash(`${entry.title} · ${placementText(lang, entry.placement)} · ${t(lang, "clickHint")}`);
  };

  cursorBtn = railBtn(ICONS.cursor, t(lang, "cursor"), `${t(lang, "cursor")} · ${t(lang, "clickHint")}`);
  cursorBtn.onclick = () => { closeFlyout(); activePane?.dm.setTool(null); };

  for (const g of TOOL_GROUPS) {
    const titleText = groupName(lang, g.title);
    const b = railBtn(ICONS[g.title] ?? ICONS.cursor, titleText, titleText, true);
    groupBtns.set(g.title, b);
    b.onclick = () => openFlyout(b, (f) => {
      for (const s of g.sections) {
        f.append(el("div", "fly-head", s.header ?? titleText));
        for (const tool of s.tools) {
          const tip = `${tool.title} · ${placementText(lang, tool.placement)} · ${t(lang, "clickHint")}`;
          f.append(flyItem(tool.title, placementText(lang, tool.placement), tip, () => arm(tool.kind), activePane?.dm.tool() === tool.kind));
        }
      }
    });
  }

  const emojiBtn = railBtn(ICONS.emoji, t(lang, "emojis"), t(lang, "emojis"), true);
  groupBtns.set("emoji", emojiBtn);
  emojiBtn.onclick = () => openFlyout(emojiBtn, (f) => {
    f.append(el("div", "fly-head", t(lang, "emojis")));
    const grid = el("div", "emoji-grid");
    for (const e of EMOJIS) {
      const b = el("button", "", e);
      b.onclick = () => { closeFlyout(); activePane?.dm.setTool("font-icon" as DrawingKind, { glyph: e }); };
      grid.append(b);
    }
    f.append(grid);
  });
  sep();

  magnetBtn = railBtn(ICONS.magnet, t(lang, "magnet"), t(lang, "magnet"), true);
  const refreshMagnet = () => {
    magnetBtn.classList.toggle("active", magnetOn);
    const text = `${t(lang, "magnet")}: ${magnetOn ? (magnetMode === "weak" ? t(lang, "weakMagnet") : t(lang, "strongMagnet")) : "off"}`;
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
    if (title === group && kind) b.title = `${groupName(lang, title)}: ${TOOLS.get(kind)?.title ?? kind}`;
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

function refreshSelbar(pane: Pane): void {
  const { selbar, dm } = pane;
  const ds = dm.selection().map((id) => dm.get(id)).filter((d): d is Drawing => !!d);
  selbar.hidden = ds.length === 0;
  if (!ds.length) return;
  selbar.replaceChildren();
  const one = ds.length === 1 ? ds[0] : undefined;
  selbar.append(el("span", "title", one ? TOOLS.get(one.kind)?.title ?? one.kind : `${ds.length} drawings`));
  if (one && isAnchorable(one.kind)) {
    const a = el("button", `tool${one.anchored ? " active" : ""}`, ICONS.anchor);
    a.title = one.anchored ? t(lang, "anchored") : t(lang, "anchor");
    a.onclick = () => dm.toggleAnchored(one.id);
    selbar.append(a);
  }
  const hide = el("button", "tool", ICONS.eyeOff);
  hide.title = t(lang, "hide");
  hide.onclick = () => { for (const d of ds) dm.setHidden(d.id, true); };
  selbar.append(hide);
  const del = el("button", "tool", ICONS.trash);
  del.title = t(lang, "remove");
  del.onclick = () => { for (const d of ds) if (!d.locked) dm.remove(d.id); };
  selbar.append(del);
}

function createPane(initial?: Partial<PaneSnapshot>): Pane {
  const root = el("div", "pane");
  const header = el("div", "pane-header");
  const symbolSelect = el("select", "symbol-select");
  for (const s of SYMBOLS) {
    const o = el("option", "", s);
    o.value = s;
    symbolSelect.append(o);
  }
  const periodSelect = el("select", "period-select");
  for (const p of PRESET_PERIODS) {
    const o = el("option", "", p.label);
    o.value = p.id;
    periodSelect.append(o);
  }
  const customOption = el("option", "", t(lang, "custom"));
  customOption.value = "custom";
  periodSelect.append(customOption);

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
    symbol: SYMBOLS.includes(initial?.symbol as (typeof SYMBOLS)[number]) ? initial!.symbol! : "SPY",
    period: periodFromId(initial?.period?.id ?? "1d"),
    invert: initial?.invert ?? panes[0]?.state.invert ?? false,
    gapsOn: initial?.gapsOn ?? $<HTMLInputElement>("gaps-on").checked,
    gapCount: Math.max(1, Math.min(3, initial?.gapCount ?? 3)),
  };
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
  });
  const keyboardOff = new URLSearchParams(location.search).get("keyboard") === "off";
  const dm = new DrawingManager(chart, series, { magnet: magnetOn ? magnetMode : "off", keyboard: !keyboardOff, touchHitTolerance: 16 });
  dm.setStayInDrawingMode(keep);
  const gapOverlay = new GapOverlay(gapLayer, chart, series);

  const pane = {
    id: initial?.id ?? `pane-${Date.now().toString(36)}-${panes.length}`,
    root, chartWrap, chart, series, dm, gapOverlay, state, candles: [] as Candle[],
    symbolSelect, periodSelect, customWrap, customNum, customUnit, applyBtn, nameEl, selbar, editor,
  } as unknown as Pane;

  pane.applyData = () => {
    pane.candles = makeCandles(rawRows, pane.state.symbol, pane.state.period);
    series.setData(pane.candles);
    const from = Math.max(0, pane.candles.length - 160);
    chart.timeScale().setVisibleLogicalRange({ from, to: pane.candles.length + 12 });
    pane.applyGaps();
  };
  pane.applyInvert = () => {
    chart.applyOptions({ rightPriceScale: { invertScale: pane.state.invert } });
    requestAnimationFrame(() => pane.applyGaps());
  };
  pane.applyGaps = () => gapOverlay.update(pane.candles, pane.state.gapCount, pane.state.gapsOn);
  pane.snapshot = () => ({
    id: pane.id,
    symbol: pane.state.symbol,
    period: pane.state.period,
    invert: pane.state.invert,
    gapsOn: pane.state.gapsOn,
    gapCount: pane.state.gapCount,
    drawings: JSON.parse(dm.exportJSON()) as unknown[],
  });

  if (initial?.drawings?.length) {
    try { dm.importJSON(initial.drawings); } catch { /* Ignore bad snapshot drawings. */ }
  }

  symbolSelect.onchange = () => { pane.state.symbol = symbolSelect.value; pane.applyData(); setActivePane(pane); };
  periodSelect.onchange = () => {
    pane.state.period = periodSelect.value === "custom"
      ? customPeriod(Number(customNum.value) || 5, customUnit.value as PeriodUnit)
      : periodFromId(periodSelect.value);
    refreshPaneHeader(pane, panes.indexOf(pane) + 1);
    pane.applyData();
    setActivePane(pane);
  };
  applyBtn.onclick = () => {
    pane.state.period = customPeriod(Number(customNum.value) || 5, customUnit.value as PeriodUnit);
    refreshPaneHeader(pane, panes.indexOf(pane) + 1);
    pane.applyData();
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
  pane.applyData();
  setActivePane(pane);
  return pane;
}

function destroyPane(pane: Pane, force = false): void {
  if (!force && panes.length <= 1) { flash(t(lang, "defaultHint")); return; }
  pane.gapOverlay.destroy();
  pane.dm.destroy();
  pane.chart.remove();
  pane.root.remove();
  const i = panes.indexOf(pane);
  if (i >= 0) panes.splice(i, 1);
  if (activePane === pane) {
    const next = panes[Math.max(0, i - 1)] ?? panes[0];
    if (next) setActivePane(next);
    else activePane = null;
  }
  refreshAllHeaders();
}

function buildSnapshot(): WorkspaceSnapshot {
  return {
    format: "lwcd-workbench",
    version: 1,
    savedAt: new Date().toISOString(),
    language: lang,
    panes: panes.map((p) => p.snapshot()),
  };
}

function restoreSnapshot(snapshot: WorkspaceSnapshot): void {
  while (panes.length) destroyPane(panes[panes.length - 1], true);
  lang = snapshot.language === "en" ? "en" : "zh";
  localStorage.setItem("lwcd.lang", lang);
  for (const p of snapshot.panes.slice(0, 8)) createPane(p);
  if (!panes.length) createPane();
  applyLanguage();
  flash(t(lang, "imported", { name: "snapshot", n: panes.length }));
}

function applyLanguage(): void {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = t(lang, "appTitle");
  for (const node of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    node.textContent = t(lang, node.dataset.i18n!);
  }
  $<HTMLSelectElement>("language").value = lang;
  $("tools-link").textContent = t(lang, "tools");
  $("npm-link").textContent = "npm";
  $("export").innerHTML = `${ICONS.download}${t(lang, "export")}`;
  $("import").innerHTML = `${ICONS.upload}${t(lang, "import")}`;
  $("webdav").textContent = t(lang, "webdav");
  $("new-pane").textContent = t(lang, "newPane");
  $("dav-upload").textContent = t(lang, "save");
  $("dav-download").textContent = t(lang, "load");
  $("dav-cancel").textContent = t(lang, "cancel");
  for (const id of ["new-pane", "export", "import", "webdav"]) {
    const node = $(id);
    node.dataset.tip = node.textContent ?? "";
  }
  refreshAllHeaders();
  buildRail();
  refreshRail();
  refreshHint();
  refreshCount();
}

function wireShell(): void {
  $("version").textContent = `v${VERSION}`;
  $("github").innerHTML = ICONS.github;
  $("tools-link").setAttribute("href", "https://github.com/deepentropy/lightweight-charts-drawing/blob/main/docs/TOOLS.md");
  $("npm-link").setAttribute("href", "https://www.npmjs.com/package/lightweight-charts-drawing");

  const keyboardToggle = $<HTMLInputElement>("keyboard-off");
  keyboardToggle.checked = new URLSearchParams(location.search).get("keyboard") === "off";
  keyboardToggle.addEventListener("change", () => {
    const url = new URL(location.href);
    if (keyboardToggle.checked) url.searchParams.set("keyboard", "off");
    else url.searchParams.delete("keyboard");
    location.assign(url.toString());
  });

  const channelInput = $<HTMLInputElement>("channel-count");
  lwcd.setDefaultStyleOverride((kind) =>
    kind === "multi-channel"
      ? { ...lwcd.factoryStyleFor(kind), channelCount: Math.max(1, Math.min(50, Number(channelInput.value) || 2)) }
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

  const invertBtn = $("invert");
  invertBtn.onclick = () => {
    const next = !panes[0].state.invert;
    invertBtn.classList.toggle("active", next);
    for (const p of panes) { p.state.invert = next; p.applyInvert(); }
  };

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

  const imageFile = $<HTMLInputElement>("imageFile");
  imageFile.onchange = async () => {
    const f = imageFile.files?.[0];
    imageFile.value = "";
    if (!f || !activePane) return;
    const url = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); });
    const img = await decodeImage(url);
    const name = `${Date.now().toString(36)}-${f.name}`;
    cacheImage(name, img);
    activePane.dm.addImage({ name, width: img.width, height: img.height });
  };

  document.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (!contextMenu.hidden && !contextMenu.contains(target)) hideContextMenu();
    if (flyout.hidden) return;
    if (!flyout.contains(target) && !openBtn?.contains(target)) closeFlyout();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeFlyout(); hideContextMenu(); } });
  railHover();
  wireWebDav();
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
  const dialog = $<HTMLDialogElement>("webdav-dialog");
  const url = $<HTMLInputElement>("dav-url");
  const path = $<HTMLInputElement>("dav-path");
  const user = $<HTMLInputElement>("dav-user");
  const password = $<HTMLInputElement>("dav-password");
  const config = () => ({ url: url.value.trim(), path: path.value.trim(), user: user.value, password: password.value });

  $("webdav").onclick = () => {
    const saved = loadWebDavConfig();
    url.value = saved.url;
    path.value = saved.path;
    user.value = saved.user;
    password.value = saved.password;
    dialog.showModal();
  };
  $("dav-cancel").onclick = () => dialog.close();
  $("dav-upload").onclick = async () => {
    const cfg = config();
    saveWebDavConfig(cfg);
    try { await webDavPut(cfg, buildSnapshot()); dialog.close(); flash(t(lang, "webdavSaved")); }
    catch (err) { flash(t(lang, "webdavFailed", { msg: (err as Error).message })); }
  };
  $("dav-download").onclick = async () => {
    const cfg = config();
    if (!cfg.url || !cfg.path) { flash(t(lang, "webdavMissing")); return; }
    saveWebDavConfig(cfg);
    try { restoreSnapshot(await webDavGet(cfg)); dialog.close(); flash(t(lang, "webdavLoaded")); }
    catch (err) { flash(t(lang, "webdavFailed", { msg: (err as Error).message })); }
  };
}

async function main(): Promise<void> {
  const savedLang = localStorage.getItem("lwcd.lang");
  if (savedLang === "zh" || savedLang === "en") lang = savedLang;
  const csv = await (await fetch(`${import.meta.env.BASE_URL}SPY.csv`)).text();
  rawRows = parseRawCsv(csv);
  wireShell();
  createPane();
  applyLanguage();
}

void main();
