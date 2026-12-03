/**
 * Data-source failover. The workbench must still draw a chart when East
 * Money's CDN resets every connection: Tencent answers the same question from
 * a different host. When both are down the error has to name both attempts
 * instead of the bare "Failed to fetch" users used to see.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { periodFromId } from "../demo/data";

const eastmoneyCandles = vi.fn();
const tencentCandles = vi.fn();
const eastmoneyQuotes = vi.fn();
const tencentQuotes = vi.fn();

vi.mock("../demo/eastmoney", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../demo/eastmoney")>();
  return {
    ...actual,
    fetchEastmoneyCandles: (...args: unknown[]) => eastmoneyCandles(...args),
    fetchEastmoneyQuotes: (...args: unknown[]) => eastmoneyQuotes(...args),
  };
});

vi.mock("../demo/tencent", () => ({
  fetchTencentCandles: (...args: unknown[]) => tencentCandles(...args),
  fetchTencentQuotes: (...args: unknown[]) => tencentQuotes(...args),
}));

const { eastmoneyAvailable, loadCandles, loadCandlesWithSource, loadQuotes, resetEastmoneyCircuit } =
  await import("../demo/provider");

const row = { time: 1_700_000_000, open: 1, high: 2, low: 0.5, close: 1.5 };
const config = { provider: "eastmoney" as const, apiTemplate: "", akshareBase: "" };

beforeEach(() => {
  resetEastmoneyCircuit();
  eastmoneyCandles.mockReset();
  tencentCandles.mockReset();
  eastmoneyQuotes.mockReset();
  tencentQuotes.mockReset();
});

describe("Candle failover", () => {
  it("uses East Money when it answers", async () => {
    eastmoneyCandles.mockResolvedValue([row]);
    const result = await loadCandlesWithSource("1.600519", periodFromId("1d"), "none", config);
    expect(result.source).toBe("eastmoney");
    expect(result.candles).toHaveLength(1);
    expect(tencentCandles).not.toHaveBeenCalled();
  });

  it("switches to Tencent when East Money fails", async () => {
    eastmoneyCandles.mockRejectedValue(new TypeError("Failed to fetch"));
    tencentCandles.mockResolvedValue([row]);
    const result = await loadCandlesWithSource("1.600519", periodFromId("1d"), "none", config);
    expect(result.source).toBe("tencent");
    expect(result.candles[0]).toMatchObject({ open: 1, close: 1.5 });
  });

  it("keeps the plain loader working for callers that only want candles", async () => {
    eastmoneyCandles.mockRejectedValue(new Error("reset"));
    tencentCandles.mockResolvedValue([row]);
    await expect(loadCandles("1.600519", periodFromId("1d"), "none", config)).resolves.toHaveLength(1);
  });

  it("names both upstreams when everything is down", async () => {
    eastmoneyCandles.mockRejectedValue(new Error("reset by peer"));
    tencentCandles.mockRejectedValue(new Error("TLS closed"));
    await expect(loadCandlesWithSource("1.600519", periodFromId("1d"), "none", config))
      .rejects.toThrow(/eastmoney: reset by peer.*tencent: TLS closed/);
  });

  it("does not touch the network for an unresolvable symbol", async () => {
    await expect(loadCandlesWithSource("!!!", periodFromId("1d"), "none", config)).rejects.toThrow();
    expect(eastmoneyCandles).not.toHaveBeenCalled();
    expect(tencentCandles).not.toHaveBeenCalled();
  });

  it("leaves custom templates alone", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: true, status: 200, statusText: "OK",
      text: async () => JSON.stringify([row]),
      json: async () => [row],
    }));
    vi.stubGlobal("fetch", fetchSpy);
    const result = await loadCandlesWithSource("1.600519", periodFromId("1d"), "none", {
      provider: "custom", apiTemplate: "https://example.test/candles?symbol={symbol}", akshareBase: "",
    });
    expect(result.source).toBe("custom");
    expect(String((fetchSpy.mock.calls[0] as unknown as [string])[0])).toContain("symbol=1.600519");
    vi.unstubAllGlobals();
  });
});

describe("Quote failover", () => {
  it("prefers East Money", async () => {
    eastmoneyQuotes.mockResolvedValue(new Map([["1.600519", { price: 1, change: 0, percent: 0 }]]));
    const quotes = await loadQuotes(["1.600519"]);
    expect(quotes.size).toBe(1);
    expect(tencentQuotes).not.toHaveBeenCalled();
  });

  it("falls back to Tencent", async () => {
    eastmoneyQuotes.mockRejectedValue(new Error("reset"));
    tencentQuotes.mockResolvedValue(new Map([["1.600519", { price: 2, change: 1, percent: 50 }]]));
    const quotes = await loadQuotes(["1.600519"]);
    expect(quotes.get("1.600519")?.price).toBe(2);
  });
});

describe("East Money circuit breaker", () => {
  it("skips a host that just failed instead of paying 9 aborted attempts again", async () => {
    eastmoneyCandles.mockRejectedValue(new Error("reset by peer"));
    tencentCandles.mockResolvedValue([row]);

    await loadCandlesWithSource("1.600519", periodFromId("1d"), "none", config);
    expect(eastmoneyCandles).toHaveBeenCalledTimes(1);

    // Second and third switch: Tencent straight away.
    await loadCandlesWithSource("1.600519", periodFromId("5m"), "none", config);
    await loadCandlesWithSource("1.600519", periodFromId("1w"), "none", config);
    expect(eastmoneyCandles).toHaveBeenCalledTimes(1);
    expect(eastmoneyAvailable()).toBe(false);
  });

  it("is cleared when the user saves the data settings", async () => {
    eastmoneyCandles.mockRejectedValueOnce(new Error("reset by peer"));
    eastmoneyCandles.mockResolvedValue([row]);
    tencentCandles.mockResolvedValue([row]);

    await loadCandlesWithSource("1.600519", periodFromId("1d"), "none", config);
    resetEastmoneyCircuit();
    const again = await loadCandlesWithSource("1.600519", periodFromId("1d"), "none", config);
    expect(again.source).toBe("eastmoney");
  });

  it("arms the breaker after a single failed request", async () => {
    eastmoneyCandles.mockRejectedValueOnce(new Error("blip"));
    tencentCandles.mockResolvedValue([row]);
    await loadCandlesWithSource("1.600519", periodFromId("1d"), "none", config);
    expect(eastmoneyAvailable()).toBe(false);
  });

  it("keeps quotes on the same breaker", async () => {
    eastmoneyQuotes.mockRejectedValue(new Error("reset"));
    tencentQuotes.mockResolvedValue(new Map([["1.600519", { price: 1, change: 0, percent: 0 }]]));
    await loadQuotes(["1.600519"]);
    await loadQuotes(["1.600519"]);
    expect(eastmoneyQuotes).toHaveBeenCalledTimes(1);
  });
});
