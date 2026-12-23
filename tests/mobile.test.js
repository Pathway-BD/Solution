/*
 * Phone screen (V4.15.5): smartphones get "Please use a desktop or tablet" with Leave page and, under it,
 * "Send link to desktop" (WhatsApp / Email) carrying the current page URL. No "continue on this phone".
 * Tablets and desktops never see it. Run: node --test tests/mobile.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }
const URL_ = 'file://' + path.join(__dirname, '..', 'index.html');

test('phone screen: send link to desktop', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ ...pw.devices['iPhone 13'] });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(URL_);
    assert.ok(await p.isVisible('#phoneGate'), 'phone screen shown');
    const site = await p.evaluate(() => location.origin + location.pathname);
    const msg = 'PathwaySolution - open this link on your computer: ' + site;
    assert.strictEqual(await p.getAttribute('#phoneWa', 'href'), 'https://wa.me/?text=' + encodeURIComponent(msg));
    const mail = await p.getAttribute('#phoneEm', 'href');
    assert.ok(mail.startsWith('mailto:?subject=') && mail.endsWith('&body=' + encodeURIComponent(msg)), mail);
    // the send buttons sit under Leave page; no way to continue on the phone
    const y = await p.evaluate(() => ['phoneExit', 'phoneWa', 'phoneEm'].map(id => document.getElementById(id).getBoundingClientRect().top));
    assert.ok(y[0] < y[1] && y[1] < y[2], 'order: Leave, WhatsApp, Email ' + y);
    assert.doesNotMatch(await p.textContent('#phoneGate'), /continue/i);
    // analytics: event name only
    await p.evaluate(() => { window.__ev = []; window.PS_GA = 'G-TEST'; window.gtag = (t, n, o) => { if (t === 'event') window.__ev.push([n, Object.keys(o || {}).sort().join(',')]); }; });
    await p.evaluate(() => { document.getElementById('phoneEm').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
    assert.deepStrictEqual(await p.evaluate(() => window.__ev), [['mobile_gate_email', 'page_path,send_to']]);
    assert.deepStrictEqual(errs, []);
    // tablet and desktop: never
    for (const o of [pw.devices['iPad (gen 7)'], { viewport: { width: 1366, height: 800 } }, { viewport: { width: 1366, height: 800 }, hasTouch: true }]) {
      const d = await (await browser.newContext(o)).newPage();
      await d.goto(URL_); await d.waitForTimeout(200);
      assert.strictEqual(await d.isVisible('#phoneGate'), false, 'no phone screen on ' + (o.userAgent || JSON.stringify(o.viewport)));
    }
  } finally { await browser.close(); }
});
