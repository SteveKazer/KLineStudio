/** package.json version, replaced at build time (vite.config.ts and
 *  vite.demo.config.ts `define`). */
declare const __VERSION__: string;

/** True only while the demo dev server runs, because that server also relays
 *  cross-origin WebDAV requests (`/__webdav?url=...`). */
declare const __WEBDAV_PROXY__: boolean;
