/*
 * UI test for formula review on the Free board (V4.10): import a formula (no prices sent), private posts,
 * the popup with line comments, a reviewer's suggested revision, and the author's "Apply to my formula".
 * Run: node --test tests/board.test.js   (skipped if playwright is missing)
 * The Apps Script bridge (google.script.run) is stubbed, so no server is needed.
 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }

const PRICE_KEY = /price|cost|amt|supplier|sale|^kg$|raw|margin/i;

test('Free board: import formula, popup line comment, suggest and apply a revision as a new version', { skip: !pw && 'playwright not found', timeout: 90000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.addInitScript(() => {
      const calls = window.__calls = [];
      window.__post = null;   // what psBoardGet answers
      const run = () => {
        let ok = () => {}, bad = () => {}, px = null;
        const api = { withSuccessHandler(f) { ok = f; return px; }, withFailureHandler(f) { bad = f; return px; } };
        return px = new Proxy(api, { get(t, fn) {
          if (fn in t) return t[fn];
          return (...a) => { calls.push({ fn, args: JSON.parse(JSON.stringify(a.slice(1))) }); setTimeout(() => {
            const P = window.__post;
            if (fn === 'psBoardList') ok({ items: [], canPost: true, admin: false });
            else if (fn === 'psBoardSave') ok({ id: 'p1' });
            else if (fn === 'psBoardGet') ok(P);
            else if (fn === 'psCommentAdd') { P.comments.push({ id: 'c' + P.comments.length, text: a[1].text, target: a[1].target || '', authorNo: '1002', author: 'Blue Feeds', created: Date.now(), canDelete: true }); ok(P); }
            else if (fn === 'psRevisionAdd') { P.revisions.push({ id: 'r9', authorNo: '1002', author: 'Blue Feeds', created: Date.now(), note: a[1].note, items: a[1].items }); ok(P); }
            else bad(new Error('not stubbed: ' + String(fn)));
          }, 10); };
        } });
      };
      window.google = { script: { get run() { return run(); } } };
    });
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof brdSnap === 'function');
    // a member with one formula: Maize (balancer) + Soya + DCP, prices set, standard attached
    const fid = await page.evaluate(() => {
      psSess.token = 't'; psSess.no = '1001'; psSess.role = 'member'; psSess.user = '1001'; psSess.name = 'Green Farm';
      const g = id => S.ingredients.find(x => x.id === id);
      g('f7').price = 31.25; g('f8').price = 62.5;
      const std = S.standards[0];
      const f = { id: 'Ftest1', name: 'Broiler starter', stage: 'Starter', type: 'Crumble', date: '2026-12-18', customer: 'Secret Customer', status: 'active', standard: std ? std.id : '',
        batchKg: 1000, balancer: 'f7', items: [{ ing: 'f7', kg: '' }, { ing: 'f8', kg: 350 }, { ing: 'f9', kg: 50 }],
        cost: { wastagePct: 1, packing: 4321.5, mfg: 3, transport: 0, loading: 0, commissionPct: 0, marketing: 0 }, salePrice: 55.55, bagKg: 50 };
      S.formulas.unshift(f); S.archive = []; commit(false);
      document.getElementById('psGate').classList.remove('on'); document.documentElement.classList.remove('nosess');   // signed in
      ui.view = 'free'; render(); return f.id;
    });

    // 1. new post with an imported formula, private
    await page.click('#main [data-act="brdNew"]');
    await page.fill('#brdTitle', 'Please review my starter');
    await page.fill('#brdText', 'Is the soya too high?');
    await page.click('[data-act="brdFxImport"]');
    await page.click(`[data-act="brdFxPick"][data-id="${fid}"]`);
    assert.match(await page.textContent('.brdfxbox'), /Broiler starter.*3 ingredients/);
    await page.check('input[name="brdVis"][value="private"]');
    await page.click('[data-act="brdSave"]');
    await page.waitForFunction(() => __calls.some(c => c.fn === 'psBoardSave'));
    const save = await page.evaluate(() => __calls.find(c => c.fn === 'psBoardSave').args[0]);
    assert.strictEqual(save.visibility, 'private');
    const keys = []; (function walk(o) { if (o && typeof o === 'object') for (const k in o) { keys.push(k); walk(o[k]); } })(save.formula);
    assert.deepStrictEqual(keys.filter(k => PRICE_KEY.test(k)), [], 'no price or cost field sent');
    const txt = JSON.stringify(save.formula);
    ['31.25', '62.5', '4321', '55.55', 'Secret Customer'].forEach(v => assert.ok(!txt.includes(v), v + ' not sent'));
    assert.deepStrictEqual(save.formula.items.map(x => [x.key, x.pct]), [['f7', 60], ['f8', 35], ['f9', 5]]);
    assert.ok(save.formula.nutrients.length > 0 && 'min' in save.formula.nutrients[0]);
    assert.strictEqual(save.formula.sourceId, fid);

    // 2. a reviewer (not the author) opens the popup, comments on a row and suggests a revision
    await page.evaluate(snap => { window.__post = { id: 'p1', board: 'free', title: 'Please review my starter', text: 'Is the soya too high?', authorNo: '1001', author: 'Green Farm',
      created: Date.now(), updated: Date.now(), pinned: false, private: true, mine: false, canEdit: false, canPin: false, admin: false, comments: [], revisions: [],
      formula: Object.assign({ kind: 'formula', takenAt: Date.now(), basis: 'total' }, snap) }; brd.post = null; ui.brdPost = { kind: 'free', id: 'p1' }; render(); }, save.formula);
    await page.waitForSelector('.brdfx');
    assert.match(await page.textContent('.brdpost'), /Private/);
    await page.click('.brdfx');
    await page.waitForSelector('#modalBox .fxp');
    assert.strictEqual(await page.locator('#modalBox .fxp tbody tr').count(), 3 + save.formula.nutrients.length);
    const shot = n => process.env.SHOT && page.screenshot({ path: path.join(process.env.SHOT, n + '.png') });
    // V4.10.2: compact popup, as wide as its tables, side by side; stacked below 760 px
    const geo = () => page.evaluate(() => { const b = document.getElementById('modalBox').getBoundingClientRect(), t = [...document.querySelectorAll('#modalBox .fxg .fxt')].map(x => x.getBoundingClientRect());
      return { w: b.width, gap: t[1].left - t[0].right, side: Math.abs(t[0].top - t[1].top) < 2, stacked: t[1].top >= t[0].bottom - 1 }; });
    let g = await geo();
    assert.ok(g.w <= 960 && g.w < 1366 * 0.8, 'popup sized to its content: ' + g.w);
    assert.ok(g.side && Math.abs(g.gap - 24) < 2, 'side by side, 24 px apart: ' + JSON.stringify(g));
    await shot('popup-1366');
    await page.setViewportSize({ width: 700, height: 800 }); g = await geo();
    assert.ok(g.stacked, 'stacked on narrow screens'); await shot('popup-700');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.click('#modalBox [data-act="brdFxTgt"][data-t="ing:f8"]');
    await page.fill('#brdFxCmt', 'Soya can go down 2%');
    await page.click('[data-act="brdFxCmt"]');
    await page.waitForFunction(() => document.querySelector('#modalBox [data-t="ing:f8"] b')?.textContent === '1');
    assert.deepStrictEqual((await page.evaluate(() => __calls.find(c => c.fn === 'psCommentAdd').args[0])), { postId: 'p1', text: 'Soya can go down 2%', target: 'ing:f8' });
    assert.match(await page.textContent('.brdcm'), /on Soya Meal/, 'line comment listed under the post');
    const li = await page.textContent('#modalBox .fxcl li');
    assert.match(li, /Blue Feeds.*on Soya Meal.*Soya can go down 2%/s, 'popup lists every comment: who, where, what');

    await page.click('[data-act="brdFxSugOn"]'); await shot('popup');
    await page.fill('[data-fxk="f8"]', '33');
    await page.click('[data-act="brdFxSugSave"]');
    assert.match(await page.textContent('#brdFxErr'), /add up to 98/);
    await page.fill('[data-fxk="f7"]', '62');
    await page.fill('#brdFxNote', 'Less soya');
    await page.click('[data-act="brdFxSugSave"]');
    await page.waitForFunction(() => __post.revisions.length === 1 && !document.querySelector('#modal.on'));
    const rev = await page.evaluate(() => __calls.find(c => c.fn === 'psRevisionAdd').args[0]);
    assert.deepStrictEqual(rev, { postId: 'p1', items: [{ key: 'f7', pct: 62 }, { key: 'f8', pct: 33 }], note: 'Less soya' });
    assert.strictEqual(await page.locator('[data-act="brdFxApply"]').count(), 0, 'only the author can apply');

    // 3. the author sees the differences and applies them: saved as a new version, the old one kept
    await page.evaluate(() => { const P = window.__post; P.mine = true; P.revisions = [{ id: 'r9', authorNo: '1002', author: 'Blue Feeds', created: Date.now(), note: 'Less soya',
      items: [{ key: 'f7', name: 'Maize', pct: 62 }, { key: 'f8', name: 'Soya Meal', pct: 33 }, { key: 'f9', name: 'broken rice', pct: 5 }] }]; brd.post = null; render(); });
    await page.waitForSelector('[data-act="brdFxApply"]'); await page.evaluate(() => { main.scrollTop = 1e4; }); await shot('post');
    const diff = await page.locator('.brdrev tbody tr').allTextContents();
    assert.strictEqual(diff.length, 2, 'only changed rows shown');
    assert.match(diff.join('|'), /Maize.*60.*62.*\+2/); assert.match(diff.join('|'), /Soya Meal.*35.*33.*-2/);
    await page.click('[data-act="brdFxApply"]');
    assert.match(await page.textContent('#modalBox'), /new version/);
    await page.click('#modalBox [data-act="mOk"]');
    const after = await page.evaluate(id => { const f = S.formulas.find(x => x.id === id), r = calcFeed(f);
      return { arch: S.archive.filter(a => a.fid === id).map(a => [a.version, a.note]), kg: f.items.map(i => [i.ing, i.kg]), pct: Object.fromEntries(Object.entries(r.q).map(([k, v]) => [k, Math.round(v / r.total * 1e4) / 100])), ver: fVer(f), n: S.formulas.filter(x => x.id === id).length,
        v1: S.archive.find(a => a.fid === id && a.version === 1).snap.items.map(i => [i.ing, i.kg]) }; }, fid);
    assert.deepStrictEqual(after.arch.map(x => x[0]), [1, 2], 'unsaved formula kept as v1, suggestion saved as v2');
    assert.match(after.arch[0][1], /Before applying/); assert.match(after.arch[1][1], /Suggested revision by Blue Feeds/);
    assert.deepStrictEqual(after.v1, [['f7', ''], ['f8', 350], ['f9', 50]], 'v1 is the formula as it was');
    assert.deepStrictEqual(after.pct, { f7: 62, f8: 33, f9: 5 });
    assert.strictEqual(after.n, 1, 'same formula, not a copy');
    assert.strictEqual(after.ver.saved, true); assert.strictEqual(after.ver.n, 2);

    // applying again when the formula is saved keeps the current version and adds one more
    await page.click('[data-act="brdFxApply"]'); await page.click('#modalBox [data-act="mOk"]');
    assert.deepStrictEqual(await page.evaluate(id => S.archive.filter(a => a.fid === id).map(a => a.version), fid), [1, 2, 3]);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});

test('Lists show 10 rows a page: Free board posts and the Members page', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.addInitScript(() => {
      const items = Array.from({ length: 23 }, (_, i) => ({ id: 'p' + i, title: 'Post ' + (i + 1), preview: '', authorNo: '1001', author: 'A', created: Date.now() - i * 1000, updated: 0, pinned: false, comments: 0 }));
      const run = () => { let ok = () => {}, px = null; const api = { withSuccessHandler(f) { ok = f; return px; }, withFailureHandler() { return px; } };
        return px = new Proxy(api, { get(t, fn) { if (fn in t) return t[fn]; return () => setTimeout(() => ok(fn === 'psBoardList' ? { items, canPost: true } : {}), 5); } }); };
      window.google = { script: { get run() { return run(); } } };
    });
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof pgSlice === 'function');
    await page.evaluate(() => { psSess.token = 't'; psSess.role = 'member'; document.getElementById('psGate').classList.remove('on'); document.documentElement.classList.remove('nosess'); ui.view = 'free'; ui.brdAllN = true; render(); });
    await page.waitForSelector('#main .brdrow');
    const titles = () => page.$$eval('#main .brdrow b', b => b.map(x => x.textContent));
    assert.strictEqual((await titles()).length, 10);
    assert.match(await page.textContent('#main .pgbar'), /1–10 of 23/);
    await page.click('#main .pgbar [aria-label="Next page"]');
    assert.deepStrictEqual((await titles()).slice(0, 1), ['Post 11']);
    await page.click('#main .pgbar [aria-label="Page 3"]');
    assert.deepStrictEqual(await titles(), ['Post 21', 'Post 22', 'Post 23']);

    await page.evaluate(() => { psSess.role = 'admin'; psSess.requests = []; psSess.members = Array.from({ length: 12 }, (_, i) => ({ no: String(1001 + i), name: 'M' + i, active: i !== 0, hasPw: true })); psAdminShow(); });
    assert.strictEqual(await page.locator('#psGate > .gbox > .gtw > table tbody tr').count(), 10);
    // V4.50: the table stays inside the card on a narrow laptop (1280 px at 125 % = 1024 px); rare buttons sit under "More"
    await page.setViewportSize({ width: 1024, height: 700 });
    const fit = await page.evaluate(() => { const b = document.querySelector('#psGate .gbox').getBoundingClientRect(), t = document.querySelector('#psGate .gtw table').getBoundingClientRect(); return t.right <= b.right + 1 && document.documentElement.scrollWidth <= innerWidth; });
    assert.ok(fit, 'members table inside the card at 1024 px');
    await page.click('#psGate tr:has([data-ps="archive"]) .gmore summary');
    assert.match(await page.getAttribute('[data-ps="archive"]', 'class'), /danger/, 'Archive is red');
    await page.click('#psGate .pgbar [aria-label="Page 2"]');
    assert.strictEqual(await page.locator('#psGate > .gbox > .gtw > table tbody tr').count(), 2);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});
