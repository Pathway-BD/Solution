/*
 * UI test for the install suggestion (V4.13.3): shown on the 1st and the 5th visit in a browser, not on reloads,
 * not after the app is installed. Served from localhost, where the page is installable.
 * Run: node --test tests/install.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const http = require('http');
const fs = require('fs');

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }
const ROOT = path.join(__dirname, '..');

test('install suggestion: 1st and 5th visit only, "Not now" does not stop the 5th, never once installed', { skip: !pw && 'playwright not found', timeout: 90000 }, async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': /\.html$/.test(f) ? 'text/html' : /\.js$/.test(f) ? 'text/javascript' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise(ok => srv.listen(0, ok));
  const url = 'http://localhost:' + srv.address().port + '/index.html';
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const visit = async () => { const p = await ctx.newPage(); await p.goto(url); await p.waitForTimeout(2300);
      const shown = await p.evaluate(() => !!document.querySelector('#instBanner.on')); return { p, shown }; };
    const seen = [];
    for (let i = 1; i <= 6; i++) {
      const { p, shown } = await visit(); seen.push(shown);
      if (i === 1) {
        await p.click('#instBanner [data-act="instLater"]'); await p.waitForTimeout(400);
        assert.strictEqual(await p.$('#instBanner'), null, 'Not now closes it');
        await p.reload(); await p.waitForTimeout(2300);
        assert.strictEqual(await p.evaluate(() => !!document.querySelector('#instBanner.on')), false, 'a reload is not a new visit');
      }
      await p.close();
    }
    assert.deepStrictEqual(seen, [true, false, false, false, true, false], 'shown on visits 1 and 5');

    // once installed: never again, even on a 5th visit
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage(); await p2.goto(url);
    await p2.evaluate(() => { localStorage.setItem(LSKEY + '.visits', '4'); sessionStorage.clear(); localStorage.setItem(LSKEY + '.inst', 'done'); });
    const p3 = await ctx2.newPage(); await p3.goto(url); await p3.waitForTimeout(2300);
    assert.strictEqual(await p3.evaluate(() => [localStorage.getItem(LSKEY + '.visits'), !!document.querySelector('#instBanner.on')].join()), '5,false');
  } finally { await browser.close(); srv.close(); }
});
