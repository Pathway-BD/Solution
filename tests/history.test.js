/*
 * UI test for Formula history and Price simulation (V4.14): the two buttons under Save version / Find lowest cost.
 * Run: node --test tests/history.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }

test('formula history and price simulation popups', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 820 } });
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await p.evaluate(() => {
      document.getElementById('psGate')?.classList.remove('on'); document.documentElement.classList.remove('nosess');
      const g = S.ingredients.slice(0, 4); g.forEach((x, i) => x.price = [0.3, 0.5, 1, 2][i]);
      const f = { id: 'FT', name: 'Test feed', stage: '', type: 'Mash', date: '', customer: '', status: 'active', standard: '', batchKg: 1000, balancer: g[0].id,
        items: g.map((x, i) => ({ ing: x.id, kg: [0, 300, 100, 50][i] })), cost: { ...DEFAULT_COST }, salePrice: 0, bagKg: 50 };
      S.formulas.unshift(f); ui.view = 'feed'; ui.feedId = f.id; S.archive = [];
      S.archive.push(makeArch(f, { version: 1 })); f.items[1].kg = 320; cache = {};
      g[1].price = 0.6; cache = {}; S.archive.push(makeArch(f, { version: 2 })); f.items[2].kg = 80; cache = {}; render();
    });
    // history: v1, v2 and the unsaved current formula
    await p.click('[data-act="fxHist"]');
    // V4.15.2: opens on Summary (two sheets: Summary, Compare)
    assert.deepStrictEqual(await p.$$eval('[data-act="fxhTab"]', b => b.map(x => x.textContent)), ['Summary', 'Compare']);
    await p.waitForSelector('#lcCost svg'); await p.waitForSelector('#lcIng svg');
    await p.hover('#lcCost rect[data-i="1"]');
    assert.match(await p.textContent('#lcCost .lctip'), /v2/);
    await p.click('[data-act="fxhTab"][data-v="compare"]');
    const heads = await p.$$eval('.fxht thead th', t => t.map(x => [...x.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('')));
    assert.strictEqual(await p.textContent('.fxhcmp thead th.cur .fxcur'), 'Current', 'newest column marked as current');
    assert.deepStrictEqual(heads.slice(1), ['Now', 'v2', 'v1'], 'newest on the left');
    const row = await p.$$eval('.fxht tbody tr', r => r.map(x => [...x.children].map(c => c.textContent.trim())));
    const soy = row.find(r => r[0] && r.length === 4 && /320/.test(r[2]));
    assert.ok(soy && /▲ 20/.test(soy[2]), 'kg change shown: ' + JSON.stringify(row));
    // V4.15.3: % and cost views
    await p.click('[data-act="fxhCmp"][data-v="pct"]');
    assert.match(await p.textContent('.fxhcmp tbody'), /%/);
    await p.click('[data-act="fxhCmp"][data-v="cost"]');
    assert.match(await p.textContent('.fxhcmp tbody'), /Batch cost/);
    const v2 = await p.$$eval('.fxhcmp tbody tr', r => r.map(x => [...x.children].map(c => c.textContent.trim())));
    const s2 = v2.find(r => /▲/.test(r[2]) && !/Batch|Cost/.test(r[0]));
    assert.ok(s2, 'cost change shown: ' + JSON.stringify(v2));
    await p.click('[data-act="fxhTab"][data-v="summary"]');
    assert.ok(await p.$('#lcCost .lcv'), 'values on the cost chart');
    await p.click('#modal [data-act="closeModal"]');
    // simulation: type a new price (double) for one ingredient → raw cost goes up by its share
    await p.click('[data-act="fxSim"]'); await p.waitForSelector('.psi');
    const before = await p.evaluate(() => calcFeed(curFeed()).rawKg);
    const x0 = await p.evaluate(() => { const x = fxSimRows(curFeed())[0]; return { id: x.id, price: x.price, share: x.kg * x.price / calcFeed(curFeed()).total }; });
    await p.fill(`.psi[data-psim="${x0.id}"]`, String(x0.price * 2));
    let s = await p.evaluate(() => fxSimCalc(curFeed()));
    assert.ok(Math.abs(s.raw1 - (before + x0.share)) < 1e-9, 'raw cost + share');
    assert.match(await p.textContent(`#psP_${x0.id}`), /\+100/);
    assert.ok(await p.$('#psPie svg path'), 'pie of the cost share');
    await p.fill('#psAll', '10'); await p.click('[data-act="psimAll"]');
    s = await p.evaluate(() => fxSimCalc(curFeed()));
    assert.ok(Math.abs(s.raw1 - before * 1.1) < 1e-6, 'all prices +10% → raw cost +10%');
    assert.strictEqual(await p.evaluate(() => calcFeed(curFeed()).rawKg), before, 'nothing saved yet');
    // Update RM with new prices (our RM: the ingredient prices), with a Back / Update RM check first
    await p.click('[data-act="psimReset"]');
    await p.fill(`.psi[data-psim="${x0.id}"]`, '0.75'); await p.click('#psSave');
    await p.click('[data-act="fxSimBack"]'); await p.waitForSelector('.psi');
    assert.strictEqual(await p.inputValue(`.psi[data-psim="${x0.id}"]`), '0.75', 'Back keeps the typed price');
    await p.click('#psSave'); await p.click('#modal [data-act="mOk"]'); await p.waitForSelector('.psi');
    assert.strictEqual(await p.evaluate(id => ing(id).price, x0.id), 0.75);
    assert.ok(await p.evaluate(id => S.priceLog.some(l => l.id === id && l.to === 0.75), x0.id), 'logged in the price history');
    // Change RM: refused when the RM lacks an ingredient, done when it has them all
    const ids = await p.evaluate(() => fxSimRows(curFeed()).map(x => x.id));
    await p.evaluate(ids => { S.matrices = [{ id: 'MA', name: 'Short RM', rows: [{ ing: ids[0], price: 1, nut: {} }] }, { id: 'MB', name: 'Full RM', rows: ids.map(i => ({ ing: i, price: 2, nut: {} })) }]; }, ids);
    await p.click('#modal [data-act="closeModal"]'); await p.click('[data-act="fxSim"]');
    await p.selectOption('#psRm', 'MA');
    assert.match(await p.textContent('#psMsg'), /Short RM has no data for .*cannot be changed/);
    assert.ok(await p.isDisabled('[data-act="psimRm"]'));
    await p.selectOption('#psRm', 'MB'); await p.click('[data-act="psimRm"]');
    assert.strictEqual(await p.evaluate(() => curFeed().matrix), 'MB');
    assert.ok(Math.abs(await p.evaluate(() => calcFeed(curFeed()).rawKg) - 2) < 1e-9, 'prices now from Full RM');
    // Update RM writes into the customer RM rows
    await p.fill(`.psi[data-psim="${ids[0]}"]`, '3'); await p.click('#psSave'); await p.click('#modal [data-act="mOk"]');
    assert.strictEqual(await p.evaluate(id => S.matrices[1].rows.find(r => r.ing === id).price, ids[0]), 3);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});
