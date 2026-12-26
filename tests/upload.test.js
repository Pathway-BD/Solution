/*
 * Ask Pathway (V4.16): a member picks the kind of feedback, attaches an Excel/text file (max 2 MB) and sends it.
 * UI part (stubbed google.script.run) and server part (server/Board.gs psUploadSend with mocked GAS services).
 * Run: node --test tests/upload.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }

/* ---------- server ---------- */
function server() {
  const SRC = ['Code.gs', 'Board.gs', 'BdDefaults.gs'].map(f => fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8')).join('\n');
  const mails = [], rows = [], props = {};
  const ctx = {
    console, Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { base64Decode: s => Array.from(Buffer.from(String(s), 'base64')).map(b => (b > 127 ? b - 256 : b)),
      newBlob: (d, type, name) => ({ type, name, size: typeof d === 'string' ? d.length : d.length }) },
    MailApp: { sendEmail(m) { mails.push(m); } },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }), getScriptTimeZone: () => 'Asia/Dhaka' },
  };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  ctx.who_ = s => (s === 'admin' ? { admin: true, no: 'admin', name: 'Administrator' } : s === 'other' ? { admin: false, no: '1002', name: 'Blue Feeds' } : { admin: false, no: '1001', name: 'Green Farm' });
  ctx.memberByNo_ = () => ({ no: '1001', name: 'Green Farm', email: 'farm@example.com' });
  ctx.upSheet_ = () => ({ appendRow: r => rows.push(r.slice()), getLastRow: () => rows.length + 1, getLastColumn: () => 26,
    getRange: (row, col, nr, nc) => ({
      getValues: () => rows.slice(row - 2, row - 2 + nr).map(r => r.slice(col - 1, col - 1 + nc)),
      setValues: v => { v[0].forEach((x, i) => { rows[row - 2][col - 1 + i] = x; }); } }) });
  const files = {};
  ctx.saveJsonFile_ = (no, name, obj) => { const id = 'f' + Object.keys(files).length; files[id] = { no, name, obj: JSON.parse(JSON.stringify(obj)) }; return id; };
  ctx.readJsonFile_ = id => files[id] ? files[id].obj : null;
  return { ctx, mails, rows, files, props };
}
const b64 = buf => Buffer.from(buf).toString('base64');
const XLSX = b64(Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(200, 1)]));

test('server: psUploadSend mails the file to the owner and logs it; rules and daily cap', () => {
  const { ctx, mails, rows } = server();
  const r = ctx.psUploadSend('s', { level: 'L2', note: 'Broiler starter', animal: 'Broiler', stage: 'Starter', target: 'FCR', file: { name: 'my formula.xlsx', data: XLSX }, matrix: { name: 'mx.csv', data: b64('CP,ME\n1,2') } });
  assert.strictEqual(mails.length, 1);
  const m = mails[0];
  assert.strictEqual(m.to, 'owner@example.com');
  assert.strictEqual(m.replyTo, 'farm@example.com');
  assert.match(m.body, /Member no\.: 1001/); assert.match(m.body, /Member email: farm@example\.com/);
  assert.strictEqual(m.subject, '[PS Upload][L2] 1001 my formula.xlsx');
  assert.match(m.body, /L2 – Nutrient Check\n/); assert.match(m.body, /Broiler starter/); assert.match(m.body, /my formula\.xlsx \+ matrix: mx\.csv/);
  assert.deepStrictEqual(Array.from(m.attachments, a => a.name), ['my formula.xlsx', 'mx.csv']);
  assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0][5], 'L2'); assert.strictEqual(rows[0][9], 'Received'); assert.strictEqual(rows[0][7], 204 + 9);
  assert.strictEqual(r.left, 4); assert.strictEqual(r.email, true); assert.strictEqual(r.level, 'L2');
  assert.match(m.body, /Animal: Broiler\nStage: Starter\nTarget \/ concern: FCR/);
  assert.deepStrictEqual(Array.from(rows[0].slice(15, 18)), ['\'Broiler', '\'Starter', '\'FCR']);

  // pasted text; Nutrient Check without a matrix is handled as Auto Formula
  const r2 = ctx.psUploadSend('s', { level: 'L2', text: 'Maize 60\nSoya 35' });
  assert.strictEqual(r2.level, 'L1');
  assert.strictEqual(mails[1].subject, '[PS Upload][L1] 1001 pasted-formula.txt');
  assert.match(mails[1].body, /L1 – Auto Formula \(Nutrient Check asked, no matrix file sent\)/);
  assert.strictEqual(rows[1][5], 'L1 (from L2, no matrix)');
  assert.deepStrictEqual(Array.from(mails[1].attachments, a => a.name), ['pasted-formula.txt']);

  const bad = [
    [{ level: 'L9', file: { name: 'a.xlsx', data: XLSX } }, /choose what you would like to do/],
    [{ level: 'L1' }, /attach a file or paste/],
    [{ level: 'L1', file: { name: 'a.pdf', data: b64('%PDF-1.4') } }, /Only Excel and text/],
    [{ level: 'L1', file: { name: 'a.jpg', data: b64('xx') } }, /Only Excel and text/],
    [{ level: 'L1', file: { name: 'renamed.xlsx', data: b64('%PDF-1.4 hello') } }, /Only Excel and text/],
    [{ level: 'L1', file: { name: 'renamed.txt', data: b64('%PDF-1.4 hello') } }, /Only Excel and text/],
    [{ level: 'L2', text: 'x', matrix: { name: 'mx.pdf', data: b64('%PDF') } }, /Only Excel and text/],
    [{ level: 'L1', file: { name: 'big.csv', data: b64(Buffer.alloc(2 * 1024 * 1024 + 10, 65)) } }, /Only Excel and text/],
  ];
  bad.forEach(([p, re]) => assert.throws(() => ctx.psUploadSend('s', p), re));
  assert.strictEqual(mails.length, 2, 'refused files are not mailed');
  // V4.44: the administrator may send a TEST request
  ctx.psUploadSend('admin', { level: 'L1', text: 'Maize 60\nSoya 40' }); assert.match(mails[2].subject, /^\[TEST\]/); mails.pop(); rows.pop();

  // daily cap: 5 per member in 24 hours
  for (let i = 0; i < 3; i++) ctx.psUploadSend('s', { level: 'L3', text: 'x' + i });
  assert.throws(() => ctx.psUploadSend('s', { level: 'L3', text: 'y' }), /up to 5 files in 24 hours/);
  rows.forEach(r => { r[0] = new Date(Date.now() - 25 * 3600 * 1000); });   // a day later
  assert.strictEqual(ctx.psUploadSend('s', { level: 'L3', text: 'z' }).left, 4);
});

test('server: V4.31 test accounts in PS_UPLOAD_LIMIT_EXEMPT skip the per-member limit, not the total', () => {
  const { ctx, rows, props } = server();
  for (let i = 0; i < 5; i++) ctx.psUploadSend('s', { level: 'L3', text: 'x' + i });
  assert.throws(() => ctx.psUploadSend('s', { level: 'L3', text: 'y' }), /up to 5 files in 24 hours/);
  props.PS_UPLOAD_LIMIT_EXEMPT = 'ahmed-test, 1001';
  assert.strictEqual(ctx.psUploadSend('s', { level: 'L3', text: 'y' }).left, 5, 'member 1001 is listed');
  props.PS_UPLOAD_LIMIT_EXEMPT = 'Green Farm';   // by name, any case and spacing
  for (let i = 0; i < 3; i++) ctx.psUploadSend('s', { level: 'L3', text: 'z' + i });
  props.PS_UPLOAD_LIMIT_EXEMPT = '1002';
  assert.throws(() => ctx.psUploadSend('s', { level: 'L3', text: 'w' }), /up to 5 files in 24 hours/, 'other members are not exempt');
  props.PS_UPLOAD_LIMIT_EXEMPT = '1001';
  while (rows.length < 60) rows.push([new Date(), 'Ux' + rows.length, "'1003"]);
  assert.throws(() => ctx.psUploadSend('s', { level: 'L3', text: 'v' }), /many files today/, 'the total for everyone stays');
});

test('server: request list, admin answer with a price-free result formula, member applies or declines', () => {
  const { ctx, rows, files } = server();
  const a = ctx.psUploadSend('s', { level: 'L1', text: 'Maize 60' });
  const b = ctx.psUploadSend('s', { level: 'L3', text: 'Help' });
  const J = x => JSON.parse(JSON.stringify(x));
  let L = J(ctx.psUploadList('s'));
  assert.strictEqual(L.admin, false);
  assert.deepStrictEqual(L.items.map(x => x.id).sort(), [a.id, b.id].sort());
  assert.strictEqual(L.items[0].status, 'Received'); assert.strictEqual(L.items[0].memberEmail, undefined);
  assert.strictEqual(J(ctx.psUploadList('other')).items.length, 0, 'other members see nothing');
  assert.throws(() => ctx.psUploadGet('other', a.id), /not found/);
  assert.strictEqual(J(ctx.psUploadList('admin')).items[0].memberNo, '1001');

  assert.throws(() => ctx.psUploadAnswer('s', { id: a.id, answer: 'x' }), /Only the administrator/);
  assert.throws(() => ctx.psUploadAnswer('admin', { id: a.id }), /Write an answer/);
  const d = J(ctx.psUploadAnswer('admin', { id: a.id, answer: 'Here is a cheaper formula.', formula: {
    name: 'Broiler starter', stage: 'Starter', items: [{ key: 'f7', name: 'Maize', pct: 58, price: 31 }, { key: 'f8', name: 'Soya', pct: 42 }], nutrients: [], cost: 999 } }));
  assert.strictEqual(d.status, 'Answered'); assert.ok(d.hasFormula); assert.strictEqual(d.formula.items.length, 2);
  assert.ok(!JSON.stringify(files).includes('999') && !JSON.stringify(files).includes('price'), 'no price kept');
  assert.strictEqual(files.f0.no, '1001', 'kept in the member folder');
  const g = J(ctx.psUploadGet('s', a.id));
  assert.strictEqual(g.answer, 'Here is a cheaper formula.'); assert.strictEqual(g.formula.name, 'Broiler starter');

  assert.throws(() => ctx.psUploadDecide('s', { id: b.id, decision: 'applied' }), /no result formula/);
  assert.throws(() => ctx.psUploadDecide('other', { id: a.id, decision: 'applied' }), /not found/);
  assert.throws(() => ctx.psUploadDecide('admin', { id: a.id, decision: 'applied' }), /Only the member/);
  const x = J(ctx.psUploadDecide('s', { id: a.id, decision: 'applied' }));
  assert.strictEqual(x.decision, 'Applied'); assert.ok(x.decidedAt > 0);
  assert.strictEqual(rows.find(r => r[1] === a.id)[13], 'Applied');
  // a new answer clears the earlier choice
  ctx.psUploadAnswer('admin', { id: a.id, answer: 'Updated.' });
  assert.strictEqual(J(ctx.psUploadGet('s', a.id)).decision, '');
  assert.strictEqual(J(ctx.psUploadGet('s', a.id)).hasFormula, true, 'the earlier result formula stays');
  assert.strictEqual(J(ctx.psUploadGet('s', a.id)).results.length, 1, 'an older single formula reads as one result');

  // V4.21: several result formulas (starter, grower, finisher) with a short summary each, and a choice per formula
  const mk = (n, st) => ({ name: n, stage: st, items: [{ key: 'f7', name: 'Maize', pct: 60, price: 31 }, { key: 'f8', name: 'Soya', pct: 40 }], cost: 777 });
  assert.throws(() => ctx.psUploadAnswer('admin', { id: a.id, answer: 'x', results: Array.from({ length: 9 }, () => ({ formula: mk('a', 'b') })) }), /At most 8/);
  const m = J(ctx.psUploadAnswer('admin', { id: a.id, answer: '- Three stages reviewed\n- All meet BD standard', results: [
    { label: 'Starter', summary: { cost: '52.4 → 49.8 Tk/kg', fixed: 'Lys, Met below standard', changes: 'Soya +3%', notes: '' }, formula: mk('Broiler S', 'Starter') },
    { label: 'Grower', summary: { cost: '50.1 → 48.6 Tk/kg' }, formula: mk('Broiler G', 'Grower') },
    { label: '', formula: mk('Broiler F', 'Finisher') }] }));
  assert.strictEqual(m.formulas, 3); assert.strictEqual(m.results.length, 3);
  assert.deepStrictEqual(Array.from(m.results, r => r.label), ['Starter', 'Grower', 'Finisher'], 'the stage names an unlabelled result');
  assert.strictEqual(m.results[0].summary.cost, '52.4 → 49.8 Tk/kg');
  assert.deepStrictEqual(Array.from(m.decisions), ['', '', '']);
  assert.ok(!JSON.stringify(files).includes('777'), 'no price kept');
  let y = J(ctx.psUploadDecide('s', { id: a.id, decision: 'applied', index: 1 }));
  assert.deepStrictEqual(Array.from(y.decisions), ['', 'Applied', '']); assert.strictEqual(y.decision, '', 'not all chosen yet');
  assert.throws(() => ctx.psUploadDecide('s', { id: a.id, decision: 'applied', index: 3 }), /not found/);
  y = J(ctx.psUploadDecide('s', { id: a.id, decision: 'declined', index: 0 }));
  y = J(ctx.psUploadDecide('s', { id: a.id, decision: 'applied' }));   // "Apply all" takes the rest
  assert.deepStrictEqual(Array.from(y.decisions), ['Declined', 'Applied', 'Applied']);
  assert.strictEqual(y.decision, 'Applied 2/3'); assert.ok(y.decidedAt > 0);
  assert.strictEqual(rows.find(r => r[1] === a.id)[19], '["Declined","Applied","Applied"]');
  // an answer without new formulas keeps them and clears the choices
  const k = J(ctx.psUploadAnswer('admin', { id: a.id, answer: 'Note added.' }));
  assert.strictEqual(k.formulas, 3); assert.deepStrictEqual(Array.from(k.decisions), ['', '', '']);

  // V4.22: "Needs review" hides the answer from the member ("In review") until the administrator publishes it
  assert.throws(() => ctx.psUploadSetStatus('s', { id: a.id, status: 'Needs review' }), /Only the administrator/);
  assert.throws(() => ctx.psUploadSetStatus('admin', { id: a.id, status: 'Done' }), /Unknown status/);
  assert.strictEqual(J(ctx.psUploadSetStatus('admin', { id: a.id, status: 'Needs review' })).status, 'Needs review');
  const hid = J(ctx.psUploadGet('s', a.id));
  assert.deepStrictEqual([hid.status, hid.answer, hid.hasFormula, hid.results.length], ['In review', '', false, 0]);
  assert.strictEqual(J(ctx.psUploadList('s')).items.find(x => x.id === a.id).status, 'In review');
  assert.throws(() => ctx.psUploadDecide('s', { id: a.id, decision: 'applied' }), /no result formula|in review/);
  assert.throws(() => ctx.psUploadSetStatus('admin', { id: b.id, status: 'Answered' }), /Write an answer/);
  assert.strictEqual(J(ctx.psUploadSetStatus('admin', { id: a.id, status: 'Answered' })).status, 'Answered');
  assert.strictEqual(J(ctx.psUploadGet('s', a.id)).results.length, 3, 'published again');
});

test('server: V4.23 automatic review – published only when every check holds, else Needs review', () => {
  const { ctx, mails, rows, files, props } = server();
  const J = x => JSON.parse(JSON.stringify(x));
  const send = (who, p) => { const x = ctx.psUploadSend(who, p); rows.forEach(r => { r[0] = new Date(1e12); }); return x; };   // older than a day: no daily cap here
  const snap = (n, st, pct) => ({ name: n, stage: st, items: [{ key: 'f7', name: 'Maize', pct: pct }, { key: 'f8', name: 'Soya', pct: 100 - pct }], nutrients: [] });
  const res = [['Starter', 55], ['Grower', 60], ['Finisher', 64]].map(([l, p]) => ({ label: l, summary: { cost: '52.50 → 52.91 Tk/kg (+0.41)', fixed: 'Lys brought within BD std', changes: 'Soya +3%', notes: '' }, formula: snap('Br ' + l, l, p), check: { sum: 1000, outside: 0, dropped: 0, moved: 0 } }));
  // all checks hold: published at once, with three results
  const r = send('s', { level: 'L1', animal: 'Broiler', text: 'x', auto: { v: 1, ok: true, detected: 3, results: res, reasons: [] } });
  assert.strictEqual(r.auto, 'published');
  const row = rows[rows.length - 1];
  assert.strictEqual(row[9], 'Answered'); assert.match(row[10], /Automatic least-cost review of 3 formulas/); assert.strictEqual(row[18], 3); assert.strictEqual(row[20], 3); assert.match(row[21], /Published \(3 of 3/);
  assert.match(mails[mails.length - 1].subject, /Auto: Published$/);
  const g = J(ctx.psUploadGet('s', r.id));
  assert.strictEqual(g.status, 'Answered'); assert.strictEqual(g.results.length, 3); assert.deepStrictEqual(Array.from(g.results, x => x.label), ['Starter', 'Grower', 'Finisher']);
  // only 2 of 3 answered: held, the member sees "In review" and nothing else
  const r2 = send('s', { level: 'L1', text: 'x', auto: { v: 1, ok: true, detected: 3, results: res.slice(0, 2), reasons: [] } });
  assert.strictEqual(r2.auto, 'review');
  assert.strictEqual(rows[rows.length - 1][9], 'Needs review'); assert.match(rows[rows.length - 1][21], /2 of 3 formulas answered/);
  assert.match(mails[mails.length - 1].subject, /Auto: Needs review – Formula count mismatch$/);
  const h = J(ctx.psUploadGet('s', r2.id)); assert.deepStrictEqual([h.status, h.results.length, h.answer], ['In review', 0, '']);
  const ad = J(ctx.psUploadGet('admin', r2.id)); assert.strictEqual(ad.results.length, 2, 'the draft is kept for the team'); assert.strictEqual(ad.detected, 3); assert.match(ad.auto, /2 of 3/);
  // publishing is refused while a formula is missing; adding the third lets it through
  assert.throws(() => ctx.psUploadSetStatus('admin', { id: r2.id, status: 'Answered' }), /3 formulas were found in the file but only 2/);
  assert.throws(() => ctx.psUploadAnswer('admin', { id: r2.id, answer: 'x', results: res.slice(0, 1) }), /3 formulas were found in the file but the answer has 1/);
  assert.strictEqual(J(ctx.psUploadAnswer('admin', { id: r2.id, answer: '- Checked', results: res })).status, 'Answered');
  // V4.51: no result can be made (ingredients missing from the member's list): a text-only answer is published and leaves review
  const rT = send('s', { level: 'L1', text: 'x', auto: { v: 1, ok: false, detected: 3, results: [], reasons: ['missing ingredients'] } });
  assert.strictEqual(rows[rows.length - 1][9], 'Needs review');
  assert.throws(() => ctx.psUploadAnswer('admin', { id: rT.id, answer: 'Add them.' }), /at least 20 characters/);
  const txt = 'Please add these ingredients with prices to your list: Fish meal, Rice polish. Then send the request again.';
  const aT = J(ctx.psUploadAnswer('admin', { id: rT.id, answer: txt }));
  assert.strictEqual(aT.status, 'Answered');
  const mT = J(ctx.psUploadGet('s', rT.id)); assert.deepStrictEqual([mT.status, mT.results.length, mT.answer], ['Answered', 0, txt]);
  // results that cover only some formulas are still refused
  assert.throws(() => ctx.psUploadAnswer('admin', { id: rT.id, answer: txt, results: res.slice(0, 2) }), /3 formulas were found in the file but the answer has 2/);
  // a result outside its standard, a total that is not 100%, reasons from the page, consulting
  const off = JSON.parse(JSON.stringify(res)); off[1].check.outside = 2; off[2].formula.items[0].pct = 70;
  const r3 = send('s', { level: 'L1', text: 'x', auto: { v: 1, ok: true, detected: 3, results: off } });
  assert.match(rows[rows.length - 1][21], /Grower: not shown to be within the standard.*Finisher: adds up to 106%/);
  // V4.33: PS_AUTO_PUBLISH = off – a passing automatic answer goes to Needs review; the member sees "In review"; back on publishes again
  props.PS_AUTO_PUBLISH = ' OFF ';
  const ko = send('s', { level: 'L1', text: 'x', auto: { v: 1, ok: true, detected: 3, results: res } });
  assert.strictEqual(ko.auto, 'review');
  assert.strictEqual(rows[rows.length - 1][9], 'Needs review'); assert.match(rows[rows.length - 1][21], /switched off \(PS_AUTO_PUBLISH = off\)/);
  assert.ok(+rows[rows.length - 1][18] === 3, 'results kept for the administrator');
  assert.strictEqual(JSON.parse(JSON.stringify(ctx.psUploadList('s'))).items.find(x => x.id === ko.id).status, 'In review');
  props.PS_AUTO_PUBLISH = 'on';
  assert.strictEqual(send('s', { level: 'L1', text: 'x', auto: { v: 1, ok: true, detected: 3, results: res } }).auto, 'published');
  delete props.PS_AUTO_PUBLISH;
  // V4.32: a result without the "nothing left out" check (an older page) is not published
  const old = JSON.parse(JSON.stringify(res)); old.forEach(x => { delete x.check.dropped; delete x.check.moved; });
  send('s', { level: 'L1', text: 'x', auto: { v: 1, ok: true, detected: 3, results: old } });
  assert.strictEqual(rows[rows.length - 1][9], 'Needs review'); assert.match(rows[rows.length - 1][21], /not shown that every ingredient sent is kept/);
  const r4 = send('s', { level: 'L1', text: 'x', auto: { v: 1, ok: false, detected: 1, results: [], reasons: ['Starter: not in your RM Matrix: Unobtainium'] } });
  assert.match(rows[rows.length - 1][21], /Unobtainium.*0 of 1 formulas answered/);
  const r5 = send('s', { level: 'L3', text: 'x', auto: { v: 1, ok: false, detected: 0, results: [], reasons: ['Technical Consulting is handled by the team'] } });
  assert.strictEqual(rows[rows.length - 1][9], 'Needs review'); assert.match(rows[rows.length - 1][21], /^'?Needs review – Technical Consulting is handled by the team$/);
  // an older page sends no automatic review: as before
  send('s', { level: 'L1', text: 'x' });
  assert.deepStrictEqual([rows[rows.length - 1][9], rows[rows.length - 1][21]], ['Received', '']);
  assert.ok(!JSON.stringify(files).includes('price'), 'no price kept');
  // older answers (one formula, V4.17–V4.20) stay readable: the snapshot itself, a wrapped one, and a file found by its name
  const legacy = { kind: 'formula', name: 'Br Grower', stage: 'Grower', items: [{ key: 'f7', name: 'Maize', pct: 60 }, { key: 'f8', name: 'Soya', pct: 40 }], nutrients: [] };
  for (const [nm, obj] of [['snapshot', legacy], ['wrapped', { formula: legacy }]]) {
    const L = send('s', { level: 'L1', text: 'x' }); const row = rows.find(x => x[1] === L.id);
    files['old' + nm] = { no: '1001', name: 'AI review ' + L.id + '.json', obj }; row[9] = 'Answered'; row[10] = '- Old answer'; row[11] = new Date(); row[12] = 'old' + nm;
    const g = J(ctx.psUploadGet('s', L.id)); assert.strictEqual(g.results.length, 1, nm); assert.strictEqual(g.results[0].formula.name, 'Br Grower'); assert.strictEqual(g.formulas, 1);
  }
  const L2 = send('s', { level: 'L1', text: 'x' }), row2 = rows.find(x => x[1] === L2.id);
  row2[9] = 'Answered'; row2[12] = 'gone';
  ctx.boardFolder_ = () => ({ getFilesByName: n => { const L = n === 'AI review ' + L2.id + '.json' ? [{ getLastUpdated: () => new Date(1), getBlob: () => ({ getDataAsString: () => JSON.stringify(legacy) }) }] : []; let i = 0; return { hasNext: () => i < L.length, next: () => L[i++] }; } });
  assert.strictEqual(J(ctx.psUploadGet('s', L2.id)).results.length, 1, 'found by name');
  ctx.boardFolder_ = () => ({ getFilesByName: () => ({ hasNext: () => false }) });
  const g2 = J(ctx.psUploadGet('admin', L2.id)); assert.strictEqual(g2.results.length, 0); assert.match(g2.resultsError, /not found/);
  assert.strictEqual(J(ctx.psUploadGet('s', L2.id)).resultsError, undefined, 'the member does not see the reason');
  // Master data gets the BD standards from the server (administrator only; no prices)
  assert.throws(() => ctx.psBdStandards('s'), /Only the administrator/);
  const sd = J(ctx.psBdStandards('admin')); assert.ok(sd.some(x => x.name === 'BD std · Broiler Grower (21–28 d)')); assert.ok(!JSON.stringify(sd).includes('price'));
  void r3; void r4; void r5;
});

test('server: V4.25 review package and answers from Gmail drafts', () => {
  const { ctx, mails, rows, files } = server();
  const J = x => JSON.parse(JSON.stringify(x));
  const send = p => { const x = ctx.psUploadSend('s', p); rows.forEach(r => { r[0] = new Date(1e12); }); return x; };
  const std = { id: 'stdBD_BR2', name: 'BD std · Broiler Grower (21–28 d)', vals: { CP: { min: 20 }, ME: { min: 3000 }, Ca: { min: 0.8, max: 1.0 } } };
  const pkg = { v: 1, animal: 'broiler', nutrients: [{ k: 'CP', label: 'CP crude protein', unit: '%' }, { k: 'ME', label: 'ME', unit: 'kcal/kg' }, { k: 'Ca', label: 'Ca calcium', unit: '%' }],
    formulas: [{ label: 'Grower', stage: 'grower', standard: std, rows: [{ name: 'Corn', pct: 62, id: 'f7' }, { name: 'Soya', pct: 35, id: 'f8' }, { name: 'LSP', pct: 2.5, id: 'f20' }, { name: 'Premix', pct: 0.5, id: 'pmx' }], problems: ['no price in your RM Matrix: Soya Oil'] }],
    ingredients: [{ id: 'f7', name: 'Maize', fixed: false, price: 39, nut: { CP: 8, ME: 3300 } }, { id: 'f8', name: 'Soya Meal', fixed: false, price: 66, nut: { CP: 46, ME: 2400, Ca: 0.3 } },
      { id: 'f20', name: 'LSP', fixed: false, price: 12, nut: { Ca: 38 }, maxPct: 3 }, { id: 'pmx', name: 'Premix', fixed: true, price: 0, nut: {} }, { id: 'oil', name: 'Soya Oil', fixed: false, price: 0, nut: { ME: 8800 } }] };
  const r = send({ level: 'L1', text: 'x', auto: { v: 1, ok: false, detected: 1, results: [], reasons: ['Grower: no price in your RM Matrix: Soya Oil'], pkg } });
  assert.strictEqual(r.auto, 'review');
  const row = rows[rows.length - 1], m = mails[mails.length - 1];
  assert.ok(row[22], 'package file kept'); assert.strictEqual(files[row[22]].obj.uploadId, r.id); assert.strictEqual(files[row[22]].obj.memberNo, '1001');
  assert.deepStrictEqual(Array.from(m.attachments, a => a.name).slice(-1), ['ps-review-' + r.id + '.json']);
  assert.match(m.body, new RegExp('\\[PS Answer\\] ' + r.id));
  // the Gmail mock: drafts only; reading received mail would fail the test
  const drafts = [];
  const draft = (subject, body) => { const d = { subject, body, deleted: false, getMessage: () => ({ getSubject: () => d.subject, getPlainBody: () => d.body }),
    deleteDraft() { d.deleted = true; }, update(to, sub, b) { d.to = to; d.subject = sub; d.body = b; } }; drafts.push(d); return d; };
  ctx.GmailApp = { getDrafts: () => drafts.filter(d => !d.deleted), search() { throw new Error('received mail must not be read'); }, getInboxThreads() { throw new Error('received mail must not be read'); } };
  const ans = ings => JSON.stringify({ uploadId: r.id, results: [{ label: 'Grower', ingredients: ings, summary: { notes: 'checked' } }], answerText: '- Soya Oil left out (no price)\n- Ca brought within' });
  const good = [{ name: 'Maize', pct: 55.9 }, { id: 'f8', pct: 41.5 }, { name: 'lsp', pct: 2.1 }, { name: 'Premix', pct: 0.5 }];
  // ME = .559*3300 + .415*2400 = 2840.7 < 3000 → rejected first; Ca = .415*.3 + .021*38 = 0.92 within
  const d1 = draft('[PS Answer] ' + r.id, 'Here it is:\n' + ans(good));
  const d2 = draft('Re: something else', '{"results":[]}');
  let o = ctx.psReviewDrafts();
  assert.strictEqual(o.done, 1, 'other drafts are left alone'); assert.strictEqual(d2.subject, 'Re: something else');
  assert.match(d1.subject, /^\[PS Answer rejected\] /); assert.match(d1.body, /outside the standard: ME 2840\.70 < 3000\n/); assert.strictEqual(d1.to, 'owner@example.com');
  assert.strictEqual(rows[rows.length - 1][9], 'Needs review'); assert.match(rows[rows.length - 1][21], /Draft answer rejected – Grower: outside the standard: ME/);
  // more bad answers: total, not the member's ingredient, unpriced, premix changed, LSP over its top, wrong count
  const cases = [
    [[{ name: 'Maize', pct: 60 }, { name: 'Soya Meal', pct: 30 }], /adds up to 90\.00%/],
    [[{ name: 'Unobtainium', pct: 1 }, ...good.slice(1), { name: 'Maize', pct: 54.62 }], /not one of the member's ingredients: Unobtainium/],
    [[{ name: 'Soya Oil', pct: 2 }, { name: 'Maize', pct: 53.62 }, ...good.slice(1)], /no price: Soya Oil/],
    [[{ name: 'Maize', pct: 56.1 }, { id: 'f8', pct: 41.5 }, { name: 'LSP', pct: 2.1 }, { name: 'Premix', pct: 0.3 }], /Premix must stay at 0\.50% \(sent\)/],
    [[{ name: 'Maize', pct: 54 }, { id: 'f8', pct: 41.5 }, { name: 'LSP', pct: 4 }, { name: 'Premix', pct: 0.5 }], /LSP above 3%/],
  ];
  for (const [ings, re] of cases) { const d = draft('[PS Answer] ' + r.id, ans(ings)); ctx.psReviewDrafts(); assert.match(d.body, re); assert.ok(!d.deleted); }
  const dc = draft('[PS Answer] ' + r.id, JSON.stringify({ results: [] })); ctx.psReviewDrafts(); assert.match(dc.body, /no results and no answerText of at least 20/);
  const dt = draft('[PS Answer] ' + r.id, JSON.stringify({ results: [], answerText: 'short' })); ctx.psReviewDrafts(); assert.match(dt.body, /no results and no answerText/);
  const dj = draft('[PS Answer] ' + r.id, 'not json'); ctx.psReviewDrafts(); assert.match(dj.body, /not valid JSON/);
  // a good answer: ME met with oil-free changes (more maize energy is not enough, so relax the standard in this test package)
  files[row[22]].obj.formulas[0].standard.vals.ME = { min: 2800 };
  const d3 = draft('[PS Answer] ' + r.id, ans(good));
  o = ctx.psReviewDrafts();
  assert.ok(d3.deleted, 'published drafts are deleted'); assert.deepStrictEqual(J(o.items.map(x => x.ok)), [true]);
  const R2 = rows[rows.length - 1];
  assert.strictEqual(R2[9], 'Answered'); assert.match(R2[10], /Soya Oil left out/); assert.strictEqual(R2[18], 1); assert.match(R2[21], /Draft answer: Published \(1 of 1\)/);
  const g = J(ctx.psUploadGet('s', r.id));
  assert.strictEqual(g.status, 'Answered'); assert.strictEqual(g.results.length, 1);
  const F = g.results[0].formula;
  assert.deepStrictEqual(F.items.map(i => [i.key, i.pct]), [['f7', 55.9], ['f8', 41.5], ['f20', 2.1], ['pmx', 0.5]]);
  assert.strictEqual(F.standard, std.name); assert.ok(F.nutrients.find(n => n.k === 'Ca').v >= 0.8);
  assert.strictEqual(g.results[0].summary.cost, '47.58 → 49.44 Tk/kg (+1.86) · not costed: Premix', 'both priced: compared; the premix without a price is named'); assert.strictEqual(g.results[0].summary.notes, 'checked');
  assert.ok(!JSON.stringify(g).includes('"price"'), 'no price reaches the member');
  // once answered, another draft for it is refused; a request without a package too
  const d4 = draft('[PS Answer] ' + r.id, ans(good)); ctx.psReviewDrafts(); assert.match(d4.body, /is Answered, not waiting/);
  const r0 = send({ level: 'L1', text: 'x', auto: { v: 1, ok: false, detected: 1, results: [], reasons: ['x'] } });
  const d5 = draft('[PS Answer] ' + r0.id, ans(good).replace(r.id, r0.id)); ctx.psReviewDrafts(); assert.match(d5.body, /no review package/);
  const d6 = draft('[PS Answer] hello', ans(good)); ctx.psReviewDrafts(); assert.match(d6.body, /subject must be/);
  assert.throws(() => ctx.psReviewDraftsNow('s'), /Only the administrator/);
  // V4.29: the formula sent had an unpriced oil and an unmatched item: no +/− comparison, even if the draft gives one
  const pk2 = JSON.parse(JSON.stringify(pkg)); pk2.formulas[0].rows = [{ name: 'Corn', pct: 58, id: 'f7' }, { name: 'Soya', pct: 35, id: 'f8' }, { name: 'Soya oil', pct: 2, id: 'oil' }, { name: 'Mystery', pct: 2.5, id: null }, { name: 'LSP', pct: 2, id: 'f20' }, { name: 'Premix', pct: 0.5, id: 'pmx' }];
  pk2.formulas[0].standard.vals = { CP: { min: 20 } };
  const rc = send({ level: 'L1', text: 'x', auto: { v: 1, ok: false, detected: 1, results: [], reasons: ['x'], pkg: pk2 } });
  const dd = draft('[PS Answer] ' + rc.id, JSON.stringify({ uploadId: rc.id, results: [{ label: 'Grower', ingredients: good, summary: { cost: '48.44 → 52.19 Tk/kg (+3.75)' } }] }));
  ctx.psReviewDrafts(); assert.ok(dd.deleted, dd.body);
  assert.strictEqual(J(ctx.psUploadGet('s', rc.id)).results[0].summary.cost, '49.44 Tk/kg (no comparison: no price in the formula sent for Soya Oil, Mystery) · not costed: Premix');
  // V4.26: who handled it, in the sheet, in a mail line and for the administrator's weekly summary
  assert.strictEqual(R2[23], 'Claude draft'); assert.ok(typeof R2[24].getTime === 'function');
  assert.ok(mails.some(x => x.subject === '[PS Upload][Answered] ' + r.id + ' · Handled by: Claude draft'));
  assert.strictEqual(J(ctx.psUploadGet('admin', r.id)).handledBy, 'Claude draft'); assert.strictEqual(J(ctx.psUploadGet('s', r.id)).handledBy, undefined);
  const pa = send({ level: 'L1', text: 'x', auto: { v: 1, ok: true, detected: 1, results: [{ label: 'G', formula: { name: 'G', items: [{ key: 'f7', name: 'Maize', pct: 100 }] }, check: { sum: 1000, outside: 0, dropped: 0, moved: 0 } }] } });
  assert.strictEqual(rows.find(x => x[1] === pa.id)[23], 'Auto'); assert.match(mails[mails.length - 1].body, /Handled by: Auto\n/);
  const pb = send({ level: 'L3', text: 'x' }); assert.match(mails[mails.length - 1].body, /Handled by: waiting \(Received\)/);
  ctx.psUploadAnswer('admin', { id: pb.id, answer: '- We will call you' });
  assert.strictEqual(rows.find(x => x[1] === pb.id)[23], 'Admin'); assert.match(mails[mails.length - 1].subject, /Handled by: Admin$/);
});

/* ---------- UI ---------- */
test('UI: Ask Pathway – choose level, file rules, send, confirmation', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.addInitScript(() => {
      const calls = window.__calls = [];
      const run = () => { let ok = () => {}, bad = () => {}, px = null;
        const api = { withSuccessHandler(f) { ok = f; return px; }, withFailureHandler(f) { bad = f; return px; } };
        return px = new Proxy(api, { get(t, fn) { if (fn in t) return t[fn];
          return (...a) => { calls.push({ fn, args: JSON.parse(JSON.stringify(a.slice(1))) }); setTimeout(() => {
            const R = window.__reqs = window.__reqs || [];
            if (fn === 'psUploadSend') { R.unshift({ id: 'U' + R.length, at: Date.now(), level: a[1].level, file: a[1].file ? a[1].file.name : 'pasted-formula.txt', status: 'Received', hasFormula: false, decision: '' });
              ok({ id: 'UABC', left: 4, email: true, level: a[1].level === 'L2' && !a[1].matrix ? 'L1' : a[1].level }); }
            else if (fn === 'psUploadList') ok({ admin: false, items: R });
            else if (fn === 'psRefDefaults') ok({ items: a[1].names.map(n => ({ name: n, found: false, nut: {}, missing: [] })), note: '' });
            else if (fn === 'psUploadGet') { const x = R.find(y => y.id === a[1]); ok(Object.assign({}, x, x.formulas > 1 ? { results: window.__res } : { formula: window.__fx })); }
            else if (fn === 'psUploadDecide') { const x = R.find(y => y.id === a[1].id), n = x.formulas || 1, d = a[1].decision === 'applied' ? 'Applied' : 'Declined';
              x.decisions = x.decisions || Array(n).fill(''); if (a[1].index != null) x.decisions[a[1].index] = d; else x.decisions = x.decisions.map(v => v || d);
              const ap = x.decisions.filter(v => v === 'Applied').length; x.decision = x.decisions.every(Boolean) ? (ap === n ? 'Applied' : ap ? 'Applied ' + ap + '/' + n : 'Declined') : ''; x.decidedAt = Date.now(); ok(Object.assign({}, x)); } else bad(new Error('not stubbed: ' + String(fn))); }, 10); }; } }); };
      window.google = { script: { get run() { return run(); } } };
    });
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof viewUpload === 'function');
    await page.evaluate(() => { psSess.token = 't'; psSess.no = '1001'; psSess.role = 'member'; psSess.name = 'Green Farm';
      document.getElementById('psGate').classList.remove('on'); document.documentElement.classList.remove('nosess'); ui.view = 'upload'; render(); });
    assert.match(await page.textContent('#nav'), /Library\s*AI Review\s*My requests\s*Data Input\s*Board/);
    assert.match(await page.textContent('.uphd'), /AI Review/);
    // V4.22: the form has the page to itself (3 cards, upload | OR | manual, 3 dropdowns each in one row); requests are on their own page
    assert.strictEqual(await page.$('.uppanel'), null);
    assert.deepStrictEqual(await page.evaluate(() => { const t = s => [...document.querySelectorAll(s)].map(e => Math.round(e.getBoundingClientRect().top));
      const a = document.querySelector('.updrop').getBoundingClientRect(), b = document.querySelector('.upman').getBoundingClientRect();
      return { cards: new Set(t('.uplvb')).size, sels: new Set(t('.upsel')).size, side: a.right < b.left }; }), { cards: 1, sels: 3, side: true });   // V4.28: the dropdowns stack in step 3, beside step 2
    assert.ok(await page.isDisabled('[data-act="upSend"]'), 'send waits for a level');
    assert.ok(await page.isDisabled('[data-act="upPick"]'), 'file waits for a level');
    assert.match(await page.textContent('.upw'), /Select a service.*Auto Formula.*Nutrient Check.*Technical Consulting/s);
    await page.click('[data-act="upLevel"][data-lv="L1"]');
    assert.strictEqual(await page.$('.upmx'), null, 'no matrix slot for Auto Formula');
    await page.click('[data-act="upLevel"][data-lv="L2"]');
    assert.strictEqual(await page.getAttribute('[data-lv="L2"]', 'aria-checked'), 'true');
    assert.match(await page.textContent('.upmx'), /Please upload your nutrient matrix too\. Without it, we handle this as Auto Formula\./);

    // a PDF and a too big file are refused with the message
    for (const f of [{ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') },
                     { name: 'big.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(2 * 1024 * 1024 + 1, 1) }]) {
      await page.setInputFiles('#upFile', f);
      await page.waitForSelector('#modal h3');
      assert.match(await page.textContent('#modal'), /Only Excel and text \(memo\) files up to 2 MB are accepted\. If your file is larger, contains large images, or is a PDF, please contact us separately\./);
      await page.click('#modal [data-act="closeModal"]');
    }
    // drag & drop onto the upload area
    await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['Maize,1'], 'dropped.csv', { type: 'text/csv' }));
      document.querySelector('.updrop').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); });
    await page.waitForSelector('.updrop .upchip');
    assert.match(await page.textContent('.updrop .upchip'), /dropped\.csv/);
    await page.click('.updrop [data-act="upClear"]');
    await page.setInputFiles('#upFile', { name: 'starter.csv', mimeType: 'text/csv', buffer: Buffer.from('Maize,60\nSoya,35\n') });
    await page.waitForSelector('.updrop .upchip');
    assert.match(await page.textContent('.updrop .upchip'), /starter\.csv/);
    await page.click('[data-act="upPick"][data-slot="matrix"]');
    await page.setInputFiles('#upFile', { name: 'matrix.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK..') });
    await page.waitForSelector('.upmx .upchip');
    await page.selectOption('#up_animal', 'Broiler'); await page.selectOption('#up_stage', 'Starter'); await page.selectOption('#up_target', 'FCR');
    await page.fill('#upNote', 'Broiler starter, please check lysine');
    await page.click('[data-act="upSend"]');
    await page.waitForSelector('.updone');
    // V4.28: the form fits on one screen
    for (const [w, h] of [[1366, 768], [1440, 900]]) {
      const pg = await browser.newPage({ viewport: { width: w, height: h } });
      await pg.goto('file://' + path.join(__dirname, '..', 'index.html')); await pg.waitForFunction(() => typeof viewUpload === 'function');
      await pg.evaluate(() => { psSess.token = 't'; psSess.role = 'member'; psSess.no = '1001'; upL.list = { items: [] }; ui.view = 'upload'; ui.up = { level: 'L1', file: null, matrix: null, slot: 'file', text: '', note: '', animal: '', stage: '', target: '', busy: false, err: '' }; render(); });
      const b = await pg.evaluate(() => [document.querySelector('.upfoot').getBoundingClientRect().bottom, document.querySelector('.upsec3').getBoundingClientRect().left > document.querySelector('.upsec2').getBoundingClientRect().right - 5]);
      assert.ok(b[0] <= h - 26, `${w}×${h}: Submit and its note above the status bar (${b[0]})`); assert.ok(b[1], 'step 3 beside step 2');
      await pg.close();
    }
    assert.match(await page.textContent('.updone'), /Thank you\. Your answer will appear in My requests within 24 hours\./);
    assert.ok(!/Reference|\bU[A-Z0-9]{3,}\b/.test(await page.textContent('.updone')), 'no upload id for the member');
    const c = await page.evaluate(() => __calls.find(x => x.fn === 'psUploadSend').args[0]);
    assert.strictEqual(c.level, 'L2'); assert.deepStrictEqual([c.animal, c.stage, c.target], ['Broiler', 'Starter', 'FCR']); assert.strictEqual(c.note, 'Broiler starter, please check lysine');
    assert.strictEqual(c.file.name, 'starter.csv'); assert.strictEqual(c.matrix.name, 'matrix.xlsx'); assert.strictEqual(Buffer.from(c.file.data, 'base64').toString(), 'Maize,60\nSoya,35\n');
    // the request is on the My requests board
    await page.click('.updone [data-view="myreq"]');
    await page.waitForSelector('.upboard .uprow');
    assert.match(await page.textContent('.upboard .uprow'), /Nutrient Check.*starter\.csv.*Received/s);
    // Consulting: other thank-you text
    { const t = await page.$(".subtabs"); assert.ok(!t, 'no folder tabs on AI Review / My requests (V4.41)'); }
    assert.ok(await page.evaluate(() => location.hash === '#myreq' && document.querySelector('#nav .navsub.on') && !document.querySelector('#nav [data-g="ai"]:not(.navsub).on')), 'only My requests is highlighted');
    await page.click('#nav [data-g="ai"]:not(.navsub)');
    assert.ok(await page.evaluate(() => ui.view === 'upload' && location.hash === '#upload'), 'the side menu AI Review opens the form');
    await page.goBack(); await page.waitForFunction(() => ui.view === 'myreq');
    await page.goForward(); await page.waitForFunction(() => ui.view === 'upload');
    await page.click('[data-act="upAgain"]');
    await page.click('[data-act="upLevel"][data-lv="L3"]');
    await page.fill('#upText', 'Maize 60');
    await page.click('[data-act="upSend"]');
    await page.waitForSelector('.updone');
    assert.match(await page.textContent('.updone'), /Thank you\. Our team will review your request and contact you about the consulting\./);

    // an answered request with a result formula: apply it to my formulas
    await page.evaluate(() => { const x = window.__reqs[1]; x.status = 'Answered'; x.answer = 'Try this one.'; x.hasFormula = true; x.answeredAt = Date.now();
      window.__fx = { name: 'Starter AI', stage: 'Starter', type: 'Crumble', batchKg: 1000, standard: '', items: [{ key: 'f7', name: 'Maize', pct: 60 }, { key: 'zz9', name: 'Unobtainium', pct: 40 }], nutrients: [] }; });
    await page.click('#nav [data-view="myreq"]');
    await page.click('[data-act="upRefresh"]');
    // a new answer: a badge on AI Review and My requests, a notice, and the row is marked New
    await page.waitForSelector('#upBan');
    assert.match(await page.textContent('#upBan'), /You have 1 new answer from AI Review/);
    assert.strictEqual(await page.textContent('#nav button[data-g="ai"] .cnt'), '1');
    assert.match(await page.textContent('.upboard tr.new'), /Nutrient Check.*New/s);
    const before = await page.evaluate(() => S.formulas.length);
    await page.click('#upBan [data-act="upGoNew"]');   // opens the only new answer in the wide window
    await page.waitForSelector('#modalBox.upam [data-act="upApply"]');
    assert.ok((await page.evaluate(() => document.getElementById('modalBox').getBoundingClientRect().width)) >= 700, 'wide answer window');
    await page.waitForFunction(() => !document.querySelector('#nav button[data-g="ai"] .cnt') && !document.querySelector('.upboard tr.new'));
    assert.strictEqual(await page.$('#upBan'), null, 'the notice is gone once read');
    assert.match(await page.textContent('#modalBox'), /Try this one\..*Starter AI.*Unobtainium.*not in your list/s);
    await page.click('#modalBox [data-act="upApply"]');
    assert.match(await page.textContent('#modal'), /Not in your RM Matrix, added to it with internal data – recommended default values where available.*Unobtainium/);
    await page.click('#modal [data-act="mOk"]');
    await page.waitForFunction(() => S.formulas.length > 0 && / – /.test(S.formulas[0].name));
    const nf = await page.evaluate(() => S.formulas[0]);
    assert.strictEqual(await page.evaluate(() => S.formulas.length), before + 1);
    assert.strictEqual(nf.name, 'Starter – Nutrient Check (' + await page.evaluate(() => upDay(Date.now())) + ')'); assert.match(nf.note, /^From AI Review, answered /); assert.ok(!/U[A-Z0-9]{8}/.test(nf.name + nf.note), 'no upload id'); assert.deepStrictEqual(nf.items, [{ ing: 'f7', kg: 600 }]);
    await page.waitForSelector('#modalBox.upam .upst.ok');
    assert.match(await page.textContent('.upboard'), /Applied/);
    assert.ok(await page.evaluate(() => __calls.some(c => c.fn === 'psUploadDecide' && c.args[0].decision === 'applied')));
    await page.click('#modalBox [data-act="closeModal"]');

    // V4.21: one answer with three result formulas (starter, grower, finisher): short points, tabs, a choice per formula and "Apply all"
    await page.evaluate(() => { const x = window.__reqs[0]; x.status = 'Answered'; x.answer = '- Three stages reviewed\n- All meet the standard'; x.hasFormula = true; x.formulas = 3; x.decisions = ['', '', ''];
      const f = (n, st, m) => ({ name: n, stage: st, type: 'Mash', batchKg: 1000, standard: '', items: [{ key: 'f7', name: 'Maize', pct: m }, { key: 'f8', name: 'Soya', pct: 100 - m }], nutrients: [] });
      window.__res = [{ label: 'Starter', summary: { cost: '52.4 → 49.8 Tk/kg', fixed: 'Lys below standard', changes: 'Soya +3%', notes: '' }, formula: f('Br S', 'Starter', 55) },
        { label: 'Grower', summary: { cost: '50.1 → 48.6 Tk/kg' }, formula: f('Br G', 'Grower', 60) }, { label: 'Finisher', summary: {}, formula: f('Br F', 'Finisher', 65) }]; });
    await page.click('[data-act="upRefresh"]');
    await page.waitForSelector('.upboard tr:has-text("Technical Consulting")');
    assert.match(await page.textContent('.upboard tr:has-text("Technical Consulting")'), /Technical Consulting.*3.*Answered/s);
    await page.click('.upboard tr:has-text("Technical Consulting")');
    await page.waitForSelector('#modalBox .uptabs');
    assert.deepStrictEqual(await page.$$eval('#modalBox .upbl li', l => l.map(x => x.textContent)), ['Three stages reviewed', 'All meet the standard']);
    assert.deepStrictEqual(await page.$$eval('#modalBox .uptabs button:not(.btn)', l => l.map(x => x.textContent.trim())), ['Starter', 'Grower', 'Finisher']);
    assert.match(await page.textContent('#modalBox .upsum'), /Cost: 52\.4 → 49\.8 Tk\/kg.*Corrected: Lys below standard.*Main changes: Soya \+3%/s);
    await page.click('#modalBox .uptabs button:has-text("Grower")');
    await page.waitForSelector('#modalBox .upres:has-text("Br G")');
    await page.click('#modalBox .upres [data-act="upDecline"]');
    await page.click('#modal [data-act="mOk"]');
    await page.waitForSelector('#modalBox .uptabs button:has-text("Grower") i.no');
    const n0 = await page.evaluate(() => S.formulas.length);
    await page.click('#modalBox [data-act="upApplyAll"]');
    assert.match(await page.textContent('#modal'), /Apply 2 formulas\?.*Starter – Technical Consulting \(.*\).*Finisher – Technical Consulting \(.*\)/s);
    await page.click('#modal [data-act="mOk"]');
    await page.waitForFunction(n => S.formulas.length === n + 2, n0);
    assert.deepStrictEqual(await page.evaluate(() => S.formulas.slice(0, 2).map(f => f.name.replace(/ \(.*\)$/, ''))), ['Finisher – Technical Consulting', 'Starter – Technical Consulting']);
    // ids never reach the member: in names, labels and the answer window
    assert.deepStrictEqual(await page.evaluate(() => [upNoId('Br Grower (UMY14JR0WK8)'), upNoId('UMY14JR0WK8 – Grower'), upNoId('Grower [UMY14JR0WK8] – least cost'),
      upApplyName({ level: 'L1', answeredAt: Date.UTC(2026, 11, 24, 6) }, { label: '', formula: { name: 'Br Grower (UMY14JR0WK8) – least cost', stage: '' } })]),
      ['Br Grower', 'Grower', 'Grower – least cost', 'Br Grower – Auto Formula (24 Dec 2026)']);
    assert.ok(!/\bU[A-Z0-9]{9,}\b/.test(await page.textContent('#modalBox')), 'no upload id in the answer window');
    assert.ok(!/\bU[A-Z0-9]{9,}\b/.test(await page.textContent('.upboard')), 'no upload id in the list');
    await page.waitForSelector('#modalBox.upam');
    assert.match(await page.textContent('.upboard'), /Applied 2\/3/);
    const dc = await page.evaluate(() => __calls.filter(c => c.fn === 'psUploadDecide').slice(-2).map(c => c.args[0]));
    assert.deepStrictEqual(dc.map(c => [c.decision, c.index]), [['declined', 1], ['applied', undefined]]);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});

/* ---------- V4.23: the automatic review in the browser, with a 3-stage sample ---------- */
test('UI: automatic review – a 3-stage file gives 3 least-cost results within the standard; gaps go to review', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const bd = (() => { const c = {}; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'server', 'BdDefaults.gs'), 'utf8') + '\nthis.__bd = BD_DEFAULTS;', c); return c.__bd; })();
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof upAuto === 'function');
    await page.evaluate(bd => { S.standards.push(...bd.standards.map(x => JSON.parse(JSON.stringify(x))));
      for (const id in bd.prices) { const g = S.ingredients.find(x => x.id === id); if (g) g.price = bd.prices[id].price; } S.settings.cur.display = 'BDT'; }, { standards: bd.standards, prices: bd.prices });
    const csv = ['Ingredient,Starter,Grower,Finisher,Price Tk', 'Corn,52,55,58,39', 'Soybean meal,32,28,24,66', 'Full fat soya,8,8,8,80', 'DDGS,1.35,1.6,2.33,54', 'Palm oil,3,4,4.5,182',
      'DCP,1.7,1.5,1.4,68', 'Limestone,1,1,0.9,12', 'Salt,0.3,0.3,0.3,20', 'Sodium bicarbonate,0.1,0.1,0.1,60', 'DL-Methionine,0.3,0.25,0.22,420', 'Lysine,0.2,0.2,0.2,230', 'Threonine,0.05,0.05,0.05,250', 'Total,100,100,100,'].join('\n');
    const A = await page.evaluate(d => upAuto({ level: 'L1', animal: 'Broiler', stage: '', file: { name: 'Ahmed broiler 3 stages.csv', data: d } }), Buffer.from(csv).toString('base64'));
    assert.strictEqual(A.detected, 3, 'three formulas found; the price column and the total row are left out');
    assert.deepStrictEqual(A.reasons, []);
    assert.strictEqual(A.ok, true);
    assert.deepStrictEqual(A.results.map(r => r.label), ['Starter', 'Grower', 'Finisher']);
    for (const r of A.results) {
      const sum = r.formula.items.reduce((t, i) => t + i.pct, 0);
      assert.ok(Math.abs(sum - 100) < 0.05, r.label + ' adds up to 100%');
      assert.strictEqual(r.check.outside, 0);
      assert.match(r.formula.standard, /^BD std · Broiler (Starter|Grower|Finisher)/);
      assert.match(r.summary.cost, /→ .*Tk\/kg|→ .*\/kg/);
      assert.ok(!r.formula.items.some(i => 'price' in i), 'no price in the result');
      for (const n of r.formula.nutrients) { if (n.min != null) assert.ok(n.v >= n.min * 0.998, `${r.label} ${n.k} ${n.v} >= ${n.min}`); if (n.max != null) assert.ok(n.v <= n.max * 1.002, `${r.label} ${n.k} ${n.v} <= ${n.max}`); }
    }
    assert.match(A.results[0].formula.standard, /Starter \(11–20 d\)/, 'Starter is not taken for Pre-starter');
    // V4.34: synthetic amino acids may move; sodium bicarbonate without a Library limit stays as sent; Na, Cl and DEB are checked
    const notes = A.results.map(r => r.summary.notes).join(' ');
    assert.ok(!/L-Meth|L-lysine|Threonine/.test(notes.replace(/Library limits:[^;]*/g, '')), 'amino acids are not kept as sent');
    assert.match(notes, /kept as sent: [^;]*Sodibicurb/); assert.match(notes, /Na, Cl and DEB checked/);
    // with a dose in the RM Matrix (here 0.5–3 kg/t = 0.05–0.3%) that range is used instead
    const AL = await page.evaluate(t => { const g = ing('f43'), keep = [g.doseMin, g.doseMax]; g.doseMin = 0.5; g.doseMax = 3;
      return upAuto({ level: 'L1', animal: 'Broiler', text: t }).then(A => { g.doseMin = keep[0]; g.doseMax = keep[1]; return A; }); }, csv);
    assert.ok(AL.ok, AL.reasons.join('; '));
    for (const r of AL.results) { assert.match(r.summary.notes, /Library limits: Sodibicurb \/ Soda 0\.05–0\.30% \(RM Matrix dose\)/);
      const sd = r.formula.items.find(i => i.key === 'f43'); assert.ok(!sd || (sd.pct >= 0.05 - 1e-6 && sd.pct <= 0.3 + 1e-6), JSON.stringify(sd)); }
    // an unknown ingredient, a column that does not add up and a missing stage go to review with the reasons
    const bad = ['Ingredient,Starter,Grower', 'Corn,52,55', 'Soybean meal,40,30', 'Unobtainium,8,8', 'DCP,0,1'].join('\n');
    const B = await page.evaluate(d => upAuto({ level: 'L1', animal: 'Broiler', file: { name: 'x.csv', data: d } }), Buffer.from(bad).toString('base64'));
    assert.strictEqual(B.detected, 2); assert.strictEqual(B.ok, false); assert.strictEqual(B.results.length, 0);
    assert.match(B.reasons.join(' | '), /Starter: not in your RM Matrix: Unobtainium.*Grower: amounts add up to 94/s);
    // pasted text, one formula, the stage from the form
    const T = await page.evaluate(() => upAuto({ level: 'L1', animal: 'Broiler', stage: 'Grower', text: 'Corn 55%\nSoybean meal 28%\nFull fat soya 8%\nDDGS 1.6%\nPalm oil 4%\nDCP 1.5%\nLimestone 1%\nSalt 0.3%\nSoda 0.1%\nDL-Methionine 0.25%\nLysine 0.2%\nThreonine 0.05%' }));
    assert.strictEqual(T.detected, 1); assert.strictEqual(T.ok, true, T.reasons.join('; ')); assert.match(T.results[0].formula.standard, /Grower/);
    // the optimizer's kinds: MCP and Lys filed as feed-mix items, and soda filed as an additive, are free to move; premixes and additives are kept
    assert.deepStrictEqual(await page.evaluate(() => [optKind({ cat: 'Feed mix items', sub: 'Minerals', name: 'MCP' }), optKind({ cat: 'Feed mix items', sub: 'Amino acids', name: 'Lys' }),
      optKind({ cat: 'Additives', name: 'Sodibicurb / Soda' }), optFixed({ cat: 'Additives', name: 'Lipidol Plus' }), optFixed({ cat: 'Feed mix items', sub: 'Additives', name: 'Endopower Plus' }),
      optFixed({ cat: 'Additives', name: 'Choline Chloride' }), optFixed({ cat: 'Feed mix items', sub: 'Minerals', name: 'MCP' }), optFixed({ premixId: 'p', cat: 'Feed mix (linked)', name: 'x' })]),
      ['Minerals', 'Amino acids', 'Minerals', true, true, true, false, true]);
    // live test (V4.23.1): a pasted 3-stage table with a "No." column, short names, the stage only in the headings
    const rowsP = [['Corn', 52, 55, 58], ['Soya', 32, 28, 24], ['Full fat soya', 8, 8, 8], ['DDGS', 1.35, 1.6, 2.33], ['Palm oil', 3, 4, 4.5], ['DCP', 1.7, 1.5, 1.4], ['Limestone', 1, 1, 0.9],
      ['Salt', 0.3, 0.3, 0.3], ['Soda', 0.1, 0.1, 0.1], ['DL-Methionine', 0.3, 0.25, 0.22], ['Lysine', 0.2, 0.2, 0.2], ['Threonine', 0.05, 0.05, 0.05]];
    const tab = ['No.\tIngredient\tStarter\tGrower\tFinisher', ...rowsP.map((r, i) => [i + 1, ...r].join('\t')), '\tTotal\t100\t100\t100'].join('\n');
    const spc = ['No. Ingredient Starter Grower Finisher', ...rowsP.map((r, i) => `${i + 1}. ${r[0]} ${r.slice(1).map(v => v + '%').join(' ')}`)].join('\n');
    const noHead = ['Sl\tIngredient\tStarter\tGrower\tFinisher', ...rowsP.map((r, i) => [i + 1, ...r].join('\t'))].join('\n').replace(/^Sl\t/, '\t');   // the serial column without a heading
    for (const [nm, t] of [['tabs', tab], ['spaces', spc], ['serial without heading', noHead]]) {
      const P = await page.evaluate(t => upAuto({ level: 'L1', animal: 'Broiler', stage: '', text: t }), t);
      assert.strictEqual(P.detected, 3, nm + ': the No. column is not a formula');
      assert.deepStrictEqual(P.reasons, [], nm);
      assert.deepStrictEqual(P.results.map(r => r.formula.standard.replace(/ \(.*$/, '')), ['BD std · Broiler Starter', 'BD std · Broiler Grower', 'BD std · Broiler Finisher'], nm + ': stage from the headings');
    }
    // names: Soya = soybean meal, Soya oil is not Soya Meal, a "Vitamin & Minerals Premix" finds the premix; an unpriced one is named
    await page.evaluate(() => { S.ingredients.push({ id: 'tPMX', name: 'Vitamin Mineral Premix', cat: 'Additives', price: 0, nut: {} }, { id: 'tSOIL', name: 'Soya Oil', cat: 'Oils & fats', price: 0, nut: { ME: 8800 } }); });
    assert.deepStrictEqual(await page.evaluate(() => ['Soya', 'Soya oil', 'Soybean oil', 'Vitamin & Minerals Premix', 'Premix', 'Palm oil', 'SBM'].map(n => (upMatchIng(n) || {}).name)),
      ['Soya Meal', 'Soya Oil', 'Soya Oil', 'Vitamin Mineral Premix', 'Vitamin Mineral Premix', 'Palm Oil', 'Soya Meal']);
    const O = await page.evaluate(() => upAuto({ level: 'L1', animal: 'Broiler', text: 'Ingredient\tGrower\nCorn\t55\nSoya\t28\nFull fat soya\t8\nSoya oil\t4\nDCP\t1.5\nLimestone\t1\nSalt\t0.3\nVitamin & Minerals Premix\t0.25\nDL-Methionine\t0.25\nLysine\t0.2\nDDGS\t1.45' }));
    assert.strictEqual(O.ok, false); assert.match(O.reasons.join(' '), /Grower: no price in your RM Matrix: Soya Oil$/, 'the premix needs no price (kept as sent); the oil does');
    assert.ok(O.pkg && O.pkg.kind === 'ps-review'); assert.strictEqual(O.pkg.formulas.length, 1);
    assert.strictEqual(O.pkg.formulas[0].standard.name.replace(/ \(.*$/, ''), 'BD std · Broiler Grower'); assert.ok(O.pkg.formulas[0].standard.vals.ME.min > 0);
    const so = O.pkg.formulas[0].rows.find(x => x.name === 'Soya oil'); assert.strictEqual(so.id, 'tSOIL'); assert.ok(Math.abs(so.pct - 4) < 0.01, 'as % of the formula');
    const pi = id => O.pkg.ingredients.find(g => g.id === id);
    assert.deepStrictEqual([pi('tPMX').fixed, pi('tSOIL').fixed, pi('tSOIL').price, pi('tSOIL').nut.ME], [true, false, 0, 8800]);
    assert.ok(O.pkg.ingredients.some(g => g.name === 'Maize' && g.price > 0 && g.nut.ME > 0));
    assert.ok(A.pkg && A.pkg.formulas.length === 3, 'V4.34: the package always goes with it; the server keeps it only when the request waits for review');
    // several items fit one name: the priced one wins (live test: "Sodium Bicarbonate" took the unpriced "Sodibicurb / Soda")
    const sb = await page.evaluate(() => { const keep = S.ingredients; S.ingredients = S.ingredients.filter(g => !/soda|bicarb|bicurb/i.test(g.name)); S.ingredients.push({ id: 'tSB0', name: 'Sodibicurb / Soda', cat: 'Additives', price: 0, nut: {} }, { id: 'tSB1', name: 'Sodium Bi carb', cat: 'Minerals', price: 60, nut: { Na: 27 } });
      const out = ['Sodium Bicarbonate', 'Sodium Bi carb', 'Soda bicarb', 'NaHCO3', 'Soda', 'Bicarbonate'].map(n => (upMatchIng(n) || {}).id);
      S.ingredients = keep; return out; });
    assert.deepStrictEqual(sb, ['tSB1', 'tSB1', 'tSB1', 'tSB1', 'tSB1', 'tSB1']);
    // V4.29 QA: an Excel file (a "No." column, 3 stages, a price column, a total row) is read, not only CSV and pasted text
    const X = await page.evaluate(d => upAuto({ level: 'L1', animal: 'Broiler', file: { name: 'ahmed_3stage.xlsx', data: d } }), fs.readFileSync(path.join(__dirname, 'fixtures', 'ahmed_3stage.xlsx')).toString('base64'));
    assert.deepStrictEqual([X.detected, X.ok, X.reasons], [3, true, []]);
    assert.deepStrictEqual(X.results.map(r => r.label), ['Starter', 'Grower', 'Finisher']);
    // V4.32 live case: a premix and soda filed under "Minerals" – the premix stays exactly as sent, nothing is left out
    const LV = await page.evaluate(() => { const keep = S.ingredients.slice();
      S.ingredients.push({ id: 'lvPMX', name: 'Vitamin & Minerals Premix', cat: 'Minerals', price: 600, nut: {} }, { id: 'lvSB', name: 'Sodium Bi carb', cat: 'Minerals', price: 60, nut: { Na: 27 } },
        { id: 'lvCC', name: 'Coccidiostat (Salinomycin)', cat: 'Minerals', price: 900, nut: {} }, { id: 'lvTB', name: 'Toxin binder', cat: 'Grains & meals', price: 150, nut: {} });
      const kinds = ['lvPMX', 'lvSB', 'lvCC', 'lvTB'].map(id => [optKind(ing(id)), optFixed(ing(id))]);
      return upAuto({ level: 'L1', animal: 'Broiler', text: 'Ingredient\tGrower\nCorn\t55\nSoya\t28\nFull fat soya\t8\nPalm oil\t4\nDDGS\t1.22\nDCP\t1.5\nLimestone\t1\nSalt\t0.3\nSodium Bicarbonate\t0.1\nVitamin & Minerals Premix\t0.23\nCoccidiostat (Salinomycin)\t0.05\nToxin binder\t0.1\nDL-Methionine\t0.25\nLysine\t0.2\nThreonine\t0.05' })
        .then(A => { S.ingredients = keep; return { A, kinds }; }); });
    assert.deepStrictEqual(LV.kinds, [['Additives', true], ['Minerals', false], ['Additives', true], ['Additives', true]]);
    assert.strictEqual(LV.A.ok, true, LV.A.reasons.join('; '));
    const it = LV.A.results[0].formula.items, pc = k => (it.find(i => i.key === k) || { pct: 0 }).pct;
    assert.deepStrictEqual([pc('lvPMX'), pc('lvCC'), pc('lvTB')], [0.23, 0.05, 0.1], 'premix, coccidiostat and binder exactly as sent');
    assert.ok(pc('lvSB') >= 0.05, 'soda may move but is not left out: ' + pc('lvSB'));
    assert.match(LV.A.results[0].summary.notes, /kept as sent: .*Vitamin & Minerals Premix 0\.23%/);
    assert.deepStrictEqual([LV.A.results[0].check.dropped, LV.A.results[0].check.moved], [0, 0]);
    // the administrator's weekly summary
    const wk = await page.evaluate(() => { const t = Date.now(); upL.list = { items: [{ at: t, status: 'Answered', handledBy: 'Auto' }, { at: t, status: 'Answered', handledBy: 'Auto' }, { at: t, status: 'Answered', handledBy: 'Claude draft' },
      { at: t, status: 'Answered', handledBy: 'Admin' }, { at: t, status: 'Needs review' }, { at: t - 9 * 864e5, status: 'Answered', handledBy: 'Auto' }] }; const h = upWeek(); upL.list = null; return h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); });
    assert.strictEqual(wk, 'Last 7 days 5 received Auto 2 (40%) Claude draft 1 Admin 1 Needs review 1');
    // consulting is never automatic
    const C = await page.evaluate(() => upAuto({ level: 'L3', text: 'Corn 60' }));
    assert.deepStrictEqual([C.ok, C.detected, C.reasons[0]], [false, 0, 'Technical Consulting is handled by the team']);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});

test('server: V4.34 reasons as short headlines; member decline reasons', () => {
  const { ctx } = server();
  const J = x => JSON.parse(JSON.stringify(x));
  const w = J(ctx.upWhy_('Needs review – Grower: not in your RM Matrix: Fish meal, Bone meal; Grower: no price in your RM Matrix: Soya Oil; Finisher: still outside the standard: Lys, Met; Starter: left out of the result: Vitamin & Minerals Premix; 2 of 3 formulas answered; the automatic review did not pass'));
  assert.deepStrictEqual(w.map(x => x.c), ['Ingredient not in your list', 'Missing price', 'Below standard', 'Ingredient dropped (premix/additive)']);
  assert.deepStrictEqual(w[0].items, ['Fish meal', 'Bone meal']); assert.deepStrictEqual(w[1].items, ['Soya Oil']); assert.deepStrictEqual(w[3].items, ['Vitamin & Minerals Premix']);
  assert.ok(w[2].d[0].includes('Lys, Met'), 'technical details kept for the team');
  assert.deepStrictEqual(J(ctx.upWhy_('Needs review – 2 of 3 formulas answered')).map(x => x.c), ['Formula count mismatch']);
  assert.deepStrictEqual(J(ctx.upWhy_('Needs review – Technical Consulting is handled by the team')).map(x => x.c), ['Consulting – manual']);
  assert.deepStrictEqual(J(ctx.upWhy_('Needs review – automatic publishing is switched off (PS_AUTO_PUBLISH = off)')).map(x => x.c), ['Auto-publish off']);
  assert.deepStrictEqual(J(ctx.upWhy_('Needs review – The file could not be read: bad zip')).map(x => x.c), ['File unreadable']);
  assert.deepStrictEqual(J(ctx.upWhy_('Grower: Premix must stay at 0.23% (sent); no price: Soya Oil')).map(x => [x.c, x.items]), [['Ingredient dropped (premix/additive)', ['Premix']], ['Missing price', ['Soya Oil']]]);
  assert.deepStrictEqual(J(ctx.upWhy_('Published (3 of 3 formulas)')), []);
  assert.deepStrictEqual(J(ctx.upWhy_('Needs review – Grower: DEB (Na+K−Cl) 220 → 180 mEq/kg; Starter: Soda below 0.05% (Library limit)')).map(x => x.c), ['Salt balance (Na/Cl/DEB)', 'Outside Library limit']);
  assert.deepStrictEqual(J(ctx.upDecWhy_('[{"c":"Too expensive","n":"x"},{"c":"Hack","n":"y"},null]', 3)), [{ c: 'Too expensive', n: 'x' }, null, null]);
});

test('server: V4.38 the uploaded formula for older answers comes from the review package', () => {
  const { ctx, files } = server();
  const J = x => JSON.parse(JSON.stringify(x));
  const pk = 'PKG1'; files[pk] = { obj: { formulas: [{ label: 'Grower', rows: [{ name: 'Corn', pct: 55, id: 'f7' }, { name: 'Premix', pct: 0.25, id: 'p1' }, { name: 'Unknown', pct: 0, id: null }] }] } };
  const row = []; row[22] = pk;
  const res = [{ label: 'Grower', formula: { items: [] } }, { label: 'Finisher', formula: { items: [] }, sent: [{ key: 'f7', name: 'Corn', pct: 60 }] }];
  ctx.upFillSent_(res, row);
  assert.deepStrictEqual(J(res.map(r => [r.sentFrom, r.sent])), [['package', [{ key: 'f7', name: 'Corn', pct: 55 }, { key: 'p1', name: 'Premix', pct: 0.25 }]], ['answer', [{ key: 'f7', name: 'Corn', pct: 60 }]]]);
  const none = [{ label: 'Starter', formula: { items: [] } }]; ctx.upFillSent_(none, []);
  assert.deepStrictEqual(J(none.map(r => [r.sentFrom, r.sent])), [['', []]]);
});

test('server: V4.40 default values for an ingredient not in the RM Matrix – lab average, then Feedtables; never the whole table', () => {
  const { ctx } = server();
  // made-up test values, not the company table
  vm.runInContext(`var PS_LAB_AVG = [{ name: '3_ GR YEL CORN-(US)', CP: 7.5, EE: 3.5, CF: 2, Ca: 0.02, P: 0.2 }, { name: '50_ DCP', CP: 0, EE: 0, Ca: 20, P: 17 }];`, ctx);
  const sheet = [['Feed name', 'ID', 'AMEn broiler mean', 'CP mean', 'Ca mean', 'Total P mean', 'AvP (calculated: total P - phytate P) % mean', 'Na mean', 'Lys mean', 'SID Lys mean', 'Met mean', 'Met+Cys mean'],
    ['Monocalcium phosphate', '12395', '', '', 16.7, 22.4, 22.4, 0.072, '', '', '', ''],
    ['Maize', '1', 13.6, 8.1, 0.05, 0.25, 0.07, 0.01, 0.25, 0.21, 0.17, 0.36]];
  ctx.refFeedtables_ = () => ctx.refParse_(sheet, [], 'feedtables_reference_2026-12-18');
  const r = JSON.parse(JSON.stringify(ctx.psRefDefaults('admin', { names: ['MCP', 'Maize', 'Unobtainium'] })));
  const rm = JSON.parse(JSON.stringify(ctx.psRefDefaults('s', { names: ['MCP', 'Maize'] })));
  assert.deepStrictEqual(rm.items.map(i => [i.src, i.refName, i.nut.Ca]), [['Internal data – recommended default values', '', 16.7], ['Internal data – recommended default values', '', 0.02]], 'members never see which table');
  const [mcp, mz, un] = r.items;
  assert.deepStrictEqual([mcp.nut.Ca, mcp.nut.AvP, mcp.nut.Na, mcp.mineral, mcp.missing], [16.7, 22.4, 0.072, true, []]);
  assert.match(mcp.src, /Feedtables \(INRAE-CIRAD-AFZ\): Monocalcium phosphate/);
  assert.deepStrictEqual([mz.nut.CP, mz.nut.Ca, mz.nut.ME, mz.nut.Lys, mz.nut.MC], [7.5, 0.02, 3250, 0.25, 0.36], 'lab first (CP, Ca), Feedtables for ME and amino acids');
  assert.match(mz.src, /Company lab average \(GR YEL CORN-\(US\)\); Feedtables/);
  assert.deepStrictEqual([un.found, un.missing], [false, ['ME', 'CP', 'Lys', 'Met']]);
  assert.ok(JSON.stringify(r).length < 2000 && !/DCP|Monocalcium.*Maize.*Monocalcium/.test(JSON.stringify(r.items.map(i => i.nut))), 'only the rows asked for');
  // no Feedtables file: lab values only, and a clear note
  ctx.refFeedtables_ = () => ({ error: 'folder "Reference" not found in PathwaySolution_V4_members' });
  const r2 = JSON.parse(JSON.stringify(ctx.psRefDefaults('admin', { names: ['DCP', 'MCP'] })));
  assert.strictEqual(ctx.psRefDefaults('s', { names: ['DCP'] }).note, '', 'the missing-file note is for the team only');
  assert.match(r2.note, /Feedtables reference not found: folder "Reference"/);
  assert.deepStrictEqual([r2.items[0].nut.Ca, r2.items[0].missing, r2.items[1].found], [20, ['AvP', 'Na'], false]);
});
