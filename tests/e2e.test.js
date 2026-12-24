// End-to-end QA: the real page in Chromium, wired to the real server code (Code.gs + Board.gs + BdDefaults.gs) in a vm with mocks.
/* V4.29: end-to-end QA of AI Review – the real page in Chromium wired to the real server code (Code.gs, Board.gs, BdDefaults.gs)
   in a vm with mocks for Sheets, Drive, Mail and Gmail drafts. Member sends a 3-stage Excel (auto-published), applies all;
   sends a paste with an unpriced oil (Needs review + package); a bad and a good "[PS Answer]" draft; declines; consulting;
   an old single-formula answer; the administrator's weekly summary, filters and ids. */
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
let pw = null; try { pw = require('playwright'); } catch (e) {}
const ROOT = path.join(__dirname, '..'), QA = path.join(__dirname, 'fixtures');
const out = []; const ok = (name, cond, info) => { if (process.env.QADBG) console.error((cond ? 'PASS ' : 'FAIL ') + name + ' ' + (cond ? '' : info || '')); out.push([cond ? 'PASS' : 'FAIL', name, cond ? '' : (info || '')]); };
function server() {
  const SRC = ['Code.gs', 'Board.gs', 'BdDefaults.gs'].map(f => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8')).join('\n');
  const mails = [], rows = [], props = {}, files = {};
  const ctx = { console, Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { base64Decode: s => Array.from(Buffer.from(String(s), 'base64')).map(b => (b > 127 ? b - 256 : b)), newBlob: (d, type, name) => ({ type, name, size: d.length, data: d }) },
    MailApp: { sendEmail(m) { mails.push(m); } }, Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }), getScriptTimeZone: () => 'Asia/Dhaka' } };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  ctx.who_ = s => (s && s.token === 'admin' ? { admin: true, no: 'admin', name: 'Administrator' } : { admin: false, no: '1011', name: 'Ahmed Test' });
  ctx.memberByNo_ = () => ({ no: '1011', name: 'Ahmed Test', email: 'ahmed@example.com' });
  ctx.upSheet_ = () => ({ appendRow: r => rows.push(r.slice()), getLastRow: () => rows.length + 1, getLastColumn: () => 26,
    getRange: (row, col, nr, nc) => ({ getValues: () => rows.slice(row - 2, row - 2 + nr).map(r => r.slice(col - 1, col - 1 + nc)), setValues: v => { v[0].forEach((x, i) => { rows[row - 2][col - 1 + i] = x; }); } }) });
  ctx.saveJsonFile_ = (no, name, obj) => { const id = 'f' + Object.keys(files).length; files[id] = { no, name, obj: JSON.parse(JSON.stringify(obj)) }; return id; };
  ctx.readJsonFile_ = id => files[id] ? JSON.parse(JSON.stringify(files[id].obj)) : null;
  ctx.boardFolder_ = () => ({ getFilesByName: () => ({ hasNext: () => false }) });
  return { ctx, mails, rows, files, props };
}
test('E2E: AI Review from upload to answer, member and administrator', { skip: !pw && 'playwright not found', timeout: 120000 }, async () => {
  const { chromium } = pw;
  const S = server(), bdc = {}; vm.createContext(bdc); vm.runInContext(fs.readFileSync(path.join(ROOT, 'server/BdDefaults.gs'), 'utf8') + '\nthis.__bd=BD_DEFAULTS;', bdc); const bd = bdc.__bd;
  const b = await chromium.launch(), errs = [];
  const page = await b.newPage({ viewport: { width: 1366, height: 768 } }); page.on('pageerror', e => errs.push(String(e)));
  await page.exposeFunction('__srv', (fn, args) => { try { if (typeof S.ctx[fn] !== 'function') return { ok: null }; return { ok: JSON.parse(JSON.stringify(S.ctx[fn](...args) ?? null)) }; } catch (e) { return { err: e.message }; } });
  await page.addInitScript(() => { const run = () => { let okf = () => {}, bad = () => {}, px = null; const api = { withSuccessHandler(f) { okf = f; return px; }, withFailureHandler(f) { bad = f; return px; } };
      return px = new Proxy(api, { get(t, fn) { if (fn in t) return t[fn]; return (...a) => { window.__srv(fn, JSON.parse(JSON.stringify(a))).then(r => r.err ? bad(new Error(r.err)) : okf(r.ok)); }; } }); };
    window.google = { script: { get run() { return run(); } } }; });
  await page.goto('file://' + ROOT + '/index.html'); await page.waitForFunction(() => typeof viewUpload === 'function');
  const login = role => page.evaluate(([role, bd]) => { psSess.token = role === 'admin' ? 'admin' : 's'; psSess.no = role === 'admin' ? 'admin' : '1011'; psSess.role = role; psSess.name = 'QA';
    document.getElementById('psGate').classList.remove('on'); document.documentElement.classList.remove('nosess');
    if (!S.standards.some(x => /^BD std/.test(x.name))) S.standards.push(...bd.standards);
    for (const id in bd.prices) { const g = S.ingredients.find(x => x.id === id); if (g) g.price = bd.prices[id].price; }
    if (!S.ingredients.some(g => g.id === 'qOIL')) S.ingredients.push({ id: 'qOIL', name: 'Soya Oil', cat: 'Oils & fats', price: 0, nut: { ME: 8800, EE: 99 } }, { id: 'qPMX', name: 'Vitamin Mineral Premix', cat: 'Additives', price: 0, nut: {} });
    S.settings.cur.display = 'BDT'; upL.list = null; upL.det = {}; ui.view = 'upload'; render(); }, [role, { standards: bd.standards, prices: bd.prices }]);
  await login('member');

  // 1. layout
  for (const [w, h] of [[1366, 768], [1440, 900]]) { await page.setViewportSize({ width: w, height: h }); await page.evaluate(() => { ui.up = { level: 'L1', file: null, matrix: null, slot: 'file', text: '', note: '', animal: '', stage: '', target: '', busy: false, err: '' }; render(); });
    const r = await page.evaluate(() => [document.querySelector('.upfoot').getBoundingClientRect().bottom, document.scrollingElement.scrollHeight, innerHeight]);
    ok(`Form fits on one screen ${w}×${h}`, r[0] <= h - 20 && r[1] <= r[2], JSON.stringify(r)); }
  await page.setViewportSize({ width: 390, height: 844 });
  ok('Phone: one column, no sideways scroll', await page.evaluate(() => document.querySelector('.upsec3').getBoundingClientRect().top > document.querySelector('.upsec2').getBoundingClientRect().bottom - 2 && document.scrollingElement.scrollWidth <= innerWidth + 1));
  await page.setViewportSize({ width: 1366, height: 768 });

  // 2. 3-stage Excel with a No. column → auto-published
  await page.evaluate(() => { ui.up = { level: '', file: null, matrix: null, slot: 'file', text: '', note: '', animal: '', stage: '', target: '', busy: false, err: '' }; render(); });
  await page.click('[data-act="upLevel"][data-lv="L1"]');
  await page.selectOption('#up_animal', { label: 'Broiler' }).catch(() => page.evaluate(() => { ui.up.animal = 'Broiler'; }));
  await page.setInputFiles('#upFile', QA + '/ahmed_3stage.xlsx'); await page.waitForSelector('.upchip');
  await page.click('[data-act="upSend"]'); await page.waitForSelector('.updone', { timeout: 20000 });
  const done = await page.textContent('.updone');
  ok('Excel 3-stage: published at once', /answer is ready in My requests/.test(done), done.slice(0, 160));
  ok('No upload id on the thank-you box', !/\bU[A-Z0-9]{8,}\b/.test(done));
  const row1 = S.rows[S.rows.length - 1];
  ok('Sheet: Answered, 3 of 3, Handled by Auto', row1[9] === 'Answered' && row1[18] === 3 && row1[20] === 3 && row1[23] === 'Auto', JSON.stringify([row1[9], row1[18], row1[20], row1[21], row1[23]]));
  ok('Mail: Auto: Published + Handled by: Auto', /Auto: Published$/.test(S.mails.at(-1).subject) && /Handled by: Auto/.test(S.mails.at(-1).body));
  const res1 = S.files[row1[12]].obj.results;
  ok('3 results labelled Starter/Grower/Finisher', JSON.stringify(res1.map(r => r.label)) === '["Starter","Grower","Finisher"]', JSON.stringify(res1.map(r => r.label)));
  ok('Each result 100% and within its standard', res1.every(r => Math.abs(r.formula.items.reduce((t, i) => t + i.pct, 0) - 100) < 0.05 && r.formula.nutrients.every(n => (n.min == null || n.v >= n.min * 0.998) && (n.max == null || n.v <= n.max * 1.002))));
  const sm = await page.evaluate(() => { const g = upMatchIng('Sodium bicarbonate'); return g && [g.name, valOf(g, null).price]; });
  ok('Soda matched to a priced item (the optimizer may then drop it)', sm && sm[1] > 0, JSON.stringify(sm));
  ok('No price stored in results', !/"price"/.test(JSON.stringify(res1)));

  // 3. My requests board, badge, answer window, Apply all
  await page.click('[data-view="myreq"]'); await page.waitForSelector('.upboard tr.uprow');
  ok('Board shows the new answer (dot + badge)', await page.evaluate(() => !!document.querySelector('.upboard tr.new') && !!document.querySelector('#nav .cnt')));
  ok('No upload id in the board', !/\bU[A-Z0-9]{8,}\b/.test(await page.textContent('.upboard')));
  await page.click('.upboard tr.uprow'); await page.waitForSelector('#modalBox.upam .upsum');
  const mtxt = await page.textContent('#modalBox');
  ok('Answer window: 3 tabs + bullets + Apply all', (await page.$$('#modalBox .uptabs [data-act="upTab"]')).length === 3 && !!(await page.$('#modalBox [data-act="upApplyAll"]')) && /Cost/.test(mtxt), (await page.$$('#modalBox .uptabs button')).length + ' ' + mtxt.slice(0, 400));
  ok('No upload id in the answer window', !/\bU[A-Z0-9]{8,}\b/.test(mtxt));
  // V4.41: the answer card compares what was sent with the proposal; its buttons stay on one line
  const ch = await page.textContent('#modalBox .upfxt thead'), cdiff = await page.$$('#modalBox .upfxt .updiff');
  ok('Answer card: Uploaded | Proposed | Diff, Uploaded shaded', /Ingredient\s*Uploaded\s*Proposed\s*Diff/.test(ch) && cdiff.length > 2 && (await page.$$('#modalBox .upfxt td.upu')).length > 5, ch);
  const hb = await page.$$eval('#modalBox .upresh .btn', b => b.map(x => Math.round(x.getBoundingClientRect().top)));
  ok('Answer card: Apply, Decline and Try in formula on one line', hb.length === 3 && new Set(hb).size === 1, JSON.stringify(hb));
  const lysRule = await page.evaluate(() => { const g = S.ingredients.find(x => /lysine/i.test(x.name)); return [upIsFixed(g), upHalfMin(g)]; });
  ok('Same rule as the automatic review: L-lysine may go down to half, not fixed', lysRule[0] === false && lysRule[1] === true, JSON.stringify(lysRule));
  const na = await page.evaluate(() => { const r = { formula: { items: [{ key: 'x', name: 'Maize', pct: 60 }] } }; const d = document.createElement('div'); d.innerHTML = upCmpTable(r, false); return [d.querySelector('.upna') && d.querySelector('.upna').textContent, d.querySelector('thead').textContent, d.querySelector('td.upu').textContent]; });
  ok('Uploaded not available: banner on top, column kept with N/A', /not available for this older answer/.test(na[0]) && /Uploaded \(N\/A\)/.test(na[1]) && na[2] === 'N/A', JSON.stringify(na));
  // V4.34: Try in formula – Sent / Answer / Trial side by side; dropping the premix shows at once; closing saves nothing
  const nfT = await page.evaluate(() => S.formulas.length);
  await page.click('#modalBox [data-act="upTry"]'); await page.waitForSelector('#modalBox .uptryt');
  const tt = await page.textContent('#modalBox');
  ok('Try in formula: Uploaded, Proposed, Diff and Trial columns, standard and cost', /Uploaded/.test(tt) && /Proposed/.test(tt) && /Diff/.test(tt) && !!(await page.$('#modalBox .updiff')) && /Trial %/.test(tt) && /BD std/.test(tt) && /\/kg/.test(tt), tt.slice(0, 300));
  ok('Try in formula: the answer as it is checks OK', !!(await page.$('#upTryOut .upwhy.ok')), await page.textContent('#upTryOut'));
  const k = await page.evaluate(() => ui.upTry.rows.findIndex(w => /^salt/i.test(w.name)));
  await page.fill(`.uptryi[data-k="${k}"]`, '0');
  const c1 = await page.evaluate(() => [upTryCalc(ui.upTry).cost, document.querySelector('#upTryOut .uptryk').textContent, document.querySelector('#upTryOut .uptryn').textContent]);
  await page.fill(`.uptryi[data-k="0"]`, String(await page.evaluate(() => ui.upTry.rows[0].t + 5)));
  const c2 = await page.evaluate(() => [upTryCalc(ui.upTry).cost, document.querySelector('#upTryOut .uptryk').textContent, document.querySelector('#upTryOut .uptryn').textContent]);
  ok('Try in formula: cost and nutrients follow every change (no cached result)', c1[0] !== c2[0] && c1[1] !== c2[1] && c1[2] !== c2[2], JSON.stringify([c1[0], c2[0]]));
  await page.click('#modalBox [data-act="upTryOpt"]'); await page.waitForTimeout(300);
  const t3 = await page.textContent('#upTryOut');
  const dp = await page.evaluate(() => [DEC('pct'), [...document.querySelectorAll('.uptryi')].map(i => i.value)]);
  ok('Try in formula: amounts shown with 2 decimals (or more if set in Settings)', dp[1].every(v => { const n = +v, d = (v.split('.')[1] || '').length; return d === Math.max(dp[0], 2); }), JSON.stringify(dp));
  ok('Try in formula: shown amounts add up to exactly 100', Math.abs(dp[1].reduce((t, v) => t + +v, 0) - 100) < 1e-6, String(dp[1].reduce((t, v) => t + +v, 0)));
  ok('Try in formula: Find lowest cost gives 100% within the standard', /OK:/.test(t3) && /Total 100\.00%/.test(t3), t3.slice(0, 300));
  await page.click('#modalBox [data-act="upTryRes"]'); await page.fill(`.uptryi[data-k="${k}"]`, '0');
  const t2 = await page.textContent('#upTryOut');
  const nh = await page.textContent('#upTryOut .uptryn thead'), cr = await page.textContent('#upTryOut .upcost');
  const nr = await page.$$eval('#upTryOut .uptryn tbody tr:nth-child(2) td.num', t => t.slice(0, 3).map(x => x.textContent.trim()));
  ok('Nutrient panel: values in all three columns', nr.every(v => /\d/.test(v)), JSON.stringify(nr));
  ok('Nutrient panel: Uploaded, Proposed and Trial side by side, with cost/kg for each', /Uploaded.*Proposed.*Trial.*Min.*Max/.test(nh) && (await page.$$eval('#upTryOut .upcost td.num', t => t.filter(x => /\d/.test(x.textContent)).length)) === 3, nh + ' | ' + cr);
  if (process.env.QASHOT) await page.screenshot({ path: process.env.QASHOT });
  ok('Try in formula: salt at 0 → left out, not 100%', /Left out \(in the formula sent\):.*Salt/i.test(t2) && /Adds up to/.test(t2), t2.slice(0, 300));
  ok('Uploaded column shaded in both tables', (await page.$$('#modalBox .uptryt th.upu, #modalBox .uptryn th.upu')).length === 2 && (await page.$$('#modalBox .uptryt td.upu')).length > 5);
  ok('Try in formula: Uploaded values are display only', !(await page.$('#modalBox [data-act="upTrySent"]')) && !(await page.$('#modalBox .uptryt tbody .linkb:not([data-act^="upRef"])')));
  // V4.40: an ingredient missing from the RM Matrix gets default values (company lab average here; no Feedtables file in this test)
  await page.click('#modalBox [data-act="upTryBack"]'); await page.waitForSelector('#modalBox .uptabs');
  vm.runInContext(`var PS_LAB_AVG = [{ name: '42_ SALT', CP: 0, EE: 0, Ca: 0, P: 0 }];`, S.ctx);
  const keepSalt = await page.evaluate(() => { const g = S.ingredients.find(x => /^salt$/i.test(x.name)); S.ingredients = S.ingredients.filter(x => x !== g); return JSON.stringify(g); });
  await page.click('#modalBox [data-act="upTry"]'); await page.waitForSelector('#modalBox .upref', { timeout: 8000 }).catch(() => {});
  const rt = await page.textContent('#modalBox .uptryt'), tip = await page.getAttribute('#modalBox .upref', 'title').catch(() => '');
  ok('Missing ingredient: default values with an info icon, a price box and "Add to my matrix"', /Salt ⓘ default/.test(rt) && /Add to my matrix/.test(rt) && !!(await page.$('#modalBox .uprefp')) && /Not in your RM Matrix\. Internal data – recommended default values applied \(±5%\)\. No default for: AvP, Na/.test(tip) && !/lab|Feedtables/i.test(tip), rt.slice(0, 300) + ' | ' + tip);
  ok('Missing ingredient (member): no table named, incomplete defaults flagged',  !/Feedtables/.test(await page.textContent('#modalBox')) && /Default values incomplete, check before use: Salt \(AvP, Na\)/.test(await page.textContent('#upTryOut')));
  const sk = await page.evaluate(() => ui.upTry.rows.findIndex(w => w.ref));
  await page.fill('#modalBox .uprefp', '30'); await page.dispatchEvent('#modalBox .uprefp', 'change');
  await page.click(`#modalBox [data-act="upRefAdd"][data-k="${sk}"]`);
  await page.click(`#modalBox [data-act="upRefOk"][data-k="${sk}"]`);
  const added = await page.evaluate(() => { const g = S.ingredients.find(x => /^salt$/i.test(x.name)); return g && { price: g.price, src: g.refSrc, ca: g.nut.Ca }; });
  ok('Add to my matrix: saved after confirming, with the price entered and the source', added && added.price === 30 && /Internal data/.test(added.src) && added.ca === 0 && !(await page.$('#modalBox .upref')), JSON.stringify(added));
  await page.evaluate(k => { S.ingredients = S.ingredients.filter(x => !/^salt$/i.test(x.name)).concat([JSON.parse(k)]); }, keepSalt);
  vm.runInContext(`PS_LAB_AVG = [];`, S.ctx);
  await page.click('#modalBox [data-act="upTryBack"]'); await page.waitForSelector('#modalBox .uptabs');
  ok('Try in formula: closing saves nothing, back to the answer', await page.evaluate(n => S.formulas.length === n, nfT));
  const nf0 = await page.evaluate(() => S.formulas.length);
  await page.click('#modalBox [data-act="upApplyAll"]'); await page.click('#modal [data-act="mOk"]');
  await page.waitForFunction(n => S.formulas.length === n + 3, nf0, { timeout: 10000 }).catch(() => {});
  const names = await page.evaluate(() => S.formulas.slice(0, 3).map(f => f.name));
  ok('Apply all adds 3 formulas named "<Stage> – Auto Formula (date)"', names.length === 3 && names.every(n => /^(Starter|Grower|Finisher) – Auto Formula \(\d{1,2} \w{3} \d{4}\)$/.test(n)), JSON.stringify(names));
  ok('Sheet: decisions Applied', /^Applied/.test(String(row1[13])), String(row1[13]));
  await page.click('#modalBox [data-act="closeModal"]').catch(() => {});

  // 4. Paste with an unpriced oil and a premix → Needs review with a package
  await page.evaluate(() => { ui.view = 'upload'; ui.up = { level: '', file: null, matrix: null, slot: 'file', text: '', note: '', animal: '', stage: '', target: '', busy: false, err: '' }; render(); });
  await page.click('[data-act="upLevel"][data-lv="L1"]'); await page.evaluate(() => { ui.up.animal = 'Broiler'; });
  const paste = (oil) => ['No.\tIngredient\tGrower', ...[['Corn', 55], ['Soya', 28], ['Full fat soya', 8], [oil, 4], ['DDGS', 1.4], ['DCP', 1.5], ['Limestone', 1], ['Salt', 0.3], ['Sodium Bicarbonate', 0.1], ['Vitamin & Minerals Premix', 0.25], ['DL-Methionine', 0.25], ['Lysine', 0.2]].map((r, i) => [i + 1, ...r].join('\t'))].join('\n');
  await page.fill('#upText', paste('Soya oil')); await page.click('[data-act="upSend"]'); await page.waitForSelector('.updone', { timeout: 20000 });
  ok('Unpriced oil → "within 24 hours"', /within 24 hours/.test(await page.textContent('.updone')));
  const row2 = S.rows[S.rows.length - 1], id2 = row2[1];
  ok('Sheet: Needs review with the reason naming Soya Oil', row2[9] === 'Needs review' && /no price in your RM Matrix: Soya Oil/.test(row2[21]), row2[21]);
  ok('Mail: package attached + draft instructions', S.mails.at(-1).attachments.some(a => a.name === 'ps-review-' + id2 + '.json') && /\[PS Answer\] /.test(S.mails.at(-1).body) && /Auto: Needs review – Missing price$/.test(S.mails.at(-1).subject) && /WHY: Missing price \(Soya Oil\)/.test(S.mails.at(-1).body), S.mails.at(-1).subject);
  const pkg = S.files[row2[22]] && S.files[row2[22]].obj;
  ok('Package: 1 formula, standard, premix fixed, oil unpriced', pkg && pkg.formulas.length === 1 && pkg.formulas[0].standard && pkg.ingredients.find(g => g.id === 'qPMX').fixed && pkg.ingredients.find(g => g.id === 'qOIL').price === 0);
  await page.evaluate(() => { upL.list = null; ui.view = 'myreq'; render(); }); await page.waitForSelector('.upboard tr.uprow');
  ok('Member sees "In review", no answer', /In review/.test(await page.textContent('.upboard')));
  ok('Member board shows the short reason', /Some ingredients have no price/.test(await page.textContent('.upboard .upwhyl')));
  await page.evaluate(() => [...document.querySelectorAll('.upboard tr.uprow')].find(t => /In review/.test(t.textContent)).click()); await page.waitForSelector('#modalBox .upwhy', { timeout: 8000 });
  const why = await page.textContent('#modalBox .upwhy'); await page.click('#modalBox [data-act="closeModal"]');
  ok('Member sees why in a headline (friendly, no technical detail)', /In review:.*Some ingredients have no price in your RM Matrix.*Soya Oil/.test(why) && !/Missing price|standard/.test(why), why);

  // 5. Draft answer: worked out by replacing the unpriced oil with palm oil (same %), checked by psReviewDrafts
  const A = await page.evaluate(t => upAuto({ level: 'L1', animal: 'Broiler', stage: '', text: t }), paste('Palm oil'));
  ok('Re-worked formula passes the browser checks', A.ok, A.reasons.join('; '));
  const drafts = []; const mk = (subject, body) => { const d = { subject, body, deleted: false, getMessage: () => ({ getSubject: () => d.subject, getPlainBody: () => d.body }), deleteDraft() { d.deleted = true; }, update(t, s2, b2) { d.subject = s2; d.body = b2; } }; drafts.push(d); return d; };
  S.ctx.GmailApp = { getDrafts: () => drafts.filter(d => !d.deleted), search() { throw new Error('inbox read'); } };
  const ingsOf = r => r.formula.items.map(i => ({ id: i.key, pct: i.pct }));
  // a wrong one first (premix changed) → rejected, then the right one
  const bad = ingsOf(A.results[0]).map(i => i.id === 'qPMX' ? { ...i, pct: 0.15 } : i); bad[0].pct += 0.1;
  const d1 = mk('[PS Answer] ' + id2, JSON.stringify({ uploadId: id2, results: [{ label: 'Grower', ingredients: bad }] }));
  S.ctx.psReviewDrafts();
  ok('Bad draft rejected with a headline in the subject', / · Ingredient dropped \(premix\/additive\)/.test(d1.subject) && /^WHY: /.test(d1.body), d1.subject);
  ok('Bad draft rejected, renamed, request stays Needs review', !d1.deleted && /^\[PS Answer rejected\]/.test(d1.subject) && /Premix must stay/.test(d1.body) && row2[9] === 'Needs review', d1.body.slice(0, 200));
  const d2 = mk('[PS Answer] ' + id2, 'Answer below\n' + JSON.stringify({ uploadId: id2, results: [{ label: 'Grower', ingredients: ingsOf(A.results[0]) }], answerText: '- Soya oil has no price, so palm oil was used\n- Within BD std' }));
  S.ctx.psReviewDrafts();
  ok('Good draft published and deleted', d2.deleted && row2[9] === 'Answered' && row2[23] === 'Claude draft', JSON.stringify([d2.subject, row2[9], row2[21]]));
  ok('Mail: Handled by: Claude draft', S.mails.some(m => m.subject === '[PS Upload][Answered] ' + id2 + ' · Handled by: Claude draft'));
  const cost = S.files[row2[12]].obj.results[0].summary.cost;
  ok('Cost line: no misleading comparison (Soya Oil unpriced)', /no comparison: no price in the formula sent for Soya Oil/.test(cost), cost);
  await page.evaluate(() => { upL.list = null; upL.det = {}; render(); }); await page.waitForSelector('.upboard tr.new');
  await page.click('.upboard tr.new'); await page.waitForSelector('#modalBox.upam [data-act="upDecline"]');
  await page.click('#modalBox [data-act="upDecline"]'); await page.check('input[name=upDecC][value="Too expensive"]'); await page.fill('#upDecN', 'Palm oil is short here');
  await page.click('#modal [data-act="mOk"]');
  await page.waitForFunction(() => /Declined/.test(document.querySelector('.upboard').textContent), null, { timeout: 8000 }).catch(() => {});
  ok('Decline recorded', row2[13] === 'Declined', String(row2[13]));
  ok('Decline reason saved', /"c":"Too expensive","n":"Palm oil is short here"/.test(String(row2[25])), String(row2[25]));
  await page.evaluate(() => { upL.list = null; upL.det = {}; render(); }); await page.waitForSelector('.upboard tr.uprow');
  await page.evaluate(() => { const r = [...document.querySelectorAll('.upboard tr.uprow')].find(t => /Declined/.test(t.textContent)); r.click(); });
  await page.waitForSelector('#modalBox .upwhy.no', { timeout: 8000 });
  const dh = await page.textContent('#modalBox .upwhy.no').catch(() => 'none');
  ok('Declined headline on the answer card', /Declined: Too expensive – Palm oil is short here/.test(dh), dh);
  await page.click('#modalBox [data-act="closeModal"]');
  await page.click('#modalBox [data-act="closeModal"]').catch(() => {});

  // 6. Technical Consulting → always review; old answer readable
  await page.evaluate(() => { ui.view = 'upload'; ui.up = { level: '', file: null, matrix: null, slot: 'file', text: '', note: '', animal: '', stage: '', target: '', busy: false, err: '' }; render(); });
  await page.click('[data-act="upLevel"][data-lv="L3"]'); await page.fill('#upText', 'Corn 60\nSoya 40'); await page.click('[data-act="upSend"]'); await page.waitForSelector('.updone');
  const row3 = S.rows[S.rows.length - 1];
  ok('Consulting goes to the team (Needs review)', row3[9] === 'Needs review' && /Technical Consulting/.test(row3[21]));
  // V4.34 live bug: with auto-publish switched off the request still gets its review package (mail + Drive)
  S.props.PS_AUTO_PUBLISH = 'off'; S.props.PS_UPLOAD_LIMIT_EXEMPT = '1011';
  await page.evaluate(() => { ui.view = 'upload'; ui.up = { level: '', file: null, matrix: null, slot: 'file', text: '', note: '', animal: '', stage: '', target: '', busy: false, err: '' }; render(); });
  await page.click('[data-act="upLevel"][data-lv="L1"]'); await page.evaluate(() => { ui.up.animal = 'Broiler'; });
  await page.setInputFiles('#upFile', QA + '/ahmed_3stage.xlsx'); await page.waitForSelector('.upchip');
  await page.click('[data-act="upSend"]'); await page.waitForSelector('.updone', { timeout: 20000 });
  const rowK = S.rows[S.rows.length - 1], mk2 = S.mails.at(-1), pk = rowK[22] && S.files[rowK[22]] && S.files[rowK[22]].obj;
  ok('Auto-publish off: Needs review with the package attached and saved', rowK[9] === 'Needs review' && /switched off/.test(rowK[21]) && mk2.attachments.some(a => a.name === 'ps-review-' + rowK[1] + '.json') && pk && pk.formulas.length === 3 && /Auto-publish off/.test(mk2.subject), mk2.subject + ' ' + rowK[22]);
  delete S.props.PS_AUTO_PUBLISH; delete S.props.PS_UPLOAD_LIMIT_EXEMPT;
  const legacyId = S.ctx.saveJsonFile_('1011', 'old', { kind: 'formula', name: 'Br Grower (UMY142IULEO)', stage: 'Grower', items: [{ key: 'f7', name: 'Maize', pct: 60 }, { key: 'f8', name: 'Soya', pct: 40 }], nutrients: [] });
  S.rows.push([new Date(Date.now() - 864e5 * 3), 'UMY142IULEO', "'1011", 'Ahmed', '', 'L1', 'old.xlsx', 10, '', 'Answered', '- Old answer', new Date(Date.now() - 864e5 * 2), legacyId, '', '', '', '', '']);
  await page.evaluate(() => { ui.view = 'myreq'; upL.list = null; upL.det = {}; render(); }); await page.waitForSelector('.upboard tr.uprow');
  const rowsEls = await page.$$('.upboard tr.uprow'); await rowsEls[rowsEls.length - 1].click(); await page.waitForSelector('#modalBox.upam .upres', { timeout: 8000 }).catch(() => {});
  const lt = await page.textContent('#modalBox');
  ok('Old single-formula answer (V4.18) opens', /Br Grower/.test(lt) && !/could not be opened/.test(lt), lt.slice(0, 160));
  ok('…without its upload id', !/UMY142IULEO/.test(lt));
  await page.click('#modalBox [data-act="closeModal"]').catch(() => {});

  // 7. Administrator: weekly summary, filters, ids visible
  await login('admin'); await page.evaluate(() => { ui.view = 'myreq'; render(); }); await page.waitForSelector('.upwk');
  const wk = (await page.textContent('.upwk')).replace(/\s+/g, ' ');
  ok('Admin weekly summary counts', /5 received/.test(wk) && /Auto 1 \(20%\)/.test(wk) && /Admin 1/.test(wk) && /Needs review 2/.test(wk) && /Claude draft 1/.test(wk), wk);
  const chips = await page.$$('.upfil [data-act="upFilt"]'); ok('Admin filter chips present', chips.length >= 4, String(chips.length));
  await page.click('.upfil [data-act="upFilt"][data-v="review"]').catch(() => {});
  await page.click('.upadmin tr.uprow'); await page.waitForSelector('.upidl', { timeout: 8000 }).catch(() => {});
  const lt2 = await page.textContent('.upadmin');
  ok('Admin sees upload ids', /ID U[A-Z0-9]{8,}/.test(lt2), lt2.slice(300, 1200));
  ok('Admin sees the reason headline in the list and the detail', /Consulting – manual/.test(await page.textContent('.upadmin .upwhyl')) && /Needs review:.*Consulting – manual/.test(await page.textContent('.upadmin .upwhy')));
  // V4.39: the team's Try in formula uses the member's own data from the package: an admin master without the soda and with other prices
  const xa = S.rows.find(r => /ahmed_3stage/.test(r[6]) && r[9] === 'Needs review');
  await page.evaluate(() => { ui.upF = { st: 'all', lv: '', sort: 'new' }; ui.upOpen = null; render(); });
  await page.click(`.upadmin tr.uprow[data-id="${xa[1]}"]`);
  const keepIng = await page.evaluate(() => { const k = JSON.stringify(S.ingredients); S.ingredients = S.ingredients.filter(g => g.id !== 'f43').map(g => ({ ...g, price: (+g.price || 0) * 2 })); return k; });
  await page.waitForSelector('.upadmin [data-act="upTry"]', { timeout: 8000 }); await page.click('.upadmin [data-act="upTry"]'); await page.waitForSelector('#modalBox .uptryt', { timeout: 8000 });
  const at = await page.textContent('#modalBox');
  ok("Admin Try: the member's prices and nutrients, soda found and marked fixed", /prices: the member's prices and nutrients/.test(at) && /Sodibicurb \/ Soda fixed/.test(at) && !/not in your list/.test(at), at.slice(0, 400));
  await page.click('#modalBox [data-act="upTryOpt"]'); await page.waitForTimeout(300);
  ok('Admin Try: Find lowest cost totals exactly 100.00%', /Total 100\.00%/.test(await page.textContent('#upTryOut')), await page.textContent('#upTryOut .uptryk'));
  const decs = await page.$$eval('#modalBox .uptryt tbody td.num', t => t.map(x => x.textContent.trim()).filter(v => /^[+−-]?\d/.test(v)));
  ok('AI Review %: always 2 decimals', decs.every(v => /\.\d{2}$/.test(v)), JSON.stringify(decs.slice(0, 12)));
  await page.click('#modalBox [data-act="upTryBack"]');
  await page.evaluate(k => { S.ingredients = JSON.parse(k); }, keepIng);
  const ld = await page.evaluate(() => { const x = upL.list.items.find(y => upNRes(y)); const keep = upL.det[x.id]; upL.det[x.id] = { _loading: 1 }; const h = upAnsHtml(x, false); upL.det[x.id] = keep; return h; });
  ok('While the answer loads: "Loading…", not an error', /Loading the result formulas/.test(ld) && !/could not be opened/.test(ld), ld.slice(0, 200));
  // V4.43 (persona test): empty filter says what is there; main changes with 2 decimals; Try on a tablet without sideways scroll
  await page.evaluate(() => { ui.upF = { st: 'open', lv: 'L3', sort: 'old' }; ui.view = 'myreq'; render(); });
  const emp = await page.textContent('.upadmin');
  ok('Admin: an empty filter offers "Show all"', /No requests here with this filter – \d+ in all\. Show all/.test(emp) || !/No requests here/.test(emp), emp.slice(0, 300));
  ok('Main changes use 2 decimals', S.rows.filter(r => r[12] && S.files[r[12]]).every(r => (S.files[r[12]].obj.results || []).every(x => !x.summary || !x.summary.changes || /^(No change needed|.*\d\.\d{2}%.*)$/.test(x.summary.changes))));
  await page.evaluate(() => { ui.upF = { st: 'all', lv: '', sort: 'new' }; render(); });
  await page.setViewportSize({ width: 820, height: 1180 });
  const xt = S.rows.find(r => r[9] === 'Answered' && r[12]);
  await page.click(`.upadmin tr.uprow[data-id="${xt[1]}"]`).catch(() => {}); await page.waitForSelector('.upadmin [data-act="upTry"]', { timeout: 8000 }).catch(() => {});
  await page.click('.upadmin [data-act="upTry"]').catch(() => {}); await page.waitForSelector('#modalBox .uptryt', { timeout: 8000 }).catch(() => {});
  const sw = await page.evaluate(() => { const m = document.getElementById('modalBox'); return [m.scrollWidth, m.clientWidth]; });
  ok('Tablet 820 px: Try in formula has no sideways scroll', sw[0] <= sw[1] + 2, JSON.stringify(sw));
  await page.evaluate(() => { ui.upTry = null; closeModal(); }); await page.setViewportSize({ width: 1366, height: 768 });
  // V4.44: a title above "No." and a serial with gaps is not a formula; paste preview; admin TEST request; Publish asks first
  const ser = await page.evaluate(() => { const G = [['Broiler formula', '', ''], ['No.', 'Ingredient', 'Starter'], [1, 'Maize', 55], [2, 'Soya Meal', 30], [3, 'Salt', 0.3], [5, 'DCP', 1.5], [6, 'LSP', 1], [7, 'Soya Oil', 3]];
    const G2 = [['', 'Ingredient', 'Grower'], [3, 'Maize', 60], [4, 'Soya Meal', 25], [5, 'DCP', 1.5], [7, 'Salt', 0.3]];
    return [upGridFormulas(G, 'S').map(f => f.label), upGridFormulas(G2, 'S').map(f => f.label)]; });
  ok('Serial column with a title above or gaps is not read as a formula', JSON.stringify(ser) === '[["Starter"],["Grower"]]', JSON.stringify(ser));
  ok('Paste preview names formulas and unknown ingredients', await page.evaluate(() => /Recognised: <b>1<\/b> formula.*not found: Unobtainium/.test(upPreview('Maize 60\nSoya Meal 30\nUnobtainium 10'))));
  const before = S.rows.length;
  const tr = S.ctx.psUploadSend({ token: 'admin' }, { level: 'L1', text: 'Maize 60\nSoya Meal 40', note: '', auto: null });
  const trow = S.rows[S.rows.length - 1];
  ok('Admin can send a TEST request (no limit, marked TEST, not in the 7-day count)', S.rows.length === before + 1 && String(trow[2]).replace(/^'/, '') === 'admin' && /^'?TEST/.test(trow[3]) && /^\[TEST\]/.test(S.mails.at(-1).subject)
    && S.ctx.psUploadList({ token: 'admin' }).items.find(x => x.id === tr.id).test === true, JSON.stringify([trow[2], trow[3]]));
  const rvx = S.rows.find(r => r[9] === 'Needs review' && r[12]);
  if (rvx) { await page.evaluate(() => { ui.upF = { st: 'all', lv: '', sort: 'new' }; ui.view = 'myreq'; upL.list = null; upL.det = {}; render(); });
    await page.waitForSelector(`.upadmin tr.uprow[data-id="${rvx[1]}"]`, { timeout: 8000 }).catch(() => {});
    await page.click(`.upadmin tr.uprow[data-id="${rvx[1]}"]`).catch(() => {}); await page.waitForSelector('.upadmin [data-st="Answered"]', { timeout: 8000 }).catch(() => {});
    await page.click('.upadmin [data-st="Answered"]').catch(() => {});
    const cf = await page.textContent('#modal').catch(() => '');
    ok('Publish asks first', /Publish this answer\?/.test(cf), cf.slice(0, 120));
    await page.click('#modal [data-act="mOk"]').catch(() => {}); await page.waitForTimeout(600);
    ok('After publishing the request stays in view as Answered', rvx[9] === 'Answered' && await page.evaluate(id => ui.upOpen === id && ui.upF.st === 'all', rvx[1]), rvx[9]); }
  ok('No page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  const failed = out.filter(r => r[0] === 'FAIL');
  assert.deepStrictEqual(failed, [], failed.map(r => r.join(' | ')).join('\n'));
  assert.ok(out.length >= 35);
});
