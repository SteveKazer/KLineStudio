/** User-created symbol groups. Stored locally and carried in workspace snapshots. */
export type WatchGroup = { id: string; name: string; symbols: string[] };
export type Watchlist = { groups: WatchGroup[]; favorites?: string[] };

const KEY = "lwcd.watchlist";

export function defaultWatchlist(): Watchlist {
  return {
    groups: [
      { id: "g-default", name: "默认分组 / Default", symbols: ["SPY", "AAPL", "MSFT", "NVDA"] },
      { id: "g-crypto", name: "加密 / Crypto", symbols: ["BTCUSD", "ETHUSD"] },
      { id: "g-metal", name: "贵金属 / Metals", symbols: ["XAUUSD"] },
    ],
    favorites: ["SPY", "BTCUSD", "XAUUSD"],
  };
}

export function normalizeWatchlist(value: unknown): Watchlist {
  const raw = value as Partial<Watchlist> | null;
  if (!raw || !Array.isArray(raw.groups)) return defaultWatchlist();
  const groups = raw.groups
    .filter((g): g is WatchGroup => !!g && typeof g === "object" && typeof g.id === "string")
    .map((g) => ({
      id: g.id,
      name: typeof g.name === "string" && g.name.trim() ? g.name : "Group",
      symbols: Array.isArray(g.symbols) ? g.symbols.filter((s): s is string => typeof s === "string" && !!s.trim()) : [],
    }));
  const favorites = Array.isArray(raw.favorites)
    ? raw.favorites.filter((s): s is string => typeof s === "string" && !!s.trim())
    : [];
  return { groups: groups.length ? groups : defaultWatchlist().groups, favorites };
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
  localStorage.setItem(KEY, JSON.stringify(watchlist));
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isFavorite(watchlist: Watchlist, symbol: string): boolean {
  return (watchlist.favorites ?? []).includes(symbol);
}

/** Toggle the pinned "Favourites" list without changing group membership. */
export function toggleFavorite(watchlist: Watchlist, symbol: string): boolean {
  const current = watchlist.favorites ?? [];
  const next = current.includes(symbol) ? current.filter((s) => s !== symbol) : [symbol, ...current];
  watchlist.favorites = next;
  saveWatchlist(watchlist);
  return next.includes(symbol);
}

/** Add a symbol to a named group; returns true when it was newly added. */
export function addToGroup(watchlist: Watchlist, groupId: string, symbol: string): boolean {
  const group = watchlist.groups.find((g) => g.id === groupId);
  if (!group || group.symbols.includes(symbol)) return false;
  group.symbols.push(symbol);
  saveWatchlist(watchlist);
  return true;
}
