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
    await p.waitForSelector('#lcCost svg'); await p.waitForSelector('#lcIng svg');
    const heads = await p.$$eval('.fxht thead th', t => t.map(x => x.childNodes[0] && x.childNodes[0].textContent.trim()));
    assert.deepStrictEqual(heads.slice(1), ['v1', 'v2', 'Now']);
    const row = await p.$$eval('.fxht tbody tr', r => r.map(x => [...x.children].map(c => c.textContent.trim())));
    const soy = row.find(r => r[0] && r.length === 4 && /320/.test(r[2]));
    assert.ok(soy && /▲ 20/.test(soy[2]), 'kg change shown: ' + JSON.stringify(row));
    await p.hover('#lcCost rect[data-i="1"]');
    assert.match(await p.textContent('#lcCost .lctip'), /v2/);
    await p.click('#modal [data-act="closeModal"]');
    // simulation: +100% on one ingredient changes the raw cost by its share
    await p.click('[data-act="fxSim"]'); await p.waitForSelector('.psi');
    const before = await p.evaluate(() => calcFeed(curFeed()).rawKg);
    const id = await p.evaluate(() => fxSimRows(curFeed())[0].id), share = await p.evaluate(() => { const x = fxSimRows(curFeed())[0]; return x.kg * x.price / calcFeed(curFeed()).total; });
    await p.fill(`.psi[data-psim="${id}"]`, '100');
    const s = await p.evaluate(() => fxSimCalc(curFeed()));
    assert.ok(Math.abs(s.raw1 - (before + share)) < 1e-9, 'raw cost + share');
    assert.match(await p.textContent('#psSum'), /\+/);
    await p.fill('#psAll', '10'); await p.click('[data-act="psimAll"]');
    const s2 = await p.evaluate(() => fxSimCalc(curFeed()));
    assert.ok(Math.abs(s2.raw1 - before * 1.1) < 1e-9, 'all prices +10% → raw cost +10%');
    assert.strictEqual(await p.evaluate(() => calcFeed(curFeed()).rawKg), before, 'nothing saved');
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});
