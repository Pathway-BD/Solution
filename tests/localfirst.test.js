/*
 * UI test for local-first start-up (V4.14): with a saved sign-in, the member's data and board lists come from this
 * browser at once and are checked with the server in the background. Served from localhost (IndexedDB, service worker).
 * Run: node --test tests/localfirst.test.js   (skipped if playwright is missing)
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const http = require('http');
const fs = require('fs');

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }
const ROOT = path.join(__dirname, '..');

function serve() {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': /\.html$/.test(f) ? 'text/html' : /\.js$/.test(f) ? 'text/javascript' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  return new Promise(ok => srv.listen(0, () => ok(srv)));
}
/* google.script.run stub. localStorage.__srv = {hold:[fn,...], file:'name of the formula on the server', token}.
   Held calls wait for __resolve(fn, answer) from the test. Calls are recorded in __calls (fn, done). */
function stub() {
  const cfg = () => JSON.parse(localStorage.getItem('__srv') || '{}');
  const calls = window.__calls = [], pend = window.__pend = {};
  const text = name => { const d = migrate(clone(SEED)); d.formulas = [{ id: 'Fx', name, stage: '', type: 'Mash', date: '', customer: '', status: 'active', standard: '', batchKg: 1000, balancer: '', items: [], cost: {}, salePrice: 0, bagKg: 50 }];
    return JSON.stringify({ app: 'PathwaySolution', schema: DATA_SCHEMA, data: d }); };
  window.__text = text;
  const file = () => ({ id: 'file1', name: 'data.json', token: cfg().token || 'T1', savedAt: Date.now(), savedBy: 'someone' });
  const ans = {
    psLogin: (v) => ({ role: 'member', user: v, token: 'a.' + 'b'.repeat(64), member: { no: v, name: 'Farm ' + v } }),
    psOpen: (s, o) => (o.token && o.token === file().token ? { user: s.no, folder: 'f', file: file() } : { user: s.no, folder: 'f', file: file(), text: text(cfg().file || 'Server data') }),
    psBoardList: (s, o) => ({ items: [{ id: 'p1', title: 'Notice from ' + (cfg().file || 'server'), created: 1, author: 'Admin', authorNo: 'admin' }], canPost: true }),
    psSave: () => ({ ok: true, file: Object.assign(file(), { token: 'S' + Date.now() }) }), psLogout: { ok: true } };
  window.__resolve = (fn, v) => { const p = pend[fn]; if (!p) return false; delete pend[fn]; p.ok(JSON.parse(JSON.stringify(v === undefined ? p.def() : v))); p.c.done = true; return true; };
  const run = () => { let ok = () => {}, bad = () => {}, px = null; const api = { withSuccessHandler(f) { ok = f; return px; }, withFailureHandler(f) { bad = f; return px; } };
    return px = new Proxy(api, { get(t, fn) { if (fn in t) return t[fn]; return (...a) => { const c = { fn, done: false }; calls.push(c);
      const def = () => typeof ans[fn] === 'function' ? ans[fn](...a) : ans[fn];
      if (!(fn in ans)) return setTimeout(() => bad(new Error('not stubbed ' + fn)), 5);
      if ((cfg().hold || []).includes(fn)) { pend[fn] = { ok, c, def }; return; }
      setTimeout(() => { c.done = true; ok(JSON.parse(JSON.stringify(def()))); }, 20); }; } }); };
  window.google = { script: { get run() { return run(); } } };
}
const setSrv = (p, cfg) => p.evaluate(c => localStorage.setItem('__srv', JSON.stringify(c)), cfg);
const names = p => p.evaluate(() => S.formulas.map(f => f.name));
/* waits until an async check in the page is true (waitForFunction does not wait for promises) */
async function until(p, fn, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { if (await p.evaluate(fn)) return; await p.waitForTimeout(50); } throw new Error('timed out: ' + fn); }

test('local-first start-up: cache hit, version change, unsaved edits, sign-out and another member', { skip: !pw && 'playwright not found', timeout: 120000 }, async () => {
  const srv = await serve(), url = 'http://localhost:' + srv.address().port + '/index.html';
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' });
    await ctx.addInitScript(stub);
    const errs = []; ctx.on('weberror', e => errs.push(String(e.error())));

    // 1. first sign-in: data from the server, then kept in this browser
    let p = await ctx.newPage(); await p.goto(url); await setSrv(p, { file: 'Server v1', token: 'T1' });
    await p.waitForSelector('#psNo'); await p.fill('#psNo', '1001'); await p.fill('#psPw', 'secret123'); await p.click('#psGo');
    await p.waitForFunction(() => drive.ready && S.formulas.some(f => f.name === 'Server v1'));
    await until(p, async () => { const c = await pcache.get('mc:1001.1001'); return !!(c && c.text && c.text.includes('Server v1') && c.file.token === 'T1' && c.lists && c.lists.notice && c.lists.free); });
    await setSrv(p, { file: 'Server v1', token: 'T1', hold: ['psOpen', 'psBoardList'] }); await p.close();

    // 2. cache hit: the data and the board list are on screen before any server call has answered
    p = await ctx.newPage(); const logs = []; p.on('console', m => logs.push(m.text()));
    await p.goto(url);
    await p.waitForFunction(() => S.formulas.some(f => f.name === 'Server v1'));
    let st = await p.evaluate(() => ({ answered: __calls.filter(c => c.done).map(c => c.fn), ready: drive.ready, gate: document.getElementById('psGate').classList.contains('on'), notice: (brd.lists.notice || { items: [] }).items.length, bar: document.querySelector('#driveBar')?.textContent || '' }));
    assert.deepStrictEqual(st.answered, [], 'nothing from the server yet');
    assert.strictEqual(st.ready, false); assert.strictEqual(st.gate, false); assert.strictEqual(st.notice, 1, 'board list from the cache');
    assert.match(st.bar, /Syncing/);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('#main *')].some(e => e.children.length === 0 && /Server v1/.test(e.textContent || e.value || '')) || document.body.innerHTML.includes('Server v1')), 'shown on screen');
    // Save is blocked until the version is confirmed
    await p.evaluate(() => driveSave(true)); assert.ok(!(await p.evaluate(() => __calls.some(c => c.fn === 'psSave'))));
    await p.evaluate(() => __resolve('psOpen'));
    await p.waitForFunction(() => drive.ready);
    assert.match(await p.textContent('#driveBar'), /Up to date/);
    assert.ok(logs.some(l => /first data on screen: \d+ ms \(from this browser\)/.test(l)), logs.join('\n'));
    assert.ok(logs.some(l => /sync done: \d+ ms \(unchanged\)/.test(l)), logs.join('\n'));
    await p.close();

    // 3. the server has a newer version and there are no edits here: it is swapped in quietly
    p = await ctx.newPage(); await p.goto(url + '?y'); await setSrv(p, { file: 'Server v2', token: 'T2', hold: ['psOpen'] }); await p.close();
    p = await ctx.newPage(); await p.goto(url);
    await p.waitForFunction(() => S.formulas.some(f => f.name === 'Server v1') && !drive.ready);
    await p.evaluate(() => __resolve('psOpen'));
    await p.waitForFunction(() => drive.ready && S.formulas.some(f => f.name === 'Server v2'));
    assert.strictEqual(await p.$('#syncBar'), null); assert.strictEqual(await p.$('#modal.on'), null);
    await until(p, async () => (await pcache.get('mc:1001.1001')).file.token === 'T2');
    await p.close();

    // 4. newer version on the server while there are unsaved edits here: nothing is overwritten, Reload is offered
    p = await ctx.newPage(); await p.goto(url + '?z'); await setSrv(p, { file: 'Server v3', token: 'T3', hold: ['psOpen'] }); await p.close();
    p = await ctx.newPage(); await p.goto(url);
    await p.waitForFunction(() => S.formulas.some(f => f.name === 'Server v2') && !drive.ready);
    await p.evaluate(() => { S.formulas[0].name = 'Mine'; commit(); flushSave(); });
    await p.evaluate(() => __resolve('psOpen'));
    await p.waitForSelector('#syncBar');
    assert.deepStrictEqual(await names(p), ['Mine']);
    await p.waitForTimeout(4500);   // auto-save would have run by now
    assert.ok(!(await p.evaluate(() => __calls.some(c => c.fn === 'psSave'))), 'the newer server data is not overwritten');
    await p.click('#syncReload');
    await p.waitForFunction(() => S.formulas.some(f => f.name === 'Server v3') && !drive.dirty && !drive.conflict);

    // 5. sign out clears the cache; another member never sees the first member's data
    await p.click('#psOutBtn'); await p.waitForSelector('#psNo');
    assert.deepStrictEqual(await p.evaluate(() => pcache.keys()), []);
    await p.evaluate(t => pcache.put('mc:1001.1001', { no: '1001', user: '1001', file: { id: 'file1', token: 'T3' }, text: t }), await p.evaluate(() => __text('Secret of 1001')));
    await setSrv(p, { file: 'Data of 1002', token: 'Q1', hold: ['psOpen'] });
    await p.fill('#psNo', '1002'); await p.fill('#psPw', 'secret123'); await p.click('#psGo');
    await p.waitForFunction(() => psSess.no === '1002');
    await p.waitForTimeout(300);
    assert.ok(!(await names(p)).includes('Secret of 1001'));
    assert.ok(!(await p.evaluate(() => pcache.keys())).includes('mc:1001.1001'), 'the other member\'s record is removed');
    await p.evaluate(() => __resolve('psOpen'));
    await p.waitForFunction(() => drive.ready && S.formulas.some(f => f.name === 'Data of 1002'));
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); srv.close(); }
});

test('local-first start-up: an ended session clears the cache and shows the sign-in', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const srv = await serve(), url = 'http://localhost:' + srv.address().port + '/index.html';
  const browser = await pw.chromium.launch();
  try {
    const ctx = await browser.newContext({ serviceWorkers: 'block' }); await ctx.addInitScript(stub);
    let p = await ctx.newPage(); await p.goto(url); await setSrv(p, { file: 'Server v1', token: 'T1' });
    await p.waitForSelector('#psNo'); await p.fill('#psNo', '1001'); await p.fill('#psPw', 'secret123'); await p.click('#psGo');
    await until(p, async () => drive.ready && !!((await pcache.get('mc:1001.1001')) || {}).text);
    await setSrv(p, { file: 'Server v1', token: 'T1', hold: ['psOpen'] }); await p.close();
    p = await ctx.newPage(); await p.goto(url);
    await p.waitForFunction(() => S.formulas.some(f => f.name === 'Server v1') && !drive.ready);
    await p.evaluate(() => { const x = __pend.psOpen; delete __pend.psOpen; });   // the server answers "session has ended"
    await p.evaluate(() => psSessionEnded('Your session has ended. Please sign in again.'));
    await p.waitForSelector('#psNo');
    assert.ok(!(await names(p)).includes('Server v1'), 'the cached data is taken off the screen');
    await until(p, async () => (await pcache.keys()).length === 0);
  } finally { await browser.close(); srv.close(); }
});
