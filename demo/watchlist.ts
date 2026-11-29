/**
 * Sidebar watchlist: named groups of symbols. The built-in "指数组合" holds the
 * three A-share indices and cannot be deleted; the star on a chart toggles the
 * symbol's membership in it. Extra groups are created by the user.
 */
export type WatchGroup = { id: string; name: string; symbols: string[] };
export type Watchlist = { groups: WatchGroup[]; favorites?: string[] };

const KEY = "lwcd.watchlist";

/** The built-in group of A-share indices. */
export const INDEX_GROUP_ID = "g-index";
export const INDEX_SYMBOLS = ["1.000001", "0.399001", "0.399006"];

/** Codes shipped by the old demo catalogue: never restore them as user picks. */
const OLD_DEMO_CODES = new Set(["SPY", "AAPL", "MSFT", "NVDA", "BTCUSD", "ETHUSD", "XAUUSD"]);

const clean = (list: unknown): string[] => Array.isArray(list)
  ? list.filter((s): s is string => typeof s === "string" && !!s.trim() && !OLD_DEMO_CODES.has(s.toUpperCase()))
  : [];

export function defaultWatchlist(): Watchlist {
  return { groups: [{ id: INDEX_GROUP_ID, name: "", symbols: [...INDEX_SYMBOLS] }], favorites: [...INDEX_SYMBOLS] };
}

/** The built-in group last, keeping the user's own groups in their own order. */
export function indexGroup(watchlist: Watchlist): WatchGroup | undefined {
  return watchlist.groups.find((g) => g.id === INDEX_GROUP_ID);
}

export function normalizeWatchlist(value: unknown): Watchlist {
  const raw = value as Partial<Watchlist> | null;
  if (!raw || typeof raw !== "object") return defaultWatchlist();
  const groups: WatchGroup[] = Array.isArray(raw.groups)
    ? raw.groups
      .filter((g): g is WatchGroup => !!g && typeof g === "object" && typeof g.id === "string")
      .map((g) => ({
        id: g.id,
        name: typeof g.name === "string" ? g.name : "",
        symbols: clean(g.symbols),
      }))
    : [];
  const favorites = clean(raw.favorites).filter((s) => s !== "");
  // Older saves kept only a list of starred symbols: they become the index group.
  if (!groups.length) {
    if (favorites.length) return { groups: [{ id: INDEX_GROUP_ID, name: "", symbols: favorites }], favorites };
    return defaultWatchlist();
  }
  if (!groups.some((g) => g.id === INDEX_GROUP_ID)) {
    groups.unshift({ id: INDEX_GROUP_ID, name: "", symbols: favorites });
  } else if (favorites.length && !indexGroup({ groups })!.symbols.length) {
    indexGroup({ groups })!.symbols = favorites;
  }
  return { groups, favorites: [...indexGroup({ groups })!.symbols] };
}

export function loadWatchlist(): Watchlist {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeWatchlist(JSON.parse(raw));
  } catch {
    // Ignore bad local settings.
  }
  return defaultWatchlist();
}

export function saveWatchlist(watchlist: Watchlist): void {
  watchlist.favorites = [...(indexGroup(watchlist)?.symbols ?? [])];
  try {
    localStorage.setItem(KEY, JSON.stringify(watchlist));
  } catch {
    // A storage failure must never break adding a symbol.
  }
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** The star means "this symbol is in 指數组合". */
export function isFavorite(watchlist: Watchlist, symbol: string): boolean {
  return (indexGroup(watchlist)?.symbols ?? []).includes(symbol);
}

export function toggleFavorite(watchlist: Watchlist, symbol: string): boolean {
  const group = indexGroup(watchlist);
  if (!group) return false;
  const has = group.symbols.includes(symbol);
  group.symbols = has ? group.symbols.filter((s) => s !== symbol) : [symbol, ...group.symbols];
  saveWatchlist(watchlist);
  return !has;
}

export function addToGroup(watchlist: Watchlist, groupId: string, symbol: string): boolean {
  const group = watchlist.groups.find((g) => g.id === groupId);
  if (!group || group.symbols.includes(symbol)) return false;
  group.symbols.push(symbol);
  saveWatchlist(watchlist);
  return true;
}

export function removeFromGroup(watchlist: Watchlist, groupId: string, symbol: string): void {
  const group = watchlist.groups.find((g) => g.id === groupId);
  if (!group) return;
  group.symbols = group.symbols.filter((s) => s !== symbol);
  saveWatchlist(watchlist);
}

export function addGroup(watchlist: Watchlist, name: string): WatchGroup {
  const trimmed = name.trim();
  const group = { id: newId("g"), name: trimmed || "Group", symbols: [] };
  watchlist.groups.push(group);
  saveWatchlist(watchlist);
  return group;
}

export function renameGroup(watchlist: Watchlist, groupId: string, name: string): void {
  const group = watchlist.groups.find((g) => g.id === groupId);
  if (!group || group.id === INDEX_GROUP_ID) return;
  group.name = name.trim() || group.name;
  saveWatchlist(watchlist);
}

export function removeGroup(watchlist: Watchlist, groupId: string): void {
  if (groupId === INDEX_GROUP_ID) return;
  watchlist.groups = watchlist.groups.filter((g) => g.id !== groupId);
  saveWatchlist(watchlist);
}
