/**
 * Transport layer: the browser cannot read the free quote APIs directly
 * (no CORS headers), so inside the desktop shell every request goes through
 * the Rust bridge. These tests pin the selection logic, the response shape
 * adapters consume, and the JSONP/JSON ambiguity of the suggest endpoint.
 */
import { describe, expect, it, vi } from "vitest";
import { bridgedText, desktopInvoker, fetchText, isDesktopShell, parseMaybeJsonp, resolveTransport } from "../demo/net";

const tauriHost = (invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) => ({
  __TAURI__: { core: { invoke } },
});

describe("Bridge detection", () => {
  it("uses the injected invoke when the shell is present", () => {
    const invoke = vi.fn();
    expect(desktopInvoker(tauriHost(invoke))).toBe(invoke);
    expect(isDesktopShell(tauriHost(invoke))).toBe(true);
  });

  it("falls back to fetch in a plain browser tab", () => {
    expect(desktopInvoker({})).toBeNull();
    expect(desktopInvoker({ __TAURI__: {} })).toBeNull();
    expect(desktopInvoker({ __TAURI__: { core: {} } })).toBeNull();
    expect(isDesktopShell({})).toBe(false);
  });

  it("resolves one transport at load time", () => {
    const bridged = resolveTransport(tauriHost(vi.fn(async () => ({ status: 200, body: "{}" }))));
    expect(bridged).not.toBe(fetchText);
    expect(resolveTransport({})).toBe(fetchText);
  });
});

describe("Bridged requests", () => {
  it("passes the URL to Rust and reports status plus body", async () => {
    const invoke = vi.fn(async () => ({ status: 200, body: '{"data":{"klines":[]}}' }));
    const get = bridgedText(invoke);
    const res = await get("https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000001", "https://quote.eastmoney.com/");
    expect(invoke).toHaveBeenCalledWith("kline_http_get", {
      url: "https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000001",
      referer: "https://quote.eastmoney.com/",
    });
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { klines: [] } });
  });

  it("keeps HTTP failures as responses so the retry policy still sees them", async () => {
    const get = bridgedText(vi.fn(async () => ({ status: 503, body: "upstream" })));
    const res = await get("https://push2.eastmoney.com/x");
    expect(res.ok).toBe(false);
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("upstream");
  });

  it("surfaces a Rust-side network error as a thrown error", async () => {
    const get = bridgedText(vi.fn(async () => { throw new Error("error sending request"); }));
    await expect(get("https://push2his.eastmoney.com/x")).rejects.toThrow("error sending request");
  });

  it("tolerates a missing body without inventing one", async () => {
    const get = bridgedText(vi.fn(async () => ({ status: 204 })));
    const res = await get("https://x.test/a");
    expect(res.ok).toBe(true);
    expect(await res.text()).toBe("");
    await expect(res.json()).rejects.toThrow();
  });
});

describe("JSONP / JSON bodies", () => {
  it("unwraps a callback body", () => {
    expect(parseMaybeJsonp('cb({"a":1});')).toEqual({ a: 1 });
    expect(parseMaybeJsonp('  jQuery123_456 ( {"b":[1,2]} ) ')).toEqual({ b: [1, 2] });
  });

  it("accepts plain JSON as-is", () => {
    expect(parseMaybeJsonp('{"code":0}')).toEqual({ code: 0 });
  });

  it("rejects an empty or non-JSON body", () => {
    expect(() => parseMaybeJsonp("   ")).toThrow("Empty response body");
    expect(() => parseMaybeJsonp("<html>301</html>")).toThrow();
  });
});
