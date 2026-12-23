/*
 * Phone "open on desktop" screen (V4.15.5): shown on a touch device narrower than 768px, before the sign-in screen;
 * WhatsApp / Email links carry the current page URL; "Continue on this phone" hides it for the session; desktop never sees it.
 * Run: node --test tests/mobile.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }
const URL_ = 'file://' + path.join(__dirname, '..', 'index.html');

test('mobile gate: phone sees it, desktop never does', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    // phone
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(URL_);
    await p.waitForSelector('#mobGate');
    assert.strictEqual(await p.textContent('#mgTitle'), 'PathwaySolution works best on a computer');
    const site = await p.evaluate(() => location.origin + location.pathname);
    const msg = 'PathwaySolution - open this link on your computer: ' + site;
    assert.strictEqual(await p.getAttribute('#mgWa', 'href'), 'https://wa.me/?text=' + encodeURIComponent(msg));
    const mail = await p.getAttribute('#mgEm', 'href');
    assert.ok(mail.startsWith('mailto:?subject=') && mail.endsWith('&body=' + encodeURIComponent(msg)), mail);
    assert.ok(await p.isVisible('#mgLeave'));
    // the gate is on top of everything (sign-in screen included)
    assert.strictEqual(await p.evaluate(() => { const r = document.getElementById('mobGate').getBoundingClientRect(); return document.elementFromPoint(r.width / 2, 200).closest('#mobGate') ? 'gate' : 'other'; }), 'gate');
    await p.click('#mgCont');
    assert.strictEqual(await p.$('#mobGate'), null, 'hidden after Continue');
    await p.reload(); await p.waitForTimeout(300);
    assert.strictEqual(await p.$('#mobGate'), null, 'remembered for the session');
    // a new session (new tab context) sees it again; Leave with history goes back
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const q = await ctx2.newPage();
    await q.goto('data:text/html,<p id=prev>before</p>'); await q.goto(URL_); await q.waitForSelector('#mobGate');
    await q.click('#mgLeave'); await q.waitForSelector('#prev');
    // the event names only
    const p3 = await ctx2.newPage();
    await p3.goto(URL_); await p3.waitForSelector('#mobGate');
    await p3.evaluate(() => { window.__ev = []; window.PS_GA = 'G-TEST'; window.gtag = (t, n, o) => { if (t === 'event') window.__ev.push([n, Object.keys(o || {}).sort().join(',')]); }; });
    await p3.click('#mgCont');
    assert.deepStrictEqual(await p3.evaluate(() => window.__ev.filter(e => /^mobile_gate_/.test(e[0]))), [['mobile_gate_continue', 'page_path,send_to']]);
    assert.deepStrictEqual(errs, []);
    // desktop: wide, with or without touch
    for (const o of [{ viewport: { width: 1366, height: 800 } }, { viewport: { width: 1366, height: 800 }, hasTouch: true }, { viewport: { width: 700, height: 800 } }]) {
      const d = await (await browser.newContext(o)).newPage();
      await d.goto(URL_); await d.waitForTimeout(300);
      assert.strictEqual(await d.$('#mobGate'), null, 'no gate on ' + JSON.stringify(o));
    }
  } finally { await browser.close(); }
});
