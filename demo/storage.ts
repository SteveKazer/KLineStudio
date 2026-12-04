import type { AdjustMode, PeriodSpec } from "./data";
import type { Lang } from "./i18n";
import type { IndicatorConfig } from "./indicators";
import type { DataSourceConfig } from "./provider";
import type { Watchlist } from "./watchlist";
import { httpRequest, type HttpText } from "./net";

export type PaneSnapshot = {
  id: string;
  symbol: string;
  period: PeriodSpec;
  invert: boolean;
  gapsOn: boolean;
  gapCount: number;
  adjust?: AdjustMode;
  indicators?: IndicatorConfig;
  srOn?: boolean;
  drawings: unknown[];
  /** Drawings keyed by `symbol` (shared) or `symbol|periodId` (per period). */
  drawingsBySymbol?: Record<string, unknown[]>;
};

/** Workbench-wide switches, restored on the next launch. */
export type WorkbenchSettings = {
  /** Keep the same drawings on every period of a symbol. */
  periodSync: boolean;
  /** Drawing keyboard shortcuts (Escape / Delete / Backspace). */
  keyboard: boolean;
  gapsOn: boolean;
  gapCount: number;
  srOn: boolean;
  sidebarCollapsed: boolean;
};

export type WorkspaceSnapshot = {
  format: "lwcd-workbench";
  version: 1 | 2;
  savedAt: string;
  language: Lang;
  panes: PaneSnapshot[];
  watchlist?: Watchlist;
  dataSource?: DataSourceConfig;
  settings?: WorkbenchSettings;
  /** The active pane, so the same chart is focused after a restart. */
  activePane?: string;
};

export type WebDavConfig = {
  url: string;
  path: string;
  user: string;
  password: string;
  /** Push the workspace to WebDAV after every change. Default off. */
  auto?: boolean;
};

const WEBDAV_KEY = "lwcd.webdav";

export function loadWebDavConfig(): WebDavConfig {
  try {
    const raw = localStorage.getItem(WEBDAV_KEY);
    if (raw) return { url: "", path: "", user: "", password: "", auto: false, ...JSON.parse(raw) };
  } catch {
    // Ignore bad local settings.
  }
  return { url: "", path: "", user: "", password: "", auto: false };
}

export function saveWebDavConfig(config: WebDavConfig): void {
  localStorage.setItem(WEBDAV_KEY, JSON.stringify(config));
}

export function joinWebDavUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

function authHeader(user: string, password: string): string {
  return `Basic ${btoa(`${user}:${password}`)}`;
}

/** PUT answers with where the snapshot went, so the UI can show the path. */
export type WebDavPutResult = { url: string; status: number };

/** The JSON body every PUT sends. */
function snapshotBody(snapshot: WorkspaceSnapshot): string {
  return JSON.stringify(snapshot);
}

/**
 * Create every collection between the WebDAV root and the file's parent with
 * MKCOL. Servers answer 409 (or 404) to a PUT whose parent folder is missing —
 * the single most common "test links fine but upload does nothing" cause.
 * 405 means the folder already exists, which is fine.
 */
async function ensureDavFolders(config: WebDavConfig, target: string): Promise<boolean> {
  const root = `${config.url.trim().replace(/\/+$/, "")}/`;
  const upTo = target.slice(0, target.lastIndexOf("/") + 1);
  if (!upTo.startsWith(root) || upTo === root) return true; // nothing below the root to create
  const parts = upTo.slice(root.length).split("/").filter(Boolean);
  let cursor = root;
  for (const part of parts) {
    cursor += `${part}/`;
    try {
      const res = await davRequest(cursor, {
        method: "MKCOL",
        headers: { Authorization: authHeader(config.user, config.password) },
      });
      // 405 = the folder already exists, 201 = created, 301/207 tolerated.
      if (!res.ok && res.status !== 405 && res.status !== 301 && res.status !== 207) return false;
    } catch {
      // A static page cannot even attempt MKCOL when the server refuses the
      // CORS preflight; report the original PUT failure instead of this one.
      return false;
    }
  }
  return true;
}

export async function webDavPut(config: WebDavConfig, snapshot: WorkspaceSnapshot): Promise<WebDavPutResult> {
  const trimmedPath = config.path.trim();
  if (!config.url.trim() || !trimmedPath) throw new Error("URL/path required");
  // A path that ends in "/" names a folder, not a file: PUT into it is either
  // rejected or silently mangled, and the user then finds no file anywhere.
  if (trimmedPath.endsWith("/")) throw new Error("path must name a file, e.g. kline/workbench.json");
  const target = joinWebDavUrl(config.url, trimmedPath);
  const init = {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader(config.user, config.password),
    },
    body: snapshotBody(snapshot),
  };
  const res = await davRequest(target, init);
  if (res.ok) return { url: target, status: res.status };
  // Missing parent folder: build the chain, then retry the very same PUT once.
  if (res.status === 409 || res.status === 404) {
    if (await ensureDavFolders(config, target)) {
      const retry = await davRequest(target, init);
      if (retry.ok) return { url: target, status: retry.status };
      throw new Error(`${retry.status} ${retry.statusText || "PUT failed"}: ${target}`);
    }
    throw new Error(`${res.status} ${res.statusText || "PUT failed"}: ${target} (parent folders could not be created)`);
  }
  throw new Error(`${res.status} ${res.statusText || "PUT failed"}: ${target}`);
}

export async function webDavGet(config: WebDavConfig): Promise<WorkspaceSnapshot> {
  if (!config.url.trim() || !config.path.trim()) throw new Error("URL/path required");
  const res = await davRequest(joinWebDavUrl(config.url, config.path), {
    method: "GET",
    headers: { Authorization: authHeader(config.user, config.password) },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const text = await res.text();
  return parseSnapshot(JSON.parse(text));
}

/**
 * Where a WebDAV request actually goes.
 *
 *  - desktop shell: straight out through Rust, which has no same-origin policy;
 *  - `npm run demo` dev server: the same request relayed through its own
 *    origin, since a browser will not let the page read a cross-origin
 *    PROPFIND / PUT answer that carries no `Access-Control-Allow-Origin`;
 *  - a static page: direct, where a server without CORS headers is reported as
 *    a CORS failure instead of silently doing nothing.
 */
function davTarget(url: string): string {
  return __WEBDAV_PROXY__ ? `/__webdav?url=${encodeURIComponent(url)}` : url;
}

function davRequest(url: string, init: Parameters<typeof httpRequest>[1]): Promise<HttpText> {
  return httpRequest(davTarget(url), init);
}

export type WebDavTestResult = {
  /** The server answered and accepted the credentials. */
  ok: boolean;
  /** HTTP status of the probe, when there was one. */
  status?: number;
  /** "auth" = 401/403, "cors" = the browser refused the request, "http" = the
   *  server answered with an error, "network" = nothing answered. */
  reason?: "auth" | "cors" | "http" | "network";
};

/**
 * Probe the WebDAV root so 测试链接 can say whether the URL, the credentials
 * and the CORS setup work before the user uploads a workspace over it.
 *
 * PROPFIND with Depth: 0 is what every WebDAV server implements; a few
 * servers reject the preflight, so OPTIONS and a plain GET are tried in turn
 * and any answer (even 405) counts as "the server is reachable".
 */
export async function webDavTest(config: WebDavConfig): Promise<WebDavTestResult> {
  const base = config.url.trim();
  if (!base) throw new Error("URL required");
  const headers = { Authorization: authHeader(config.user, config.password) };
  const attempts: Array<{ method: string; extra?: Record<string, string> }> = [
    { method: "PROPFIND", extra: { Depth: "0", "Content-Type": "application/xml" } },
    { method: "OPTIONS" },
    { method: "GET" },
  ];
  let last: WebDavTestResult = { ok: false, reason: "network" };
  for (const attempt of attempts) {
    let res: HttpText;
    try {
      res = await davRequest(base, { method: attempt.method, headers: { ...headers, ...attempt.extra } });
    } catch {
      // A refused request is usually the server's CORS policy (or no network).
      // Inside the shell and behind the dev relay there is no CORS at all, so a
      // throw here really is "nothing answered".
      last = { ok: false, reason: __WEBDAV_PROXY__ ? "network" : "cors" };
      continue;
    }
    if (res.status === 401 || res.status === 403) return { ok: false, status: res.status, reason: "auth" };
    if (res.ok || res.status === 207 || res.status === 405) return { ok: true, status: res.status };
    last = { ok: false, status: res.status, reason: "http" };
  }
  return last;
}

export function parseSnapshot(data: unknown): WorkspaceSnapshot {
  const s = data as Partial<WorkspaceSnapshot>;
  if (!s || s.format !== "lwcd-workbench" || (s.version !== 1 && s.version !== 2) || !Array.isArray(s.panes)) {
    throw new Error("Not a workbench snapshot");
  }
  return s as WorkspaceSnapshot;
}

export function downloadSnapshot(snapshot: WorkspaceSnapshot, filename: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ── Local autosave: the workspace survives a restart or a reload ─────────── */

const WORKSPACE_KEY = "lwcd.workspace";

/** The last autosaved workspace (raw), or null when there is none / it is corrupt. */
export function loadLocalWorkspace(): unknown | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLocalWorkspace(snapshot: WorkspaceSnapshot): boolean {
  try {
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    // A quota error must never break drawing.
    return false;
  }
}

/** Wipe every key this app owns, so a reset really returns to first-run defaults. */
export function clearLocalWorkspace(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith("lwcd.")) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}

