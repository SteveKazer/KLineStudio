/**
 * Searchable symbol catalogue for the workbench.
 *
 * A built-in catalogue covers stocks, futures, metals, forex and crypto.
 * East Money results found during a session are merged in for names and
 * categories. Without a live data source, demo candles are derived from the
 * bundled SPY CSV; a custom HTTP template can serve any vendor code.
 */
import type { Lang } from "./i18n";

export type SymbolCategory = "stock" | "futures" | "spot" | "forex" | "crypto" | "index" | "sh" | "sz" | "gem";

export type SymbolInfo = {
  code: string;
  zh: string;
  en: string;
  category: SymbolCategory;
};

export const SYMBOL_CATALOG: SymbolInfo[] = [
  // US stocks / ETFs
  { code: "SPY", zh: "标普500ETF", en: "S&P 500 ETF", category: "stock" },
  { code: "QQQ", zh: "纳指100ETF", en: "Nasdaq 100 ETF", category: "stock" },
  { code: "AAPL", zh: "苹果", en: "Apple", category: "stock" },
  { code: "MSFT", zh: "微软", en: "Microsoft", category: "stock" },
  { code: "NVDA", zh: "英伟达", en: "NVIDIA", category: "stock" },
  { code: "TSLA", zh: "特斯拉", en: "Tesla", category: "stock" },
  { code: "AMZN", zh: "亚马逊", en: "Amazon", category: "stock" },
  { code: "GOOGL", zh: "谷歌", en: "Alphabet", category: "stock" },
  { code: "META", zh: "Meta", en: "Meta Platforms", category: "stock" },
  // A-shares
  { code: "600519", zh: "贵州茅台", en: "Kweichow Moutai", category: "sh" },
  { code: "000001", zh: "平安银行", en: "Ping An Bank", category: "sz" },
  { code: "300750", zh: "宁德时代", en: "CATL", category: "gem" },
  { code: "601318", zh: "中国平安", en: "Ping An Insurance", category: "sh" },
  // Hong Kong, China
  { code: "00700", zh: "腾讯控股", en: "Tencent", category: "stock" },
  { code: "09988", zh: "阿里巴巴", en: "Alibaba", category: "stock" },
  // Futures
  { code: "ES", zh: "标普500期货", en: "S&P 500 Futures", category: "futures" },
  { code: "NQ", zh: "纳指期货", en: "Nasdaq Futures", category: "futures" },
  { code: "CL", zh: "原油期货", en: "Crude Oil Futures", category: "futures" },
  { code: "GC", zh: "黄金期货", en: "Gold Futures", category: "futures" },
  { code: "SI", zh: "白银期货", en: "Silver Futures", category: "futures" },
  { code: "HG", zh: "铜期货", en: "Copper Futures", category: "futures" },
  { code: "ZB", zh: "十年美债期货", en: "10Y Treasury Futures", category: "futures" },
  // Spot metals
  { code: "XAUUSD", zh: "现货黄金", en: "Spot Gold", category: "spot" },
  { code: "XAGUSD", zh: "现货白银", en: "Spot Silver", category: "spot" },
  { code: "XPTUSD", zh: "现货铂金", en: "Spot Platinum", category: "spot" },
  // Forex
  { code: "EURUSD", zh: "欧元美元", en: "EUR/USD", category: "forex" },
  { code: "USDJPY", zh: "美元日元", en: "USD/JPY", category: "forex" },
  { code: "GBPUSD", zh: "英镑美元", en: "GBP/USD", category: "forex" },
  // Crypto
  { code: "BTCUSD", zh: "比特币", en: "Bitcoin", category: "crypto" },
  { code: "ETHUSD", zh: "以太坊", en: "Ethereum", category: "crypto" },
  // Indices
  { code: "SPX", zh: "标普500指数", en: "S&P 500 Index", category: "index" },
  { code: "IXIC", zh: "纳斯达克指数", en: "Nasdaq Composite", category: "index" },
  { code: "HSI", zh: "恒生指数", en: "Hang Seng Index", category: "index" },
];

/** Symbols returned by East Money in this session (names come from the vendor). */
const remote = new Map<string, SymbolInfo>();

export function rememberSymbols(list: readonly SymbolInfo[]): void {
  for (const s of list) remote.set(s.code, s);
}

export function allCatalogSymbols(): SymbolInfo[] {
  const codes = new Set(SYMBOL_CATALOG.map((s) => s.code));
  return [...SYMBOL_CATALOG, ...[...remote.values()].filter((s) => !codes.has(s.code))];
}

const KEY = "lwcd.recent";

export function symbolInfo(code: string): SymbolInfo | undefined {
  const upper = code.toUpperCase();
  return remote.get(upper) ?? SYMBOL_CATALOG.find((s) => s.code === upper);
}

export function symbolName(code: string, lang: Lang): string {
  const info = symbolInfo(code);
  if (!info) return code;
  return lang === "zh" ? info.zh : info.en;
}

export function searchSymbols(query: string): SymbolInfo[] {
  const raw = query.trim();
  const q = raw.toUpperCase();
  if (!q) return [];
  const found = allCatalogSymbols().filter((s) =>
    s.code.includes(q) || s.zh.includes(raw) || s.en.toUpperCase().includes(q),
  ).slice(0, 30);
  // Any code can be charted through a custom data API. Only code-like text
  // becomes a free-text entry; names are resolved by the online search.
  if (/^[A-Z0-9._-]+$/.test(q) && !found.some((s) => s.code === q)) {
    found.push({ code: q, zh: raw, en: raw, category: "stock" });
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
