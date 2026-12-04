/**
 * HTTP transport for the workbench.
 *
 * The free quote APIs (East Money `push2*`, Tencent `qt.gtimg.cn`) answer
 * without `Access-Control-Allow-Origin`, so a plain `fetch` from the page is
 * dropped by the browser before the body arrives — the "Failed to fetch" the
 * desktop build used to show. Inside the desktop shell the request therefore
 * goes through `kline_http_get` (Rust + reqwest, no same-origin policy); in a
 * plain browser tab it falls back to `fetch`, where a CORS-less host can still
 * be replaced by the user's own proxy.
 *
 * Everything here is injectable so the adapters above it stay unit-testable.
 */

/** The slice of a `Response` the data adapters actually use. */
export type HttpText = {
  ok: boolean;
  status: number;
  statusText: string;
  text(): Promise<string>;
  json(): Promise<unknown>;
};

export type HttpGet = (url: string, referer?: string) => Promise<HttpText>;

/** What a round trip needs beyond "fetch this URL". */
export type HttpRequestInit = { method?: string; headers?: Record<string, string>; body?: string };
export type HttpRequest = (url: string, init?: HttpRequestInit) => Promise<HttpText>;

type Invoker = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
type ShellHost = { __TAURI__?: { core?: { invoke?: Invoker } } };

/** The bridge is only there when the desktop shell injected it. */
export function desktopInvoker(host: ShellHost = globalThis as ShellHost): Invoker | null {
  const invoke = host.__TAURI__?.core?.invoke;
  return typeof invoke === "function" ? invoke : null;
}

export function isDesktopShell(host: ShellHost = globalThis as ShellHost): boolean {
  return desktopInvoker(host) !== null;
}

/**
 * The suggest endpoint answers with `cb(...)` when asked to, plain JSON when
 * not. Both shapes are accepted so the caller never has to care which side of
 * the bridge it went through.
 */
export function parseMaybeJsonp(text: string): unknown {
  const body = text.trim();
  const wrapped = /^[\w$.]+\s*\(([\s\S]*)\)\s*;?$/.exec(body);
  const json = (wrapped ? wrapped[1] : body).trim();
  if (!json) throw new Error("Empty response body");
  return JSON.parse(json);
}

async function textResponse(status: number, body: string): Promise<HttpText> {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status >= 200 && status < 300 ? "OK" : `HTTP ${status}`,
    text: async () => body,
    json: async () => parseMaybeJsonp(body),
  };
}

/** Browser path: the usual `fetch`, wrapped into the same small shape. */
export const fetchText: HttpGet = async (url) => {
  const res = await fetch(url);
  const body = await res.text();
  return textResponse(res.status, body);
};

/** Desktop path: Rust does the request, so CORS never enters the picture. */
export function bridgedText(invoke: Invoker): HttpGet {
  return async (url, referer) => {
    const answer = await invoke("kline_http_get", { url, referer }) as
      { status?: number; body?: string } | null | undefined;
    return textResponse(Number(answer?.status ?? 0), String(answer?.body ?? ""));
  };
}

/** Pick the transport once, at module load: the shell never appears later. */
export function resolveTransport(host: ShellHost = globalThis as ShellHost): HttpGet {
  const invoke = desktopInvoker(host);
  return invoke ? bridgedText(invoke) : fetchText;
}

export const httpGet: HttpGet = resolveTransport();

/**
 * WebDAV needs methods and headers `fetchText` never sends: PROPFIND, PUT, an
 * `Authorization` header and a JSON body. Both paths are offered so the same
 * settings dialog works in the shell and in a browser tab.
 */
export const fetchRequest: HttpRequest = async (url, init = {}) => {
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: init.headers,
    body: init.body,
  });
  const body = await res.text();
  return textResponse(res.status, body);
};

/** Same request, issued by Rust: no preflight, no CORS, no refused response. */
export function bridgedRequest(invoke: Invoker): HttpRequest {
  return async (url, init = {}) => {
    const answer = await invoke("kline_http_request", {
      url,
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body ?? null,
    }) as { status?: number; statusText?: string; body?: string } | null | undefined;
    return textResponse(Number(answer?.status ?? 0), String(answer?.body ?? ""));
  };
}

export function resolveRequest(host: ShellHost = globalThis as ShellHost): HttpRequest {
  const invoke = desktopInvoker(host);
  return invoke ? bridgedRequest(invoke) : fetchRequest;
}

export const httpRequest: HttpRequest = resolveRequest();
