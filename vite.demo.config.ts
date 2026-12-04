import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'fs';
import http from 'node:http';
import https from 'node:https';

// Demo (npm run demo / build:demo): root demo/, static data in demo/public
// (SPY.csv). The demo imports the library from source (../src).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8'));

/**
 * WebDAV over the dev server's own origin.
 *
 * A browser refuses to hand a cross-origin `PROPFIND` / `PUT` response to the
 * page unless the server answers with `Access-Control-Allow-Origin` — and most
 * WebDAV servers (Nextcloud, 坚果云, Synology) do not, because they were never
 * meant to be called from a page. That refusal is exactly the "服务器没有允许
 * 浏览器跨域" the settings dialog used to report, with no way forward.
 *
 * The desktop shell solves it in Rust (no same-origin policy there); a browser
 * tab has no such escape, so while `npm run demo` is serving, the same
 * requests can be relayed through this same-origin route. It exists only in
 * the dev server: the static build has no backend, and the app then reports
 * the CORS refusal honestly instead of pretending it tried.
 *
 * The relay uses node:http with `agent: false` — one fresh connection per
 * request. Reusing a keep-alive socket across a bodyless MKCOL that follows a
 * bodied PUT corrupted the request line (the PUT body leaked into it and the
 * server answered 501 "unsupported method").
 */
function webdavProxy(): Plugin {
  return {
    name: 'lwcd-webdav-proxy',
    configureServer(server) {
      server.middlewares.use('/__webdav', async (req, res) => {
        const target = new URL(req.url ?? '', 'http://127.0.0.1').searchParams.get('url');
        if (!target || !/^https?:\/\//i.test(target)) {
          res.statusCode = 400;
          res.end('url parameter missing');
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value !== 'string') continue;
          // Hop-by-hop and browser-only headers must not be forwarded.
          if (['host', 'connection', 'content-length', 'origin', 'referer', 'accept-encoding'].includes(key)) continue;
          headers[key] = value;
        }
        await new Promise<void>((resolve) => {
          const mod = target.startsWith('https') ? https : http;
          const upstream = mod.request(target, {
            method: req.method ?? 'GET',
            headers,
            agent: false, // fresh connection per request; see the note above
          }, (answer) => {
            res.statusCode = answer.statusCode ?? 502;
            const type = answer.headers['content-type'];
            if (type) res.setHeader('content-type', type);
            answer.pipe(res);
            answer.on('end', () => resolve());
          });
          upstream.on('error', (err) => {
            if (!res.headersSent) {
              res.statusCode = 502;
              res.setHeader('content-type', 'text/plain; charset=utf-8');
            }
            res.end(err instanceof Error ? err.message : String(err));
            resolve();
          });
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          if (body) headers['content-length'] = String(body.length);
          upstream.end(body);
        });
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  define: {
    __VERSION__: JSON.stringify(version),
    // True only while `npm run demo` serves: see webdavProxy().
    __WEBDAV_PROXY__: JSON.stringify(command === 'serve'),
  },
  root: 'demo',
  publicDir: 'public',
  base: '/lightweight-charts-drawing/',
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    open: false,
  },
  plugins: [webdavProxy()],
}));
