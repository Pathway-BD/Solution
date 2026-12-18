/*
 * UI test for My account (V4.9.1): the Password and Email sections fold, closed by default.
 * Run: node --test tests/account.test.js   (skipped if playwright is missing)
 * The Apps Script bridge (google.script.run) is stubbed, so no server is needed.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }

test('My account: Password and Email fold, open on click / keyboard, stay open with a message', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.addInitScript(() => {
      const calls = window.__calls = [];
      const run = () => {
        let ok = () => {}, bad = () => {};
        let px = null;
        const api = { withSuccessHandler(f) { ok = f; return px; }, withFailureHandler(f) { bad = f; return px; } };
        return px = new Proxy(api, { get(t, fn) {
          if (fn in t) return t[fn];
          return (...a) => { calls.push(fn); setTimeout(() => {
            if (fn === 'psSetEmail') ok({ role: 'member', no: '1001', name: 'Green Farm', email: a[2] });
            else if (fn === 'psChangePassword') bad(new Error('The current password is wrong.'));
            else if (fn === 'psAccount') ok({ role: 'member', no: '1001', name: 'Green Farm', email: '' });
            else bad(new Error('not stubbed: ' + String(fn)));
          }, 10); };
        } });
      };
      window.google = { script: { get run() { return run(); } } };
    });
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof psAccountGate === 'function');
    await page.evaluate(() => { psSess.token = 't'; psSess.no = '1001'; psSess.role = 'member';
      psSess.acc = { role: 'member', no: '1001', name: 'Green Farm', email: '' }; psSess.accTok = 't'; psAccountGate(); });

    const state = () => page.evaluate(() => ['pw', 'email'].map(k => {
      const b = document.getElementById('accTog-' + k), body = document.getElementById('accBody-' + k);
      return { exp: b.getAttribute('aria-expanded'), hidden: body.hidden, controls: b.getAttribute('aria-controls'), tag: b.tagName };
    }));
    let s = await state();
    assert.deepStrictEqual(s.map(x => [x.exp, x.hidden]), [['false', true], ['false', true]], 'both closed by default');
    assert.deepStrictEqual(s.map(x => [x.controls, x.tag]), [['accBody-pw', 'BUTTON'], ['accBody-email', 'BUTTON']]);
    assert.strictEqual(await page.isVisible('#accOld'), false);
    assert.strictEqual(await page.textContent('#accTog-pw'), '▸Change password');

    await page.click('#accTog-pw');
    s = await state(); assert.deepStrictEqual([s[0].exp, s[0].hidden, s[1].exp], ['true', false, 'false'], 'click opens Password only');
    assert.strictEqual(await page.isVisible('#accOld'), true);
    await page.click('#accTog-pw');
    assert.deepStrictEqual((await state())[0].exp, 'false', 'click again closes');

    await page.focus('#accTog-email'); await page.keyboard.press('Enter');
    assert.strictEqual((await state())[1].exp, 'true', 'Enter opens');
    await page.keyboard.press('Space');
    assert.strictEqual((await state())[1].exp, 'false', 'Space closes');

    // validation error: open, submit empty, close attempt is the user's choice – the message itself re-opens a closed section
    await page.click('#accTog-pw'); await page.click('#accPwGo');
    assert.match(await page.textContent('#accPwMsg'), /Enter your current password/);
    assert.strictEqual((await state())[0].exp, 'true');
    await page.evaluate(() => { accSetOpen('pw', false); accMsg('accPwMsg', 'The two new passwords are not the same.'); });
    assert.deepStrictEqual((await state())[0].hidden, false, 'a message opens its section');

    // server error after submit stays visible
    await page.fill('#accOld', 'oldpass12'); await page.fill('#accNew', 'newpass123'); await page.fill('#accNew2', 'newpass123');
    await page.click('#accPwGo');
    await page.waitForFunction(() => /wrong/.test(document.getElementById('accPwMsg').textContent));
    assert.strictEqual((await state())[0].exp, 'true');

    // success after save: the panel is redrawn and Email stays open with its message
    await page.click('#accTog-email'); if ((await state())[1].exp !== 'true') await page.click('#accTog-email');
    await page.fill('#accEmail', 'farm@example.com'); await page.fill('#accEmPw', 'pass12345');
    await page.click('#accEmGo');
    await page.waitForFunction(() => /Email saved/.test((document.getElementById('accEmMsg') || {}).textContent || ''));
    s = await state();
    assert.deepStrictEqual([s[1].exp, s[1].hidden], ['true', false], 'success message kept open after the redraw');
    assert.match(await page.textContent('#accPanel .acc-info'), /farm@example\.com/);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});

test('Sign-in: "Keep me signed in (12 months)" is on by default and keeps the sign-in after the browser closes', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    await ctx.addInitScript(() => {
      const calls = window.__calls = [];
      const run = () => { let ok = () => {}, px = null; const api = { withSuccessHandler(f) { ok = f; return px; }, withFailureHandler() { return px; } };
        return px = new Proxy(api, { get(t, fn) { if (fn in t) return t[fn]; return (...a) => { calls.push({ fn, a }); setTimeout(() => ok(fn === 'psLogin' ? { role: 'member', user: '1001', token: 'tok.' + 'a'.repeat(64), member: { no: '1001', name: 'Green Farm' } } : fn === 'psList' ? [] : {}), 5); }; } }); };
      window.google = { script: { get run() { return run(); } } };
    });
    const url = 'file://' + path.join(__dirname, '..', 'index.html');
    await page.goto(url);
    await page.waitForSelector('#psKeepIn');
    assert.strictEqual(await page.isChecked('#psKeepIn'), true, 'on by default');
    assert.strictEqual((await page.textContent('label.gkeep')).trim(), 'Keep me signed in on this computer');
    await page.fill('#psNo', '1001'); await page.fill('#psPw', 'secret123'); await page.click('#psGo');
    await page.waitForFunction(() => __calls.some(c => c.fn === 'psLogin'));
    assert.deepStrictEqual(await page.evaluate(() => __calls.find(c => c.fn === 'psLogin').a), ['1001', 'secret123', true]);
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem(PS_SKEY) || '{}').no === '1001'));
    assert.strictEqual(await page.evaluate(() => sessionStorage.getItem(PS_SKEY)), null);
    // a new tab of the same browser (no sessionStorage) is still signed in
    const p2 = await ctx.newPage(); await p2.goto(url);
    await p2.waitForFunction(() => psSess.token && psSess.no === '1001');
    // unticked: only for this tab, and remembered as the choice
    await page.evaluate(() => psSignOut()); await page.waitForSelector('#psKeepIn');
    assert.strictEqual(await page.evaluate(() => localStorage.getItem(PS_SKEY)), null, 'sign-out forgets it');
    await page.uncheck('#psKeepIn'); await page.fill('#psNo', '1001'); await page.fill('#psPw', 'secret123'); await page.click('#psGo');
    await page.waitForFunction(() => !!sessionStorage.getItem(PS_SKEY));
    assert.deepStrictEqual(await page.evaluate(() => __calls.filter(c => c.fn === 'psLogin').pop().a[2]), false);
    assert.strictEqual(await page.evaluate(() => localStorage.getItem(PS_SKEY)), null);
    await page.evaluate(() => psSignOut()); await page.waitForSelector('#psKeepIn');
    assert.strictEqual(await page.isChecked('#psKeepIn'), false, 'the last choice is kept');
  } finally { await browser.close(); }
});
