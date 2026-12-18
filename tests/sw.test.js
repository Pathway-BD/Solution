/*
 * Service worker test (V4.14): the page opens from the cache (cache-first), a newer page on the server is stored for
 * the next visit and announced with a "new version" bar, and the page still opens when the server cannot be reached.
 * Run: node --test tests/sw.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const http = require('http');
const fs = require('fs');

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }
const ROOT = path.join(__dirname, '..');

test('service worker: cache-first page, update notice, works offline', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  let ver = 'v0', up = true;
  const srv = http.createServer((q, r) => {
    if (!up) { r.destroy(); return; }
    const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    let body = fs.readFileSync(f); if (/index\.html$/.test(f)) body = Buffer.from(body.toString().replace('</body>', '<i id="ver">' + ver + '</i></body>'));
    r.writeHead(200, { 'Content-Type': /\.html$/.test(f) ? 'text/html' : /\.js$/.test(f) ? 'text/javascript' : 'application/octet-stream' }); r.end(body);
  });
  await new Promise(ok => srv.listen(0, ok));
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await pw.chromium.launch();
  try {
    const p = await (await browser.newContext()).newPage();
    await p.goto(url); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(300);
    await p.reload();
    assert.ok(await p.evaluate(() => !!navigator.serviceWorker.controller), 'page is controlled');
    ver = 'v1'; await p.reload();
    assert.strictEqual(await p.textContent('#ver'), 'v0', 'cache-first: the stored page is shown at once');
    await p.waitForSelector('#updBar', { timeout: 6000 });
    await p.reload();
    assert.strictEqual(await p.textContent('#ver'), 'v1', 'the newer page was stored for the next visit');
    up = false; await p.reload();
    assert.strictEqual(await p.textContent('#ver'), 'v1', 'opens without the server');
  } finally { await browser.close(); srv.close(); }
});
