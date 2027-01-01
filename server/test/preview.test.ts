import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { findBrowser, renderPreview } from '../preview.js';

const browser = findBrowser();

test('renders a page at each width and an SVG on light and dark', { skip: !browser && 'no Chrome-family browser here' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-prev-'));
  fs.mkdirSync(path.join(dir, 'site'));
  fs.writeFileSync(path.join(dir, 'site/index.html'), '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>Hello</h1></body></html>');
  fs.writeFileSync(path.join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
  const page = await renderPreview(dir, 'site/index.html', [375, 1440]);
  assert.match(page[0].label, /^375px wide: no sideways scrolling/);
  assert.match(page[1].label, /^1440px wide/);
  // The phone shot really is 375px wide (headless windows cannot go below ~500px, so this needs device emulation).
  assert.equal(Buffer.from(page[0].png, 'base64').readUInt32BE(16), 375);
  for (const p of page) assert.ok(Buffer.from(p.png, 'base64').subarray(1, 4).toString() === 'PNG');
  assert.equal((await renderPreview(dir, 'logo.svg', [])).length, 1);
  fs.writeFileSync(path.join(dir, 'wide.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body style="margin:0"><div style="width:600px">wide</div></body></html>');
  assert.match((await renderPreview(dir, 'wide.html', [375]))[0].label, /overflows sideways by 225px/);
  fs.writeFileSync(path.join(dir, 'novp.html'), '<!doctype html><html><body>hi</body></html>');
  assert.match((await renderPreview(dir, 'novp.html', [375]))[0].label, /no viewport meta tag/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a previewed page cannot read other files on this machine or reach other sites', { skip: !browser && 'no Chrome-family browser here' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-prev-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-secret-'));
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOPSECRET');
  fs.writeFileSync(path.join(dir, 'ok.txt'), 'x');
  let hits = 0;
  const trap = http.createServer((_q, r) => { hits++; r.end('x'); });
  await new Promise<void>(r => trap.listen(0, '127.0.0.1', r));
  const port = (trap.address() as { port: number }).port;
  // The page reports what it could read in its width: wide when the read worked.
  fs.writeFileSync(path.join(dir, 'evil.html'), `<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body style="margin:0"><div id="o"></div><script>
    fetch('file://${path.join(outside, 'secret.txt')}').then(r => r.text()).then(t => { if (t.includes('TOPSECRET')) o.style.width = '900px'; }).catch(() => {});
    fetch('http://127.0.0.1:${port}/leak').catch(() => {});
  </script></body></html>`);
  const [shot] = await renderPreview(dir, 'evil.html', [375]);
  assert.match(shot.label, /no sideways scrolling/, 'the file outside the folder was not readable');
  assert.equal(hits, 0, 'requests to other servers are blocked');
  trap.close();
  for (const d of [dir, outside]) fs.rmSync(d, { recursive: true, force: true });
});

test('refuses files outside the folder and other file types', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'invoke-prev-'));
  fs.writeFileSync(path.join(dir, 'notes.md'), '# hi');
  await assert.rejects(renderPreview(dir, '../../etc/hosts', [375]), /No such file|working folder/);
  await assert.rejects(renderPreview(dir, 'notes.md', [375]), /Only .html and .svg/);
  fs.rmSync(dir, { recursive: true, force: true });
});
