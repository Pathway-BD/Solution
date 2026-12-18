/*
 * UI test for start-up (V4.13): after sign-in the page asks the server once for its data (psOpen) and loads the
 * board lists at the same time; an older server (no psOpen) still works through the old steps.
 * Run: node --test tests/startup.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }

async function signIn(oldServer) {
  const browser = await pw.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.addInitScript(old => {
    const calls = window.__calls = [];
    const data = () => { const d = migrate(clone(SEED)); d.formulas = [{ id: 'Fx', name: 'From Drive', stage: '', type: 'Mash', date: '', customer: '', status: 'active', standard: '', batchKg: 1000, balancer: '', items: [], cost: {}, salePrice: 0, bagKg: 50 }];
      return JSON.stringify({ app: 'PathwaySolution', schema: DATA_SCHEMA, data: d }); };
    const file = { id: 'file1', name: 'data.json', token: 'T1', savedAt: Date.now(), savedBy: 'admin' };
    const ans = { psLogin: { role: 'member', user: '1001', token: 'a.' + 'b'.repeat(64), member: { no: '1001', name: 'Green Farm' } },
      psOpen: () => ({ user: '1001', folder: '1001 · Green Farm', file, text: data() }), psBoardList: { items: [], canPost: true },
      psInfo: { user: '1001', folder: '1001 · Green Farm' }, psList: [file], psLoad: () => Object.assign({ text: data() }, file) };
    const run = () => { let ok = () => {}, bad = () => {}, px = null; const api = { withSuccessHandler(f) { ok = f; return px; }, withFailureHandler(f) { bad = f; return px; } };
      return px = new Proxy(api, { get(t, fn) { if (fn in t) return t[fn]; return (...a) => { calls.push({ fn, t: performance.now() }); setTimeout(() => {
        if (old && fn === 'psOpen') bad(new Error('Unknown request.')); else if (fn in ans) ok(JSON.parse(JSON.stringify(typeof ans[fn] === 'function' ? ans[fn]() : ans[fn]))); else bad(new Error('not stubbed ' + fn)); }, 30); }; } }); };
    window.google = { script: { get run() { return run(); } } };
  }, !!oldServer);
  await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
  await page.waitForSelector('#psNo');
  await page.fill('#psNo', '1001'); await page.fill('#psPw', 'secret123'); await page.click('#psGo');
  await page.waitForFunction(() => S.formulas.some(f => f.name === 'From Drive') && drive.file && drive.ready, null, { timeout: 15000 });
  const calls = await page.evaluate(() => __calls);
  return { browser, page, calls, errs };
}

test('start-up: one data request after sign-in, board lists load alongside', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const { browser, page, calls, errs } = await signIn(false);
  try {
    const names = calls.map(c => c.fn);
    assert.deepStrictEqual(names.filter(n => /^ps(Open|Info|Meta|Load|List)$/.test(n)), ['psOpen'], 'only psOpen: ' + names.join(','));
    assert.strictEqual(names.filter(n => n === 'psBoardList').length, 2, 'notices and free board');
    const open = calls.find(c => c.fn === 'psOpen'), lists = calls.filter(c => c.fn === 'psBoardList');
    assert.ok(lists.every(c => c.t <= open.t + 5), 'board lists are asked for no later than the data');
    const f = await page.evaluate(() => drive.file);
    assert.strictEqual(f.id, 'file1', 'the opened file keeps its id (V4.14 fix)'); assert.strictEqual(f.token, 'T1');
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});

test('start-up: an older server without psOpen still opens the data', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const { browser, calls, errs } = await signIn(true);
  try {
    const names = calls.map(c => c.fn).filter(n => /^ps(Open|Info|Meta|Load|List)$/.test(n));
    assert.deepStrictEqual(names, ['psOpen', 'psInfo', 'psList', 'psLoad']);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});
