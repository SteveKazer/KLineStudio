/**
 * Symbol metadata from the live data source only. The old bundled catalogue
 * (and its simulated candles) is gone: codes and names come from East Money
 * search / market lists and are remembered for the current session.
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

/** Symbols returned by East Money in this session (names come from the vendor). */
const remote = new Map<string, SymbolInfo>();

function normalize(code: string): string {
  const s = code.trim();
  const match = /^(\d+)\.(.+)$/.exec(s);
  return match ? `${match[1]}.${match[2].toUpperCase()}` : s.toUpperCase();
}

export function rememberSymbols(list: readonly SymbolInfo[]): void {
  for (const s of list) remote.set(normalize(s.code), { ...s, code: normalize(s.code) });
}

/** Test-only: the session cache is otherwise populated by the live source. */
export function resetSymbolsForTest(): void {
  remote.clear();
}

export function allCatalogSymbols(): SymbolInfo[] {
  return [...remote.values()];
}

const KEY = "lwcd.recent";

export function symbolInfo(code: string): SymbolInfo | undefined {
  return remote.get(normalize(code));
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
