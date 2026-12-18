/*
 * Fit Min/Max (V4.15.1): the button next to Add ingredient moves the kg into each ingredient's own Min/Max with the
 * smallest change (the balancer takes up the rest), and names the limits when they cannot all be met.
 * Also: a Min typed by the user is no longer overruled by the automatic usual Max in Auto-formulate.
 * Run: node --test tests/fit.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }

test('Fit Min/Max button', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const p = await browser.newPage();
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await p.evaluate(() => {
      document.getElementById('psGate')?.classList.remove('on'); document.documentElement.classList.remove('nosess');
      const by = n => S.ingredients.find(g => g.name === n);
      const g = [by('Maize'), by('Soya Meal'), by('Salt'), by('Wheat bran')];
      const f = { id: 'FF', name: 'Fit test', stage: '', type: 'Mash', status: 'active', standard: '', batchKg: 1000, balancer: g[0].id, mmUnit: '%',
        items: [{ ing: g[0].id, kg: 0, min: '', max: '' }, { ing: g[1].id, kg: 400, min: '', max: '35' }, { ing: g[2].id, kg: 4, min: '1.0', max: '' }, { ing: g[3].id, kg: 20, min: '', max: '' }],
        cost: { ...DEFAULT_COST }, salePrice: 0, bagKg: 50 };
      S.formulas.unshift(f); ui.view = 'feed'; ui.feedId = f.id; cache = {}; render();
    });
    await p.click('[data-act="fitMM"]');
    const r = await p.evaluate(() => { const f = curFeed(), q = calcFeed(f).q; return f.items.map(it => +(q[it.ing]).toFixed(2)); });
    assert.deepStrictEqual(r, [620, 350, 10, 20], 'soya down to its Max, salt up to its Min, the balancer takes the rest, wheat bran stays');
    await p.click('[data-act="fitMM"]');
    assert.match(await p.textContent('#toast'), /already inside/);
    // conflict: Min values over 100%
    await p.evaluate(() => { const f = curFeed(); f.items[1].min = '99.5'; f.items[1].max = ''; cache = {}; render(); });
    await p.click('[data-act="fitMM"]');
    assert.match(await p.textContent('#modal'), /add up to/);
    assert.match(await p.textContent('#modal'), /Soya Meal/);
    // Auto-formulate: a Min above the usual Max is kept, not reported as a conflict with no reason
    const o = await p.evaluate(() => { const f = curFeed(); f.items[1].min = ''; f.items[2].min = '3'; f.standard = S.standards[0].id; cache = {};
      const o = optimizeFeed(f); const j = o.V.findIndex(v => v.g.name === 'Salt'); return { lim: !!o.limitsOnly, lo: o.bounds[j][0], hi: o.bounds[j][1] }; });
    assert.strictEqual(o.lim, false); assert.ok(o.hi >= o.lo, 'salt bounds ' + JSON.stringify(o));
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});
