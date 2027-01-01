import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { rawFile } from './docs.js';
import { isInside } from './guards.js';

const CANDIDATES = [
  process.env.INVOKE_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

/** A Chrome-family browser on this machine, used headless to render previews. */
export function findBrowser(): string | undefined {
  return CANDIDATES.find((p): p is string => !!p && fs.existsSync(p));
}

/** Hosts a previewed page may load from: web fonts and the common script CDNs. Everything else is blocked. */
const ALLOWED_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'unpkg.com']);
const BOARD = '/__invoke-board.html';

/**
 * Serves the working folder on a private port, so the page is an ordinary web page: it cannot read other files on this
 * machine (file:// is off limits to http pages) and hidden files are never served.
 */
async function serveFolder(folder: string, board: string) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).replace(/^\/+/, '');
    if ('/' + rel === BOARD) { res.writeHead(200, { 'Content-Type': 'text/html' }).end(board); return; }
    try {
      const f = rawFile(folder, rel);
      res.writeHead(200, { 'Content-Type': f.type });
      fs.createReadStream(f.full).pipe(res);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const url = (rel: string) => `${origin}/${rel.split(path.sep).map(encodeURIComponent).join('/')}`;
  return { origin, url, close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }) };
}

/** One headless browser controlled over the DevTools protocol, so pages render at exact device widths. */
async function openBrowser(browser: string, dataDir: string) {
  const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0',
    `--user-data-dir=${dataDir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise<void>(resolve => proc.once('close', () => resolve()));
  let ws: WebSocket | undefined;
  // Waits for the browser to exit, so its profile folder can be removed.
  const close = async () => {
    ws?.close();
    if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    await Promise.race([exited, sleep(3000)]);
  };
  try {
    const wsUrl = await new Promise<string>((resolve, reject) => {
      let err = '';
      const t = setTimeout(() => reject(new Error('The browser did not start in time')), 20_000);
      proc.on('error', e => { clearTimeout(t); reject(new Error(`Could not start the browser: ${e.message}`)); });
      proc.stderr.on('data', (c: Buffer) => {
        err += c.toString();
        const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(t); resolve(m[1]); }
      });
      proc.on('exit', () => { clearTimeout(t); reject(new Error('The browser closed before it was ready')); });
    });
    const port = new URL(wsUrl).port;
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(10_000) })).json() as { type: string; webSocketDebuggerUrl: string }[];
    const page = targets.find(t => t.type === 'page');
    if (!page) throw new Error('The browser opened no page to render in');
    const sock = ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { sock.once('open', resolve); sock.once('error', reject); });

    let n = 0;
    const pending = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void }>();
    const listeners = new Map<string, (params: any) => void>();
    sock.on('message', data => {
      const m = JSON.parse(String(data));
      if (m.method) { listeners.get(m.method)?.(m.params); return; }
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p?.reject(new Error(`Browser: ${m.error.message}`)); else p?.resolve(m.result ?? {});
    });
    // A crashed browser fails every pending call instead of leaving the tool hanging.
    const failAll = () => { for (const p of pending.values()) p.reject(new Error('The browser closed while rendering')); pending.clear(); };
    sock.on('close', failAll);
    proc.on('exit', failAll);
    const send = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
      const id = ++n;
      const t = setTimeout(() => { pending.delete(id); reject(new Error(`The browser did not answer ${method} in time`)); }, 30_000);
      pending.set(id, { resolve: r => { clearTimeout(t); resolve(r); }, reject: e => { clearTimeout(t); reject(e); } });
      sock.send(JSON.stringify({ id, method, params }));
    });
    const on = (method: string, fn: (params: any) => void) => listeners.set(method, fn);
    return { send, on, close };
  } catch (e) {
    await close();
    throw e;
  }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Renders a page or SVG from the session folder as PNG screenshots, so Claude can look at what it designed.
 * Pages are shot at each width; an SVG is shown on a light and a dark background and at icon sizes.
 */
export async function renderPreview(folder: string, rel: string, widths: number[]): Promise<{ label: string; png: string }[]> {
  const full = path.resolve(folder, rel);
  if (!isInside(folder, full) || !fs.existsSync(full)) throw new Error(`No such file in the working folder: ${rel}`);
  if (!/\.(html?|svg)$/i.test(full)) throw new Error('Only .html and .svg files can be previewed');
  const browser = findBrowser();
  if (!browser) throw new Error('No Chrome, Chromium or Edge found to render the preview. Install one, or add the Playwright connector.');
  const relPath = path.relative(folder, full);
  const src = (p: string) => p.split(path.sep).map(encodeURIComponent).join('/');
  const board = `<!doctype html><body style="margin:0">${['#ffffff', '#111111'].map(bg =>
    `<div style="background:${bg};padding:28px;display:flex;align-items:center;gap:28px"><img src="/${src(relPath)}" style="height:140px;max-width:560px">${[64, 32, 16].map(n => `<img src="/${src(relPath)}" width="${n}" height="${n}">`).join('')}</div>`).join('')}</body>`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-preview-'));
  const site = await serveFolder(folder, board);
  let b: Awaited<ReturnType<typeof openBrowser>> | undefined;
  try {
    b = await openBrowser(browser, path.join(tmp, 'profile'));
    const cdp = b;
    // Only the served folder and the allowed hosts load; anything else (other sites, this machine's other servers) is refused.
    cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
      let ok = false;
      try { const u = new URL(request.url); ok = u.origin === site.origin || (u.protocol === 'https:' && ALLOWED_HOSTS.has(u.hostname)); } catch { /* bad URL */ }
      cdp.send(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', ok ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => { /* page moved on */ });
    });
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    const shots: { label: string; url: string; w: number; h: number }[] = [];
    if (/\.svg$/i.test(full)) shots.push({ label: 'on light and dark, then at 64, 32 and 16px', url: site.origin + BOARD, w: 900, h: 400 });
    else for (const w of widths) shots.push({ label: `${w}px wide`, url: site.url(relPath), w, h: w < 600 ? 812 : 900 });
    const out: { label: string; png: string }[] = [];
    for (const s of shots) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: s.w < 600 });
      await cdp.send('Page.navigate', { url: s.url });
      await sleep(1200); // fonts and images
      const m = (await cdp.send('Runtime.evaluate', { returnByValue: true, expression:
        'JSON.stringify({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: document.documentElement.scrollHeight, vp: !!document.querySelector("meta[name=viewport]") })' })).result?.value;
      const { sw, cw, h, vp } = JSON.parse(m ?? '{"sw":0,"cw":0,"h":0,"vp":true}');
      // Full page, capped so very long pages stay readable.
      const height = Math.min(Math.max(h, s.h), s.w < 600 ? 4000 : 3000);
      const shot = await cdp.send('Page.captureScreenshot', { captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.w, height, scale: 1 } });
      if (!shot.data) throw new Error('The browser returned no screenshot');
      const notes = [s.w < 600 && !vp ? 'no viewport meta tag, so phones lay it out at 980px and zoom out' : sw > cw ? `overflows sideways by ${sw - cw}px (content is ${sw}px wide)` : 'no sideways scrolling', h > height ? `page is ${h}px tall, showing the top ${height}px` : ''].filter(Boolean).join('; ');
      out.push({ label: s.label.endsWith('wide') ? `${s.label}: ${notes}` : s.label, png: shot.data });
    }
    return out;
  } finally {
    await b?.close();
    await site.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
}
