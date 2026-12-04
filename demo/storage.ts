import type { AdjustMode, PeriodSpec } from "./data";
import type { Lang } from "./i18n";
import type { IndicatorConfig } from "./indicators";
import type { DataSourceConfig } from "./provider";
import type { PivotPeriodChoice } from "./support-resistance";
import type { Watchlist } from "./watchlist";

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
  /** Bar the floor pivots are measured on; older snapshots have no basis. */
  srPeriod?: PivotPeriodChoice;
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
  srPeriod: PivotPeriodChoice;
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

export type WebDavConfig = { url: string; path: string; user: string; password: string };

const WEBDAV_KEY = "lwcd.webdav";

export function loadWebDavConfig(): WebDavConfig {
  try {
    const raw = localStorage.getItem(WEBDAV_KEY);
    if (raw) return { url: "", path: "", user: "", password: "", ...JSON.parse(raw) };
  } catch {
    // Ignore bad local settings.
  }
  return { url: "", path: "", user: "", password: "" };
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

export async function webDavPut(config: WebDavConfig, snapshot: WorkspaceSnapshot): Promise<void> {
  if (!config.url.trim() || !config.path.trim()) throw new Error("URL/path required");
  const res = await fetch(joinWebDavUrl(config.url, config.path), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader(config.user, config.password),
    },
    body: JSON.stringify(snapshot),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
}

export async function webDavGet(config: WebDavConfig): Promise<WorkspaceSnapshot> {
  if (!config.url.trim() || !config.path.trim()) throw new Error("URL/path required");
  const res = await fetch(joinWebDavUrl(config.url, config.path), {
    method: "GET",
    headers: { Authorization: authHeader(config.user, config.password) },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const data: unknown = await res.json();
  return parseSnapshot(data);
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
    let res: Response;
    try {
      res = await fetch(base, { method: attempt.method, headers: { ...headers, ...attempt.extra } });
    } catch {
      // A refused request is usually the server's CORS policy (or no network).
      last = { ok: false, reason: "cors" };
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

