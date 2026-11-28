/** The built-in catalogue is only the three A-share indices; the watchlist
 *  keeps just the symbols the user starred. */
import { describe, expect, it } from "vitest";
import { CORE_SYMBOLS, allCatalogSymbols, displayCode, resetSymbolsForTest, symbolInfo, symbolName } from "../demo/symbols";
import { defaultWatchlist, normalizeWatchlist } from "../demo/watchlist";

describe("built-in index catalogue", () => {
  it("contains exactly the three A-share indices with real quote ids", () => {
    expect(CORE_SYMBOLS.map((s) => s.code)).toEqual(["1.000001", "0.399001", "0.399006"]);
    expect(CORE_SYMBOLS.map((s) => s.zh)).toEqual(["上证指数", "深证成指", "创业板指"]);
  });

  it("exposes full names in both languages", () => {
    expect(symbolName("1.000001", "zh")).toBe("上证指数");
    expect(symbolName("1.000001", "en")).toBe("SSE Composite Index");
    expect(symbolName("0.399006", "en")).toBe("ChiNext Index");
    expect(displayCode("0.399001")).toBe("399001");
    expect(symbolInfo("399006")?.code).toBe("0.399006");
  });

  it("keeps remote symbols out of the built-in list until searched", () => {
    resetSymbolsForTest();
    expect(allCatalogSymbols()).toHaveLength(3);
  });
});

describe("index watchlist", () => {
  it("starts empty instead of preloading demo symbols", () => {
    expect(defaultWatchlist()).toEqual({ groups: [], favorites: [] });
  });

  it("drops old demo picks from saved snapshots but keeps real picks", () => {
    const list = normalizeWatchlist({
      groups: [{ id: "g", name: "old", symbols: ["SPY", "600519"] }],
      favorites: ["SPY", "600519", "BTCUSD", "0.399006"],
    });
    expect(list.favorites).toEqual(["600519", "0.399006"]);
    expect(list.groups[0].symbols).toEqual(["600519"]);
  });
});
