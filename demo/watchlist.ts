/** User-created symbol groups. Stored locally and carried in workspace snapshots. */
export type WatchGroup = { id: string; name: string; symbols: string[] };
export type Watchlist = { groups: WatchGroup[] };

const KEY = "lwcd.watchlist";

export function defaultWatchlist(): Watchlist {
  return {
    groups: [
      { id: "g-default", name: "默认分组 / Default", symbols: ["SPY", "AAPL", "MSFT", "NVDA"] },
      { id: "g-crypto", name: "加密 / Crypto", symbols: ["BTCUSD", "ETHUSD"] },
      { id: "g-metal", name: "贵金属 / Metals", symbols: ["XAUUSD"] },
    ],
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
  return { groups: groups.length ? groups : defaultWatchlist().groups };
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
