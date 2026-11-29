/** The built-in catalogue is only the three A-share indices; the watchlist
 *  starts with those three inside the built-in 指数组合 group. */
import { describe, expect, it } from "vitest";
import { CORE_SYMBOLS, allCatalogSymbols, displayCode, resetSymbolsForTest, symbolInfo, symbolName } from "../demo/symbols";
import {
  INDEX_GROUP_ID, addGroup, defaultWatchlist, indexGroup, isFavorite,
  normalizeWatchlist, removeGroup, renameGroup, toggleFavorite,
} from "../demo/watchlist";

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
  it("opens with the three indices inside 指数组合", () => {
    const list = defaultWatchlist();
    expect(list.groups).toHaveLength(1);
    expect(list.groups[0].id).toBe(INDEX_GROUP_ID);
    expect(list.groups[0].symbols).toEqual(["1.000001", "0.399001", "0.399006"]);
    expect(isFavorite(list, "0.399006")).toBe(true);
  });

  it("migrates an old favourites-only save into the index group", () => {
    const list = normalizeWatchlist({ groups: [], favorites: ["1.600519", "SPY"] });
    expect(list.groups[0].id).toBe(INDEX_GROUP_ID);
    expect(list.groups[0].symbols).toEqual(["1.600519"]);
  });

  it("restores the default when the save holds nothing usable", () => {
    expect(normalizeWatchlist(null).groups[0].symbols).toHaveLength(3);
    expect(normalizeWatchlist({ groups: [] }).groups[0].symbols).toHaveLength(3);
  });

  it("keeps saved groups and adds the built-in one in front", () => {
    const list = normalizeWatchlist({
      groups: [{ id: "g1", name: "Mine", symbols: ["1.600519"] }],
      favorites: ["SPY", "0.399006"],
    });
    expect(list.groups.map((g) => g.id)).toEqual([INDEX_GROUP_ID, "g1"]);
    expect(indexGroup(list)?.symbols).toEqual(["0.399006"]);
  });

  it("star toggles membership of the index group", () => {
    const list = defaultWatchlist();
    expect(toggleFavorite(list, "1.600519")).toBe(true);
    expect(indexGroup(list)?.symbols[0]).toBe("1.600519");
    expect(toggleFavorite(list, "1.600519")).toBe(false);
    expect(isFavorite(list, "1.600519")).toBe(false);
  });

  it("creates user groups but never deletes or renames the built-in one", () => {
    const list = defaultWatchlist();
    const group = addGroup(list, "我的自选");
    expect(list.groups.map((g) => g.name)).toContain("我的自选");
    renameGroup(list, INDEX_GROUP_ID, "改名");
    expect(indexGroup(list)?.name).toBe("");
    removeGroup(list, INDEX_GROUP_ID);
    expect(list.groups).toHaveLength(2);
    removeGroup(list, group.id);
    expect(list.groups).toHaveLength(1);
  });
});
