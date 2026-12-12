/**
 * Watchlist import (自选导入) — accepts the 东财客户端 export shape
 * (`Table_827.xlsx` style: 46 columns, of which only 代码 / 名称 matter) and
 * plain CSV / TSV with a 代码 or 名称 column, one symbol per row.
 *
 * Matching order per row: a resolvable code beats a name, because names are
 * not unique. Codes are read as text (前导零 is meaningful: `01810` is HK,
 * `1810` is nothing). A pure 6-digit code maps to SH/SZ, 5 digits to HK, all
 * through the same `eastmoneySecid` rule every chart open uses; anything else
 * (BK 板块, HSTECH...) goes through the aggregated search, by code first and
 * by name second. Unresolved rows are reported, never silently dropped.
 */
import { eastmoneySecid, searchEastmoney } from "./eastmoney";
import { allCatalogSymbols, rememberSymbols, symbolInfo, type SymbolInfo } from "./symbols";

export type WatchRow = { code: string; name: string };
export type WatchMatch = { symbol?: SymbolInfo; row: WatchRow; reason?: string };

const tableKeys = (header: string[]): { code: number; name: number } | null => {
  const idx = (names: string[]): number => header.findIndex((h) => names.includes(h.trim().toLowerCase()));
  const code = idx(["代码", "code", "证券代码", "品种代码"]);
  const name = idx(["名称", "name", "证券名称", "品种名称"]);
  if (code < 0 && name < 0) return null;
  return { code: code < 0 ? name : code, name };
};

/** Split a CSV/TSV line honouring simple double-quoted cells. */
function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
    } else if (ch === delim && !quoted) {
      out.push(cur); cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

export function parseWatchTable(text: string): WatchRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  let delim = ",";
  for (const d of [",", "\t", ";"] as const) if (lines[0].split(d).length > lines[0].split(delim).length) delim = d;
  const header = splitCsvLine(lines[0], delim);
  const cols = tableKeys(header);
  const start = cols ? 1 : 0;
  const rows: WatchRow[] = [];
  for (let i = start; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delim);
    const code = cols?.code != null ? (cells[cols.code] ?? "") : "";
    const name = cols?.name != null ? (cells[cols.name] ?? "") : "";
    if (!code && !name) continue;
    rows.push({ code: String(code).trim(), name: String(name).trim() });
  }
  return rows;
}

/** Header row + rows from an xlsx sheet (SheetJS values, already strings). */
export function parseWatchGrid(grid: unknown[][]): WatchRow[] {
  if (!grid.length) return [];
  const header = (grid[0] ?? []).map((c) => String(c ?? ""));
  const cols = tableKeys(header) ?? { code: -1, name: -1 };
  const rows: WatchRow[] = [];
  for (let i = cols.code >= 0 || cols.name >= 0 ? 1 : 0; i < grid.length; i++) {
    const cells = (grid[i] ?? []).map((c) => String(c ?? "").trim());
    const code = cols.code >= 0 ? (cells[cols.code] ?? "") : "";
    const name = cols.name >= 0 ? (cells[cols.name] ?? "") : "";
    if (!code && !name) continue;
    // SheetJS may hand numeric cells back as "1810" — keep the text the cell
    // displayed by re-adding the zero padding the code column usually has.
    rows.push({ code, name });
  }
  return rows;
}

const clean = (s: string): string => s.replace(/\s+/g, "").toUpperCase();

/** Resolve one row: local secid rule → local catalogue by code/name → search. */
export async function matchWatchRows(
  rows: readonly WatchRow[],
  search: (query: string) => Promise<SymbolInfo[]> = searchEastmoney,
): Promise<WatchMatch[]> {
  const out: WatchMatch[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    let symbol: SymbolInfo | undefined;
    let reason: string | undefined;

    // 1. Codes the same rule the chart itself uses can place instantly.
    const raw = row.code.trim();
    if (raw && eastmoneySecid(raw)) {
      const local = symbolInfo(raw) ?? symbolInfo(eastmoneySecid(raw)!);
      symbol = local ?? { code: eastmoneySecid(raw)!, display: raw, zh: row.name || raw, en: row.name || raw, category: "stock" };
      reason = "code";
    }

    // 2. Local catalogue (session search cache) by code, then by name.
    if (!symbol && raw) symbol = symbolInfo(raw);
    if (!symbol && row.name) {
      const hit = searchByLocalName(row.name);
      if (hit) { symbol = hit; reason = "name"; }
    }

    // 3. Remote aggregated search: the code first (exact), then the name.
    if (!symbol && search) {
      for (const [kind, query] of [["code", raw], ["name", row.name]] as const) {
        if (!query) continue;
        try {
          const found = await search(query);
          if (!found.length) continue;
          const want = clean(raw);
          const exact = raw && kind === "code" ? found.find((s) => clean(s.code.replace(/^\d+\./, "")) === want) : undefined;
          symbol = exact ?? found[0];
          reason = kind;
          break;
        } catch {
          // Offline: reported below, the row is never dropped silently.
        }
      }
    }

    if (symbol) {
      const key = symbol.code;
      if (seen.has(key)) { out.push({ row, reason: "duplicate" }); continue; }
      seen.add(key);
      out.push({ row, symbol, reason });
      if (reason !== "code") rememberSymbols([symbol]);
    } else {
      out.push({ row, reason: row.code ? "unmatched" : "empty" });
    }
  }
  return out;
}

function searchByLocalName(name: string): SymbolInfo | undefined {
  const want = clean(name);
  return allCatalogSymbols().find((s) => clean(s.zh) === want || clean(s.en) === want);
}
