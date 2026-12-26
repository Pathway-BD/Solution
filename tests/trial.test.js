/*
 * V4.45: 7-day trial accounts (Code.gs) and the 90-day archive of answered AI Review requests (Board.gs),
 * run against the real server code with in-memory Drive, Sheets and Properties. Prices here are made up.
 * Run: node --test tests/trial.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const signed = buf => Array.from(buf).map(b => (b > 127 ? b - 256 : b));
const DAY = 864e5;

function sheet(head) {
  const rows = head ? [head.slice()] : [];
  const sh = {
    rows,
    appendRow: r => { rows.push(r.slice()); },
    getLastRow: () => rows.length,
    getLastColumn: () => Math.max(...rows.map(r => r.length)),
    deleteRow: i => { rows.splice(i - 1, 1); },
    setFrozenRows() {},
    getRange: (row, col, nr = 1, nc = 1) => {
      const rg = {
        getValues: () => Array.from({ length: nr }, (_, k) => Array.from({ length: nc }, (_, j) => { const r = rows[row - 1 + k] || []; const v = r[col - 1 + j]; return v === undefined ? '' : v; })),
        setValues: v => { v.forEach((line, k) => { const r = rows[row - 1 + k] || (rows[row - 1 + k] = []); line.forEach((x, j) => { r[col - 1 + j] = typeof x === 'string' ? x.replace(/^'/, '') : x; }); }); return rg; },
        setFontWeight: () => rg, setBackground: () => rg,
      };
      return rg;
    },
  };
  return sh;
}

function server() {
  const SRC = ['Code.gs', 'Board.gs', 'BdDefaults.gs'].map(f => fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8')).join('\n');
  const props = {}, mails = [], folders = {}, files = {};
  let seq = 0;
  const mkFile = (name, text, parent) => {
    const f = { id: 'file' + (++seq), name, text: String(text), parent, upd: seq,
      getId: () => f.id, getName: () => f.name, isTrashed: () => false, getLastUpdated: () => new Date(f.upd), getSize: () => f.text.length,
      getBlob: () => ({ getDataAsString: () => f.text }), setContent: t => { f.text = t; f.upd = ++seq; return f; }, setDescription: d => { f.desc = d; return f; }, getDescription: () => f.desc || '', setName: n => { f.name = n; return f; },
      getParents: () => iter([folders[f.parent]]),
      moveTo: dest => { folders[f.parent].files = folders[f.parent].files.filter(x => x !== f); dest.files.push(f); f.parent = dest.id; return f; } };
    files[f.id] = f; return f;
  };
  const iter = list => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
  const mkFolder = name => {
    const d = { id: 'dir' + (++seq), name, files: [], subs: [],
      getId: () => d.id, getName: () => d.name,
      createFolder: n => { const s = mkFolder(n); d.subs.push(s); return s; },
      createFile: (n, t) => { const f = mkFile(n, t && t.text != null ? t.text : t, d.id); d.files.push(f); return f; },
      getFiles: () => iter(d.files), getFoldersByName: n => iter(d.subs.filter(s => s.name === n)) };
    folders[d.id] = d; return d;
  };
  const root = mkFolder('PathwaySolution_V4_members');
  props.rootId = root.id;
  const uploads = sheet(null), book = { sheets: {} };
  const ctx = {
    console, Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); },
      getProperties: () => Object.assign({}, props), deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => signed(crypto.createHash(alg).update(String(s)).digest()),
      computeHmacSha256Signature: (t, k) => signed(crypto.createHmac('sha256', k).update(t).digest()),
      getUuid: () => crypto.randomUUID(),
      base64EncodeWebSafe: s => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: s => signed(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
      newBlob: (d, type, name) => ({ type, name, size: d ? d.length : 0, text: typeof d === 'string' ? d : '', getDataAsString: () => Buffer.from(d.map(b => b & 255)).toString() }),
      formatDate: d => d.toISOString().slice(0, 7), sleep() {},
    },
    MailApp: { sendEmail(m) { mails.push(m); } },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }), getScriptTimeZone: () => 'Asia/Dhaka' },
    DriveApp: { getFolderById: id => { if (!folders[id]) throw new Error('no folder ' + id); return folders[id]; }, getFileById: id => { if (!files[id]) throw new Error('no file ' + id); return files[id]; } },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyDays: () => ({ atHour: () => ({ create() {} }) }) }) }) },
  };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  // the uploads book: "Uploads" plus the archive sheet made on first use
  ctx.upBook_ = () => ({ getSheetByName: n => book.sheets[n] || null, insertSheet: n => (book.sheets[n] = sheet(null)) });
  uploads.rows.length = 0; uploads.rows.push(vm.runInContext('UP_HEAD', ctx).slice()); book.sheets.Uploads = uploads;
  ctx.upSheet_ = () => uploads;
  // made-up starting data: master 0000 and a test account with its own prices
  const env = (ings, fs) => JSON.stringify({ app: 'PathwaySolution', schema: 2, data: { ingredients: ings, formulas: fs || [], standards: [], archive: [], settings: {} } });
  const addMember = (no, name, ings, fs) => { const d = root.createFolder(no + ' - ' + name); d.createFile('data.json', env(ings, fs));
    props['m:' + no.toLowerCase()] = JSON.stringify({ no, name, active: true, folderId: d.id, created: 1 }); return d; };
  addMember('0000', 'Master data', [
    { id: 'MZ', name: 'Maize', cat: 'Grains & meals', price: 30, nut: { CP: 7 } },
    { id: 'SBM', name: 'Soya Meal', cat: 'Grains & meals', price: 60, nut: { CP: 46 } },
    { id: 'LIP', name: 'Lipidol Plus', cat: 'Additives', price: 900, nut: {} },
    { id: 'XEN', name: 'Other Brand Enzyme', cat: 'Enzymes', price: 500, nut: {} },
    { id: 'EP1', name: 'Endopower Plus', cat: 'Enzymes', price: 0, nut: {} }, { id: 'EP2', name: 'Edopower Plus', cat: 'Enzymes', price: 0, nut: {} },
    { id: 'YU', name: 'Yeamuneup', cat: 'Additives', price: 0, nut: {} }, { id: 'LIP2', name: 'Lipidol plus ', cat: 'Additives', price: 0, nut: {} },
    { id: 'CHO', name: 'Choline Chloride 60%', cat: 'Additives', price: 0, nut: {} },
    { id: 'SBC', name: 'Sodium Bi carb', cat: 'Minerals', price: 0, nut: { Na: 27 } }],
    [{ id: 'W1', name: 'Layer (working)', items: [{ ing: 'MZ', pct: 60 }, { ing: 'EP2', pct: 0.05 }] }]);
  addMember('ahmed-test', 'Ahmed test', [
    { id: 'MZ', name: 'Maize', cat: 'Grains & meals', price: 40, nut: {} },
    { id: 'SBM', name: 'Soya Meal', cat: 'Grains & meals', price: 70, nut: {} },
    { id: 'CHO', name: 'Choline Chloride 60%', cat: 'Additives', price: 250, nut: {} },
    { id: 'SBC', name: 'Sodium Bi carb', cat: 'Minerals', price: 120, nut: {} }]);
  props.admin = JSON.stringify(Object.assign(ctx.hashPw_('admin-pass', 1), {}));
  return { ctx, props, mails, root, folders, files, uploads, book };
}
const dataOf = (S, no) => { const m = S.ctx.memberByNo_(no), f = S.ctx.newestJson_(S.folders[m.folderId]); return JSON.parse(f.text).data; };

test('Trial account: made by the administrator with indicative prices, our additives only, 7 days from the first sign-in', { timeout: 60000 }, () => {
  const S = server(), C = S.ctx;
  const adm = C.psLogin('admin', 'admin-pass').token;
  const r = C.psAdminTrial({ token: adm }, { op: 'create', name: 'Rahim Feeds', email: 'r@example.com' });
  assert.match(r.no, /^TR\d{4}$/); assert.ok(r.password && r.password.length >= 8); assert.strictEqual(r.trial, true);
  const row = r.members.find(m => m.no === r.no);
  assert.ok(row.trial && row.trial.start === 0 && row.trial.left === 7 && row.trial.max === 3, JSON.stringify(row.trial));
  assert.strictEqual(S.mails.length, 0, 'nothing is mailed');
  const d = dataOf(S, r.no), g = n => d.ingredients.find(x => x.name === n);
  // prices come from the test account (40, 70), moved 5–10 % – never shown as they are
  [['Maize', 40], ['Soya Meal', 70]].forEach(([n, base]) => { const dv = Math.abs(g(n).price / base - 1); assert.ok(dv >= 0.0499 && dv <= 0.1001, n + ' ' + g(n).price); });
  assert.strictEqual(g('Lipidol Plus').price, 0, 'our additive stays, no price');
  assert.ok(!g('Other Brand Enzyme'), 'other brands are not given to a trial');
  assert.ok(d.formulas.length > 0, 'Bangladesh default formulas are there');
  assert.ok(d.formulas.every(f => /^BD_/.test(f.id)), 'only the Bangladesh default formulas: ' + d.formulas.map(f => f.name).join(', '));
  // one clean entry per Pathway product, no misspelled copies; choline is a raw material with a test-based price
  const adds = d.ingredients.filter(x => ['Additives', 'Enzymes'].includes(x.cat)).map(x => x.name);
  assert.strictEqual(new Set(adds).size, adds.length, 'no duplicates: ' + adds.join(', '));
  assert.ok(!adds.some(n => /edopower|yeamuneup|choline/i.test(n)), adds.join(', '));
  assert.ok(adds.includes('Endopower Plus') && adds.includes('Yeamune-Up') && adds.includes('Lipidol Plus'));
  // one sodium bicarbonate: the one the default formulas use, with a clear name and a test-based price; formulas point to it
  const soda = d.ingredients.filter(x => /sodibicurb|soda|bi\s*carb|bicarbonate/i.test(x.name));
  assert.strictEqual(soda.length, 1, soda.map(x => x.name).join(', '));
  assert.ok(soda[0].name === 'Sodium Bicarbonate (Soda)' && soda[0].cat === 'Minerals' && Math.abs(soda[0].price / 120 - 1) >= 0.0499, JSON.stringify(soda[0]));
  const ids = new Set(d.ingredients.map(x => x.id));
  assert.ok(d.formulas.every(f => (f.items || []).every(it => ids.has(it.ing))), 'every formula item points to an ingredient that exists');
  assert.ok(d.formulas.some(f => (f.items || []).some(it => it.ing === soda[0].id)), 'the default formulas use the one soda');
  const ch = g('Choline Chloride'); assert.ok(ch && ch.cat === 'Minerals' && Math.abs(ch.price / 250 - 1) >= 0.0499, JSON.stringify(ch));
  assert.ok(r.seed && r.seed.priced >= 3 && Array.isArray(r.seed.noPrice) && r.seed.noPrice.length === r.seed.total - r.seed.priced);
  // re-seed: starts the data again, keeps the old file as a backup
  const tok = { token: adm };
  const dir = S.folders[C.memberByNo_(r.no).folderId];
  const rs = C.psAdminTrial(tok, { op: 'reseed', no: r.no });
  assert.strictEqual(rs.reseeded, r.no); assert.ok(dir.subs.find(x => x.name === 'Backups').files.some(f => /\.bak$/.test(f.name)));
  assert.ok(dataOf(S, r.no).formulas.every(f => /^BD_/.test(f.id)));
  // first sign-in starts the clock
  const L = C.psLogin(r.no, r.password);
  assert.ok(L.member.trial && L.member.trial.left === 7 && L.member.trial.start > 0);
  assert.strictEqual(C.psAccount({ token: L.token, no: r.no }).trial.left, 7);
});

test('Trial account: AI Review limit, the end, "Request full account", extend and make full member', { timeout: 60000 }, () => {
  const S = server(), C = S.ctx;
  const adm = { token: C.psLogin('admin', 'admin-pass').token };
  const r = C.psAdminTrial(adm, { op: 'create', name: 'Karim Agro' });
  const tok = { token: C.psLogin(r.no, r.password).token, no: r.no };
  for (let i = 0; i < 3; i++) C.psUploadSend(tok, { level: 'L1', text: 'Maize 60\nSoya Meal 40', auto: null });
  assert.throws(() => C.psUploadSend(tok, { level: 'L1', text: 'Maize 60\nSoya Meal 40', auto: null }), /trial account can send 3/i);
  assert.strictEqual(C.psAdminList(adm).find(m => m.no === r.no).trial.uploads, 3);
  // the admin sees trial requests marked, so the weekly numbers leave them out
  assert.ok(C.psUploadList(adm).items.every(x => x.memberNo !== r.no || x.trial === true));
  // 8 days later: no sign-in, no old session either
  const m = C.memberByNo_(r.no); m.trial.start = Date.now() - 8 * DAY; C.putMember_(m);
  assert.throws(() => C.psLogin(r.no, r.password), /trial has ended/i);
  assert.throws(() => C.psUploadList(tok), /trial has ended/i);
  assert.throws(() => C.psTrialRequest(r.no, 'wrong-password'), /Wrong member number or password/);
  const q = C.psTrialRequest(r.no, r.password);
  assert.ok(q.ok && !q.again); assert.match(S.mails.at(-1).subject, /^\[PS Trial\] Full account request: TR\d{4}/);
  assert.ok(C.psTrialRequest(r.no, r.password).again, 'one mail a day at most');
  assert.ok(C.psAdminList(adm).find(x => x.no === r.no).trial.requested > 0);
  // extend an ended trial: 7 new days from today
  C.psAdminTrial(adm, { op: 'extend', no: r.no, days: 7 });
  assert.strictEqual(C.psLogin(r.no, r.password).member.trial.left, 7);
  // full member: trial gone, data kept
  const before = dataOf(S, r.no).ingredients.length;
  C.psAdminTrial(adm, { op: 'convert', no: r.no });
  const L = C.psLogin(r.no, r.password);
  assert.strictEqual(L.member.trial, null); assert.strictEqual(dataOf(S, r.no).ingredients.length, before);
  C.psUploadSend({ token: L.token, no: r.no }, { level: 'L1', text: 'Maize 60\nSoya Meal 40', auto: null });   // no trial limit any more
});

test('Daily job: ended trials are archived after 30 days (never deleted); answered requests over 90 days go to the archive', { timeout: 60000 }, () => {
  const S = server(), C = S.ctx, now = Date.now();
  const adm = { token: C.psLogin('admin', 'admin-pass').token };
  const a = C.psAdminTrial(adm, { op: 'create', name: 'Old Trial' }), b = C.psAdminTrial(adm, { op: 'create', name: 'Recent Trial' });
  [[a.no, 40], [b.no, 10]].forEach(([no, ago]) => { const m = C.memberByNo_(no); m.trial.start = now - ago * DAY; C.putMember_(m); });
  // requests of member ahmed-test: answered 100 days ago (with its files), in review 200 days ago, answered 10 days ago, received 120 days ago
  const dir = C.boardFolder_('ahmed-test');
  const res = dir.createFile('AI review U1.json', JSON.stringify({ v: 2, results: [] })), pkg = dir.createFile('AI review U1 package.json', '{}'), up = dir.createFile('upload', 'Maize 60');
  const W = vm.runInContext('UP_HEAD.length', C), row = (id, ago, st, res1) => { const r = Array(W).fill(''); r[0] = new Date(now - ago * DAY); r[1] = id; r[2] = 'ahmed-test'; r[3] = 'Ahmed test'; r[5] = 'L1'; r[6] = 'f.txt'; r[9] = st; if (res1) { r[12] = res.getId(); r[18] = 1; r[22] = pkg.getId(); r[26] = up.getId(); r[10] = '- answer'; } return r; };
  [row('U1', 100, 'Answered', true), row('U2', 200, 'Needs review'), row('U3', 10, 'Answered'), row('U4', 120, 'Received')].forEach(r => S.uploads.rows.push(r));
  const out = C.psDailyJobs();
  assert.strictEqual(out.trials, 1, 'only the trial that ended over 30 days ago');
  const A = C.memberByNo_(a.no), B = C.memberByNo_(b.no);
  assert.ok(A.archived && A.active === false && A.trial.autoArchived, 'paused and archived'); assert.ok(S.folders[A.folderId], 'its data is kept');
  assert.ok(!B.archived);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(out.archived)), { moved: 1, files: 3 });
  assert.deepStrictEqual(S.uploads.rows.slice(1).map(r => r[1]), ['U2', 'U3', 'U4'], 'Needs review and Received stay, however old');
  const arch = S.book.sheets.Uploads_archive;
  assert.ok(arch && arch.rows.length === 2 && arch.rows[1][1] === 'U1' && arch.rows[1][2] === 'ahmed-test');
  const af = S.root.subs.find(x => x.name === 'archive');
  assert.ok(af && af.files.length === 3, 'its Drive files moved to the archive folder');
  // the member still sees it, marked archived, and can open the answer
  const mt = { token: null, no: 'ahmed-test' };
  const m = C.memberByNo_('ahmed-test'); m.pw = C.hashPw_('ahmed-pass', 1); C.putMember_(m);
  mt.token = C.psLogin('ahmed-test', 'ahmed-pass').token;
  const L = C.psUploadList(mt).items;
  assert.deepStrictEqual(L.map(x => x.id).sort(), ['U1', 'U2', 'U3', 'U4']);
  assert.strictEqual(L.find(x => x.id === 'U1').archived, true);
  const g = C.psUploadGet(mt, 'U1'); assert.ok(g.archived && g.hasFormula);
  // the ended trial can extend again: the administrator restores it
  C.psAdminTrial(adm, { op: 'extend', no: a.no, days: 7 });
  const A2 = C.memberByNo_(a.no); assert.ok(!A2.archived && A2.active && !A2.trial.autoArchived);
  // a second run moves nothing
  assert.strictEqual(C.psDailyJobs().archived.moved, 0);
});

test('Default values: plain "Soya" / "Soybean meal" is the regular meal, not the oil-rich or full-fat one', () => {
  const S = server(), C = S.ctx;
  const rows = ['Soybean meal, oil 5-20%', 'Soybean meal, oil < 5%, crude protein 46%', 'Soybean, full fat, extruded', 'Soybean hulls'].map(n => ({ name: n, id: n }));
  const al = vm.runInContext('REF_ALIAS', C);
  assert.strictEqual(C.refFind_(rows, al.soya).name, 'Soybean meal, oil < 5%, crude protein 46%');
  assert.strictEqual(C.refFind_(rows, al['soybean meal']).name, 'Soybean meal, oil < 5%, crude protein 46%');
  assert.strictEqual(C.refFind_(rows, al['full fat soya']).name, 'Soybean, full fat, extruded');
});

test('Try free for 7 days: a visitor makes a trial account; name, company and email required; one per email; the admin gets a mail', { timeout: 60000 }, () => {
  const S = server(), C = S.ctx;
  assert.throws(() => C.psTrialSignup({ name: 'Rahim', company: '', email: 'rahim@example.com' }), /company or farm/);
  assert.throws(() => C.psTrialSignup({ name: 'Rahim', company: 'Rahim Feeds', email: 'not-an-email' }), /valid email/);
  assert.throws(() => C.psTrialSignup({ name: 'Rahim', company: 'Rahim Feeds', email: 'r@example.com', website: 'x' }), /try again/i);
  const r = C.psTrialSignup({ name: 'Rahim Uddin', company: 'Rahim Feeds', email: 'Rahim@Example.com' });
  assert.match(r.no, /^TR\d{4}$/); assert.ok(r.password.length >= 8); assert.strictEqual(r.days, 7); assert.strictEqual(r.uploads, 3);
  const m = C.memberByNo_(r.no);
  assert.ok(m.trial && m.trial.self && m.trial.company === 'Rahim Feeds' && m.email === 'rahim@example.com');
  assert.ok(dataOf(S, r.no).formulas.every(f => /^BD_/.test(f.id)), 'same trial data as one made by the administrator');
  const mail = S.mails.at(-1);
  assert.match(mail.subject, /^\[PS Trial\] New self-serve trial: TR\d{4} Rahim Feeds/); assert.ok(!mail.body.includes(r.password), 'the password is never mailed');
  assert.throws(() => C.psTrialSignup({ name: 'Rahim again', company: 'Other', email: 'rahim@example.com' }), /already made with this email/);
  const L = C.psLogin(r.no, r.password); assert.strictEqual(L.member.trial.left, 7);
});

test('Re-seed: a browser that still holds the old data file gets the new data (TR1114: old file opened again)', { timeout: 60000 }, () => {
  const S = server(), C = S.ctx;
  const adm = C.psLogin('admin', 'admin-pass').token;
  const r = C.psAdminTrial({ token: adm }, { op: 'create', name: 'Stale Browser' });
  const dir = S.folders[C.memberByNo_(r.no).folderId], sess = { token: adm, no: r.no };
  // the state before the fix: the open data file has extra working formulas, and an earlier re-seed left a .bak in the folder
  const cur = C.newestJson_(dir), env = JSON.parse(cur.text);
  env.data.formulas.push({ id: 'W1', name: 'Layer (working)', items: [] }, { id: 'W2', name: 'Deshi Meat', items: [] });
  cur.setContent(JSON.stringify(env));
  const oldBak = dir.createFile('data.before-reseed-1.bak', JSON.stringify(env));
  const oldId = cur.getId();
  // the page opens the file it had open last: before re-seed that is the old file
  assert.strictEqual(C.psOpen(sess, { id: oldId, token: 'x' }).file.id, oldId);
  // a .bak file is never opened, even by its id
  assert.notStrictEqual(C.psOpen(sess, { id: oldBak.getId(), token: 'x' }).file.id, oldBak.getId());
  C.psAdminTrial({ token: adm }, { op: 'reseed', no: r.no });
  const o = C.psOpen(sess, { id: oldId, token: 'x' });
  assert.notStrictEqual(o.file.id, oldId, 'the old file is not opened any more');
  const d = JSON.parse(o.text).data;
  assert.ok(d.formulas.length === 9 && d.formulas.every(f => /^BD_/.test(f.id)), d.formulas.map(f => f.name).join(', '));
  assert.ok(!d.ingredients.some(g => ['Additives', 'Enzymes'].includes(g.cat) && /choline|soda|bicarb|edopower|yeamuneup/i.test(g.name)));
  // only one data file is left in the folder; the old ones are kept in Backups
  assert.deepStrictEqual(dir.files.map(f => f.name), ['data.json']);
  const bk = dir.subs.find(x => x.name === 'Backups'); assert.ok(bk && bk.files.length === 2);
  // saving the old data back to the old file is refused (no silent overwrite of the new data)
  assert.throws(() => C.psSave(sess, { id: oldId, baseToken: 'x', force: true, text: JSON.stringify({ app: 'PathwaySolution', data: env.data }) }), /File not found|replaced/);
});

test('Default values: "Sodibicurb / Soda" and other soda names find sodium bicarbonate (Na 27.37 %)', () => {
  const S = server(), C = S.ctx;
  ['Sodibicurb / Soda', 'Sodium Bi carb', 'Sodium Bicarbonate (Soda)', 'Soda', 'sodi bicarb', 'NaHCO3'].forEach(n => assert.strictEqual(C.refAlias_(n), 'sodium bicarbonate', n));
  assert.strictEqual(C.refAlias_('Soya meal 46%'), 'soybean meal');
  C.refLab_ = () => ({}); C.refFeedtables_ = () => ({ rows: [] });
  const adm = C.psLogin('admin', 'admin-pass').token;
  const r = C.psRefDefaults({ token: adm }, { names: ['Sodibicurb / Soda', 'Salt'] });
  const [soda, salt] = r.items;
  assert.ok(soda.found && soda.nut.Na === 27.37 && soda.mineral && soda.missing.length === 0, JSON.stringify(soda));
  assert.ok(salt.found && salt.nut.Na === 39.34 && salt.nut.Cl === 60.66, JSON.stringify(salt));
});

test('V4.53 profile icons: every new or old member gets a random icon + colour, different from the others; members can change it; the board shows it', () => {
  const S = server(), C = S.ctx;
  const adm = C.psLogin('admin', 'admin-pass').token;
  const ok = v => /^\d+\.\d+$/.test(v) && C.avOk_(v);
  // a new trial account has one at once
  const t = C.psAdminTrial({ token: adm }, { op: 'create', name: 'Icon Feeds' });
  const tv = C.memberByNo_(t.no).av; assert.ok(ok(tv), 'trial icon ' + tv);
  // many members: all different, and different icons while there are icons left
  const avs = [];
  for (let i = 0; i < 30; i++) { const m = { no: 'X' + (100 + i), name: 'M' + i, active: true }; C.putMember_(m); avs.push(m.av); }
  assert.strictEqual(new Set(avs).size, 30, 'no two members share icon + colour');
  assert.strictEqual(new Set(avs.map(v => v.split('.')[0])).size, 30, 'and each has its own icon while icons are left');
  assert.strictEqual(C.memberByNo_('0000').av, undefined, 'the master data has none');
  // an old member without one gets it when signing in
  const old = C.memberByNo_(t.no); delete old.av; S.props['m:' + t.no.toLowerCase()] = JSON.stringify(old);
  const pw = C.psAdminResetPw({ token: adm }, { no: t.no }).password;
  const L = C.psLogin(t.no, pw); assert.ok(ok(L.member.av), 'sign-in gives one: ' + JSON.stringify(L.member));
  // the member changes it; nonsense is refused; the admin keeps the Pathway mark
  const me = { no: t.no, token: L.token };
  assert.strictEqual(C.psSetAvatar(me, { av: '3.7' }).av, '3.7');
  assert.strictEqual(C.memberByNo_(t.no).av, '3.7'); assert.strictEqual(C.psAccount(me).av, '3.7');
  // the mushroom (58) is retired: refused, and a member who has it gets a new one at sign-in
  assert.throws(() => C.psSetAvatar(me, { av: '58.3' }), /Pick an icon/);
  const mu = C.memberByNo_(t.no); mu.av = '58.3'; S.props['m:' + t.no.toLowerCase()] = JSON.stringify(mu);
  const L2 = C.psLogin(t.no, pw); assert.ok(ok(L2.member.av) && !/^58\./.test(L2.member.av), L2.member.av);
  for (let i = 0; i < 400; i++) assert.ok(!/^(7|22|25|33|34|43|58|61|62|74)\./.test(C.avPick_({})), 'retired icons are never given');
  assert.strictEqual(C.psSetAvatar(me, { av: '84.2' }).av, '84.2', 'new icons (fish) can be picked'); assert.throws(() => C.psSetAvatar(me, { av: '85.0' }), /Pick an icon/);
  ['7.1', '25.0', '74.19'].forEach(v => assert.throws(() => C.psSetAvatar(me, { av: v }), /Pick an icon/));
  C.psSetAvatar(me, { av: '3.7' });
  ['', '999.1', '1.99', 'x', '<b>'].forEach(v => assert.throws(() => C.psSetAvatar(me, { av: v }), /Pick an icon/));
  assert.throws(() => C.psSetAvatar({ token: adm }, { av: '1.1' }), /administrator/);
  // the board: post, comment and list carry the author's icon; an author without one gets one
  const posts = [['P1', 'free', 'Hello', 'text', t.no, 'Icon Feeds', new Date(), new Date(), false, false, 'public', '']];
  const comments = [['C1', 'P1', 'hi', 'admin', 'Administrator', new Date(), false, ''], ['C2', 'P1', 'yo', 'X100', 'M0', new Date(), false, '']];
  const shs = { Posts: posts, Comments: comments, Revisions: [] };
  const mk = rows => ({ getDataRange: () => ({ getValues: () => [['h'], ...rows] }), getLastRow: () => rows.length + 1, getLastColumn: () => 12,
    getRange: () => ({ getValues: () => rows }) });
  C.boardBook_ = () => ({ getSheetByName: n => mk(shs[n] || []) });
  const x0 = C.memberByNo_('X100'); delete x0.av; S.props['m:x100'] = JSON.stringify(x0);
  const lst = C.psBoardList(me, { board: 'free' });
  assert.strictEqual(lst.items[0].av, '3.7');
  const g = C.psBoardGet(me, 'P1');
  assert.strictEqual(g.av, '3.7'); assert.strictEqual(g.comments[0].av, 'admin'); assert.ok(ok(g.comments[1].av), 'the old author got one');
  assert.strictEqual(C.memberByNo_('X100').av, g.comments[1].av, 'and it is kept');
});
