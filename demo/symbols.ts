/**
 * Three built-in A-share indices plus symbols returned by an aggregated
 * East Money search. There is no other bundled catalogue and no demo data.
 */
import type { Lang } from "./i18n";

export type SymbolCategory = "stock" | "futures" | "spot" | "forex" | "crypto" | "index" | "sh" | "sz" | "gem" | "hk" | "us";

export type SymbolInfo = {
  /** Canonical East Money quote id, e.g. `1.600519`, `116.00700`, `105.AAPL`. */
  code: string;
  /** Short code shown in the UI, e.g. `600519`, `00700`, `AAPL`. */
  display?: string;
  zh: string;
  en: string;
  category: SymbolCategory;
};

/** The only built-in symbols: the three A-share indices. */
export const CORE_SYMBOLS: readonly SymbolInfo[] = [
  { code: "1.000001", display: "000001", zh: "上证指数", en: "SSE Composite Index", category: "index" },
  { code: "0.399001", display: "399001", zh: "深证成指", en: "SZSE Component Index", category: "index" },
  { code: "0.399006", display: "399006", zh: "创业板指", en: "ChiNext Index", category: "index" },
];

/** Symbols returned by an aggregated East Money search in this session. */
const remote = new Map<string, SymbolInfo>();

/** Names learned from the live source are cached on disk: a restart used to
 *  wipe them, so watchlists and panes showed bare codes like `600519`. */
const REMOTE_KEY = "lwcd.symbols";

function loadRemote(): void {
  try {
    const raw = localStorage.getItem(REMOTE_KEY);
    if (!raw) return;
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const info = entry as SymbolInfo;
      if (typeof info.code !== "string" || typeof info.zh !== "string") continue;
      remote.set(normalize(info.code), { ...info, code: normalize(info.code) });
    }
  } catch {
    // No storage (tests) or a corrupt cache: names are re-learned on demand.
  }
}

function saveRemote(): void {
  try {
    localStorage.setItem(REMOTE_KEY, JSON.stringify([...remote.values()].slice(-500)));
  } catch {
    // Cache only; never block the chart.
  }
}

loadRemote();

function normalize(code: string): string {
  const s = code.trim();
  const match = /^(\d+)\.(.+)$/.exec(s);
  return match ? `${match[1]}.${match[2].toUpperCase()}` : s.toUpperCase();
}

export function rememberSymbols(list: readonly SymbolInfo[]): void {
  for (const s of list) remote.set(normalize(s.code), { ...s, code: normalize(s.code) });
  saveRemote();
}

/** Test-only: the session cache is otherwise populated by the live source. */
export function resetSymbolsForTest(): void {
  remote.clear();
}

/** Core indices first, then symbols seen in an aggregated search. */
export function allCatalogSymbols(): SymbolInfo[] {
  return [...CORE_SYMBOLS, ...remote.values()];
}

/** The only symbols offered in the pane selector: three indices + the user's
 *  favourites, recents and open panes (added by the caller). */
export function coreSymbols(): SymbolInfo[] {
  return [...CORE_SYMBOLS];
}

const KEY = "lwcd.recent";

export function symbolInfo(code: string): SymbolInfo | undefined {
  const key = normalize(code);
  return CORE_SYMBOLS.find((s) => normalize(s.code) === key || (s.display ?? "").toUpperCase() === key) ?? remote.get(key);
}

/** The short code for display (the internal symbol keeps its market prefix). */
export function displayCode(code: string): string {
  const info = symbolInfo(code);
  if (info?.display) return info.display;
  const match = /^\d+\.(.+)$/.exec(code.trim());
  return match ? match[1] : code;
}

export function symbolName(code: string, lang: Lang): string {
  const info = symbolInfo(code);
  if (!info) return displayCode(code);
  return lang === "zh" ? info.zh : info.en;
}

export function searchSymbols(query: string): SymbolInfo[] {
  const raw = query.trim();
  const q = normalize(raw);
  if (!q) return [];
  const found = allCatalogSymbols().filter((s) =>
    normalize(s.code).includes(q) || (s.display ?? "").toUpperCase().includes(q)
      || s.zh.includes(raw) || s.en.toUpperCase().includes(raw.toUpperCase()),
  ).slice(0, 30);
  // A free-text code is still selectable; the data source decides whether it
  // is a real symbol. No synthetic catalogue entries are created.
  if (/^[A-Z0-9._-]+$/.test(q) && !found.some((s) =>
    normalize(s.code) === q || (s.display ?? "").toUpperCase() === q,
  )) {
    found.push({ code: q, display: raw, zh: raw, en: raw, category: "stock" });
  }
  return found;
}

export function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) return list.filter((s): s is string => typeof s === "string").slice(0, 12);
  } catch {
    // Ignore bad local settings.
  }
  return [];
}

export function saveRecent(codes: readonly string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(codes.slice(0, 12)));
  } catch {
    // Browsing history is a convenience; never block chart loading.
  }
}

export function rememberSymbol(code: string, recent: string[]): string[] {
  const next = [code, ...recent.filter((s) => s !== code)].slice(0, 12);
  saveRecent(next);
  return next;
}
