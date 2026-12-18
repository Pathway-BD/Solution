/*
 * Tests for the Apps Script server (server/Code.gs + Board.gs + BdDefaults.gs), run in Node with mocked Google services.
 * Run: node --test tests/server.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const SRC = ['Code.gs', 'Board.gs', 'BdDefaults.gs'].map(f => fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8')).join('\n');

function makeServer(opts) {
  opts = opts || {};
  const props = {}, cache = {}, mails = [], rows = [];
  const ctx = {
    console,
    Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: k => { delete props[k]; },
      getProperties: () => Object.assign({}, props) }) },
    CacheService: { getScriptCache: () => ({
      get: k => (k in cache ? cache[k] : null),
      put: (k, v) => { cache[k] = String(v); },
      remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, f) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).formatToParts(d).map(x => [x.type, x.value])); if (f !== 'yyyy-MM') throw new Error('format ' + f); return p.year + '-' + p.month; },
      sleep() {},
      DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => Array.from(crypto.createHash(alg).update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', String(k)).update(String(v), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      base64EncodeWebSafe: v => Buffer.from(String(v), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: v => Array.from(Buffer.from(String(v).replace(/-/g, '+').replace(/_/g, '/'), 'base64')).map(b => (b > 127 ? b - 256 : b)),
      newBlob: bytes => ({ getDataAsString: () => Buffer.from(bytes.map(b => b & 255)).toString('utf8') }),
    },
    MailApp: { sendEmail(m) { if (opts.mailFails) throw new Error('quota'); mails.push(m); }, getRemainingDailyQuota: () => 100 },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'admin@example.com' }), getScriptTimeZone: () => 'Asia/Dhaka' },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  // the request sheet lives on Drive; keep it in memory here
  const sheet = { appendRow: r => rows.push(r), getLastRow: () => rows.length + 1,
    getRange: () => ({ getValues: () => [['Request ID']].concat(rows.map(r => [r[1]])), setValues() {} }) };
  ctx.reqSheet_ = () => sheet;
  ctx.reqBook_ = () => ({ getUrl: () => 'https://sheet' });
  return { ctx, props, cache, mails, rows };
}

const J = x => JSON.parse(JSON.stringify(x));   // values from the vm sandbox, compared as plain JSON

const REQ = { id: 'Farm-01', password: 'secret123', name: 'Rahim Uddin', country: 'Bangladesh', email: 'rahim@example.com',
  dial: '+880', phone: '1712345678', company: 'Green Farm', reason: 'We make broiler feed.' };

/* ---------- 1. acknowledgement email to the applicant ---------- */
test('account request: applicant gets an acknowledgement email, admin still gets the notice', () => {
  const s = makeServer();
  const out = s.ctx.psSignupRequest(Object.assign({}, REQ));
  assert.match(out.message, /emailed you a confirmation/);
  assert.strictEqual(s.rows.length, 1, 'request row saved');

  const ack = s.mails.find(m => m.to === REQ.email);
  assert.ok(ack, 'acknowledgement sent to the applicant');
  assert.strictEqual(ack.name, 'PathwaySolution (no-reply)');
  assert.strictEqual(ack.subject, 'We received your PathwaySolution account request');
  assert.ok(!('noReply' in ack), 'noReply is not used (Workspace only)');
  assert.match(ack.body, /Thank you for contacting us/);
  assert.match(ack.body, /Wanted ID:\s+Farm-01/);
  assert.match(ack.body, /Name:\s+Rahim Uddin/);
  assert.match(ack.body, /under review/);
  assert.match(ack.body, /confirmation email/);
  assert.match(ack.body, /This is an automated message\. Please do not reply\./);
  assert.ok(!ack.body.includes(REQ.password), 'password never mailed');

  const admin = s.mails.find(m => m.to === 'admin@example.com');
  assert.ok(admin, 'admin notification unchanged');
  assert.strictEqual(admin.replyTo, REQ.email);
  assert.strictEqual(admin.name, 'PathwaySolution');
});

test('account request: a mail failure does not block the request', () => {
  const s = makeServer({ mailFails: true });
  const out = s.ctx.psSignupRequest(Object.assign({}, REQ));
  assert.match(out.message, /request has been sent/);
  assert.strictEqual(s.rows.length, 1);
  assert.strictEqual(s.ctx.requests_().length, 1);
});

test('account request: robots (hidden field) get no email', () => {
  const s = makeServer();
  s.ctx.psSignupRequest(Object.assign({ website: 'x' }, REQ));
  assert.strictEqual(s.mails.length, 0);
  assert.strictEqual(s.rows.length, 0);
});

test('approve/decline emails use the no-reply sender name', () => {
  const s = makeServer();
  s.ctx.requireAdmin_ = () => {};
  s.ctx.adminList_ = () => [];
  s.ctx.psSignupRequest(Object.assign({}, REQ));
  const rid = s.ctx.requests_()[0].rid;
  s.mails.length = 0;
  s.ctx.psAdminDecide({}, { rid: rid, approve: false });
  assert.strictEqual(s.mails.length, 1);
  assert.strictEqual(s.mails[0].name, 'PathwaySolution (no-reply)');
});

/* ---------- 3. sign-in with an ID that is still a Pending request ---------- */
test('login: pending request ID (any case) says "under review" and counts the failed attempt', () => {
  const s = makeServer();
  s.ctx.psSignupRequest(Object.assign({}, REQ));
  assert.throws(() => s.ctx.psLogin('farm-01', 'whatever1'),
    { message: 'Your account request is still under review. You will receive an email once it is approved.' });
  assert.throws(() => s.ctx.psLogin('FARM-01', 'secret123'), /still under review/);
  assert.strictEqual(s.cache['fail:x:farm-01'], '2');
  assert.strictEqual(s.cache['fail:all'], '2');
});

test('login: pending ID is still locked after too many attempts', () => {
  const s = makeServer();
  s.ctx.psSignupRequest(Object.assign({}, REQ));
  for (let i = 0; i < 5; i++) assert.throws(() => s.ctx.psLogin('Farm-01', 'x12345678'), /under review/);
  assert.throws(() => s.ctx.psLogin('Farm-01', 'x12345678'), /Too many wrong passwords/);
});

test('login: unknown ID with no request still says "Wrong member number or password."', () => {
  const s = makeServer();
  s.ctx.psSignupRequest(Object.assign({}, REQ));
  assert.throws(() => s.ctx.psLogin('nobody', 'x12345678'), { message: 'Wrong member number or password.' });
  assert.strictEqual(s.cache['fail:x:nobody'], '1');
});

test('login: once the request is declined, the ID is "wrong" again', () => {
  const s = makeServer();
  s.ctx.requireAdmin_ = () => {};
  s.ctx.adminList_ = () => [];
  s.ctx.psSignupRequest(Object.assign({}, REQ));
  s.ctx.psAdminDecide({}, { rid: s.ctx.requests_()[0].rid, approve: false });
  assert.throws(() => s.ctx.psLogin('Farm-01', 'secret123'), { message: 'Wrong member number or password.' });
});

test('login: an existing member is not affected by a request for the same text', () => {
  const s = makeServer();
  s.ctx.newSession_ = () => 'tok';
  s.ctx.psSignupRequest(Object.assign({}, REQ));
  s.props['m:farm-01'] = JSON.stringify({ no: 'Farm-01', name: 'Farm one', active: true, pw: s.ctx.hashPw_('goodpass1', 1) });
  assert.throws(() => s.ctx.psLogin('farm-01', 'badpass12'), { message: 'Wrong member number or password.' });
  assert.strictEqual(s.ctx.psLogin('farm-01', 'goodpass1').user, 'Farm-01');
});

/* ---------- V4.6.2: member data carries only our own additives, all priced 0 ---------- */
function adminData() {
  return {
    ingredients: [
      { id: 'a1', name: 'Maize', cat: 'Grains & meals', price: 42, supplier: 'X', nut: { ME: 3200 } },
      { id: 'a2', name: 'Lipidol Plus', cat: 'Additives', price: 900, supplier: 'Agent A', nut: { ME: 100000 } },
      { id: 'a3', name: 'Ronozyme Pro Act', cat: 'Additives', price: 2050, nut: {} },
      { id: 'a4', name: 'Edopower Plus', cat: 'Additives', price: 600, nut: {} },
      { id: 'a5', name: 'Toxin Binder', cat: 'Feed mix items', sub: 'Additives', price: 150, nut: {} },
      { id: 'a6', name: 'YeamuneUP', cat: 'Feed mix items', sub: 'Additives', price: 320, nut: {} },
      { id: 'a7', name: 'Choline Chloride', cat: 'Additives', price: 180, nut: { Chol: 522000 } },
      { id: 'a8', name: 'Some phytase', cat: 'Enzymes', price: 700, nut: {} },
      { id: 'a9', name: 'FeedMix DMC Starter', cat: 'Feed mix (linked)', premixId: 'pm1', price: 0, nut: {} },
    ],
    formulas: [{ id: 'f1', name: 'Broiler', balancer: 'a3', items: [{ ing: 'a1', kg: 600 }, { ing: 'a2', kg: 1 }, { ing: 'a3', kg: 0.2 }] }],
    premixes: [{ id: 'pm1', items: [{ ing: 'a5', kg: 1 }, { ing: 'a6', kg: 2 }] }],
    archive: [{ id: 'v1', snap: { items: [{ ing: 'a3', kg: 0.2 }, { ing: 'a1', kg: 600 }] }, at: { prices: { a1: 42, a2: 900, a3: 2050 } } }],
    matrices: [{ id: 'm1', rows: [{ ing: 'a2', price: 950 }, { ing: 'a3', price: 2100 }, { ing: 'a1', price: 40 }, { name: 'Haltox', cat: 'Additives', price: 80 }] }],
    priceLog: [{ id: 'a2', from: 800, to: 900 }, { id: 'a3', from: 2000, to: 2050 }, { id: 'a1', from: 40, to: 42 }],
    dups: [['a2', 'a3'], ['a4', 'a6']],
  };
}

test('member copy: other companies\' additives removed everywhere, ours kept at price 0', () => {
  const s = makeServer();
  const d = s.ctx.memberSafeData_(adminData());
  const names = d.ingredients.map(g => g.name);
  for (const n of ['Ronozyme Pro Act', 'Toxin Binder', 'Some phytase']) assert.ok(!names.includes(n), n + ' removed');
  for (const n of ['Maize', 'Lipidol Plus', 'Edopower Plus', 'YeamuneUP', 'Choline Chloride', 'FeedMix DMC Starter']) assert.ok(names.includes(n), n + ' kept');
  for (const n of ['Q-life', 'StreX', 'Genikan', 'Coccilock', 'Growmax', 'Fermkito', 'Endophos Plus', 'ProBe-Bac PE']) assert.ok(names.includes(n), n + ' added');
  d.ingredients.filter(g => s.ctx.isAdditive_(g)).forEach(g => { assert.strictEqual(g.price, 0, g.name); assert.strictEqual(g.supplier, '', g.name); });
  assert.strictEqual(d.ingredients.find(g => g.name === 'Maize').price, 42, 'non-additive prices unchanged');
  assert.deepStrictEqual(J(d.formulas[0].items.map(i => i.ing)), ['a1', 'a2']);
  assert.strictEqual(d.formulas[0].balancer, '');
  assert.deepStrictEqual(J(d.premixes[0].items.map(i => i.ing)), ['a6']);
  assert.deepStrictEqual(J(d.archive[0].snap.items.map(i => i.ing)), ['a1']);
  assert.deepStrictEqual(J(d.archive[0].at.prices), { a1: 42, a2: 0 });
  assert.deepStrictEqual(J(d.matrices), [], 'customer RM Matrices are not copied');
  assert.deepStrictEqual(J(d.priceLog.map(e => e.id)), ['a1']);
  assert.deepStrictEqual(J(d.dups), [['a4', 'a6']]);
});

test('member copy: new members get cleaned data, the master file is not changed', () => {
  const s = makeServer();
  const master = JSON.stringify({ app: 'PathwaySolution', schema: 2, data: adminData() });
  let created = null;
  s.ctx.newestJson_ = () => ({});
  s.ctx.folderOf_ = () => ({});
  s.ctx.readText_ = () => master;
  s.ctx.root_ = () => ({ createFolder: () => ({ getId: () => 'fold', createFile: (n, t) => { created = t; return { setDescription() {}, getSize: () => t.length }; } }) });
  s.ctx.createMember_({ no: 'M1', name: 'Member one', from: 'master' }, s.ctx.hashPw_('pw123456', 1));
  const d = JSON.parse(created).data;
  assert.ok(!d.ingredients.some(g => g.name === 'Ronozyme Pro Act'));
  assert.strictEqual(d.ingredients.find(g => g.name === 'Lipidol Plus').price, 0);
  assert.strictEqual(JSON.parse(master).data.ingredients.find(g => g.name === 'Lipidol Plus').price, 900, 'master untouched');
});

test('member copy: customer requests, customer formulas and customer RM Matrices are left out', () => {
  const s = makeServer();
  const d = adminData();
  d.ingredients.push({ id: 'c1', name: 'GV wheat', cat: 'Customer added', price: 30, nut: {}, fromImport: 'gv.xlsx' });
  d.formulas.push({ id: 'r1', name: 'GV Layer Peak', customer: 'Green Valley', matrix: 'm1', standard: 'sc', review: { status: 'pending', newIngs: ['c1'] }, items: [{ ing: 'c1', kg: 100 }] });
  d.formulas.push({ id: 'f2', name: 'For a customer', customer: 'Farm B', items: [{ ing: 'a1', kg: 1 }] });
  d.formulas[0].compare = ['r1', 'f2'];
  d.archive.push({ id: 'v2', fid: 'r1', snap: { items: [] }, at: { prices: {} } }, { id: 'v3', fid: 'x', snap: { customer: 'Farm C', items: [] }, at: { prices: {} } });
  d.standards = [{ id: 's1', name: 'Layer', group: 'Ours' }, { id: 'sc', name: 'Customer target · Green Valley', group: 'Customer requests' }];
  d.priceLog.push({ id: 'c1', from: 28, to: 30 });
  s.ctx.memberSafeData_(d);
  assert.deepStrictEqual(J(d.formulas.map(f => f.id)), ['f1']);
  assert.deepStrictEqual(J(d.formulas[0].compare), []);
  assert.deepStrictEqual(J(d.archive.map(a => a.id)), ['v1']);
  assert.deepStrictEqual(J(d.matrices), []);
  assert.deepStrictEqual(J(d.standards.map(x => x.id)), ['s1']);
  assert.ok(!d.ingredients.some(g => g.id === 'c1'));
  assert.ok(!d.priceLog.some(e => e.id === 'c1'));
});

test('existing members: the one-time clean-up keeps their own customer formulas, removes other additives', () => {
  const s = makeServer();
  const d = adminData();
  d.formulas.push({ id: 'f2', name: 'For my customer', customer: 'Farm B', items: [{ ing: 'a1', kg: 1 }, { ing: 'a3', kg: 1 }] });
  const out = JSON.parse(s.ctx.memberSafeText_(JSON.stringify({ data: d }), true)).data;
  assert.deepStrictEqual(out.formulas.map(f => f.id), ['f1', 'f2']);
  assert.deepStrictEqual(out.formulas[1].items.map(i => i.ing), ['a1']);
  assert.ok(!out.ingredients.some(g => g.name === 'Ronozyme Pro Act'));
});

/* ---------- V4.8: member sign-ins (last sign-in, total, per month) ---------- */
test('sign-ins: each successful member sign-in is counted with its date; failures are not', () => {
  const s = makeServer();
  s.ctx.newSession_ = () => 'tok';
  s.props['m:m7'] = JSON.stringify({ no: 'M7', name: 'Member seven', active: true, pw: s.ctx.hashPw_('goodpass1', 1) });
  assert.throws(() => s.ctx.psLogin('m7', 'wrongpass'), /Wrong member number/);
  assert.strictEqual(s.props['v:m7'], undefined, 'a wrong password is not a sign-in');
  const t0 = Date.now();
  s.ctx.psLogin('m7', 'goodpass1'); s.ctx.psLogin('Member seven', 'goodpass1');
  const v = JSON.parse(s.props['v:m7']);
  assert.strictEqual(v.n, 2);
  assert.ok(v.last >= t0 && v.first >= t0 && v.first <= v.last);
  const mk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit' }).format(new Date(v.last)).slice(0, 7);
  assert.deepStrictEqual(v.months, { [mk]: 2 });
  assert.ok(!('visits' in JSON.parse(s.props['m:m7'])), 'the member record itself is not changed');
});

test('sign-ins: months are counted in the script time zone and the admin list shows total and last', () => {
  const s = makeServer();
  s.ctx.noteVisit_('M7', Date.UTC(2026, 11, 31, 20, 0));   // 1 Jan 2027 02:00 in Dhaka
  s.ctx.noteVisit_('M7', Date.UTC(2026, 11, 15, 8, 0));
  const v = JSON.parse(s.props['v:m7']);
  assert.deepStrictEqual(v.months, { '2027-01': 1, '2026-12': 1 });
  s.props['m:m7'] = JSON.stringify({ no: 'M7', name: 'Member seven', active: true, folderId: 'nofolder' });
  s.props['m:m8'] = JSON.stringify({ no: 'M8', name: 'Member eight', active: true, folderId: 'nofolder' });
  s.ctx.DriveApp = { getFolderById() { throw new Error('none'); } };
  const list = J(s.ctx.adminList_());
  assert.deepStrictEqual(list.find(m => m.no === 'M7').visits, { n: 2, first: Date.UTC(2026, 11, 15, 8, 0), last: Date.UTC(2026, 11, 31, 20, 0) });
  assert.deepStrictEqual(list.find(m => m.no === 'M8').visits, { n: 0, first: null, last: null });
});

test('sign-ins: a counting error never blocks the sign-in', () => {
  const s = makeServer();
  s.ctx.newSession_ = () => 'tok';
  s.props['m:m7'] = JSON.stringify({ no: 'M7', name: 'Member seven', active: true, pw: s.ctx.hashPw_('goodpass1', 1) });
  s.ctx.Utilities.formatDate = () => { throw new Error('boom'); };
  assert.strictEqual(s.ctx.psLogin('m7', 'goodpass1').user, 'M7');
});

/* ---------- V4.9: Bangladesh default formulas for new members (server/BdDefaults.gs) ---------- */
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'server', 'bd_defaults_2026-12.json'), 'utf8'));
const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').match(/const SEED = (\{.*?\});\n/)[1]);
const BD_F = ['BD_BR1', 'BD_BR2', 'BD_BR3', 'BD_BR4', 'BD_LY1', 'BD_LY2', 'BD_LY3', 'BD_LY4', 'BD_LY5'];
function masterLike() {   // SEED as the master data, with a few master prices, a foreign additive and a customer formula
  const d = JSON.parse(JSON.stringify(SEED));
  d.ingredients.find(g => g.id === 'f8').price = 70;                       // master already has a soya price
  d.ingredients.find(g => g.id === 'f15').price = 1.5; d.ingredients.find(g => g.id === 'f15').cur = 'USD';
  d.ingredients.find(g => g.id === 'f48').price = 900;                     // our additive: members see 0
  d.ingredients = d.ingredients.filter(g => g.id !== 'f25');               // Valine missing in the master
  d.ingredients.push({ id: 'x1', name: 'Rival Enzyme', cat: 'Enzymes', price: 500, nut: {} });
  d.formulas = [{ id: 'own1', name: 'Admin broiler', customer: '', status: 'active', batchKg: 1000, balancer: 'f7', items: [{ ing: 'f7', kg: '' }, { ing: 'f8', kg: 300 }, { ing: 'x1', kg: 0.1 }], cost: {} },
    { id: 'cust1', name: 'For Farm B', customer: 'Farm B', items: [{ ing: 'f7', kg: 1 }], cost: {} }];
  d.settings = { cur: { display: 'USD', rates: [{ code: 'USD', sym: 'US$', rate: 122.8 }] } };
  return d;
}
function createWith(master, from) {
  const s = makeServer(); let created = null;
  s.ctx.newestJson_ = () => ({}); s.ctx.folderOf_ = () => ({}); s.ctx.readText_ = () => JSON.stringify({ app: 'PathwaySolution', schema: 2, data: master });
  s.ctx.root_ = () => ({ createFolder: () => ({ getId: () => 'fold', createFile: (n, t) => { created = t; return { setDescription() {}, getSize: () => t.length }; } }) });
  s.ctx.createMember_({ no: 'M9', name: 'Member nine', from: from || 'master', blank: JSON.stringify({ data: JSON.parse(JSON.stringify(SEED)) }) }, s.ctx.hashPw_('pw123456', 1));
  return { s, d: JSON.parse(created).data };
}

test('BD defaults: BdDefaults.gs holds exactly server/bd_defaults_2026-12.json', () => {
  const s = makeServer();
  assert.deepStrictEqual(J(vm.runInContext('BD_DEFAULTS', s.ctx)), PKG);
});

test('BD defaults: a new member gets the 9 formulas, 9 standards and bd_vtm, shown in Taka', () => {
  const master = masterLike(), { s, d } = createWith(master);
  assert.deepStrictEqual(d.formulas.map(f => f.id), BD_F.concat(['own1']), 'defaults first, then the admin\'s own formulas; customer formula left out');
  assert.deepStrictEqual(d.standards.filter(x => /^stdBD_/.test(x.id)).map(x => x.id), BD_F.map(id => 'std' + id));
  d.formulas.filter(f => /^BD_/.test(f.id)).forEach(f => {
    assert.ok(!('review' in f) && !('matrix' in f) && !f.customer, f.id + ' carries no customer data');
    assert.strictEqual(f.standard, 'std' + f.id); assert.strictEqual(f.balancer, 'f7');
    f.items.forEach(it => assert.ok(d.ingredients.some(g => g.id === it.ing), f.id + ' uses ' + it.ing));
  });
  const vtm = d.ingredients.find(g => g.id === 'bd_vtm');
  assert.strictEqual(vtm.cat, 'Minerals'); assert.strictEqual(vtm.price, 600); assert.strictEqual(vtm.est, true);
  assert.strictEqual(d.settings.cur.display, 'BDT');
  assert.deepStrictEqual(d.formulas.find(f => f.id === 'own1').items.map(i => i.ing), ['f7', 'f8'], 'own formula only loses the foreign additive');
  assert.strictEqual(JSON.stringify(master), JSON.stringify(masterLike()), 'master data unchanged');
  assert.ok(s.mails.length === 0);
});

test('BD defaults: prices fill only zero / blank master prices; additives stay 0; sources and estimates copied', () => {
  const { s, d } = createWith(masterLike()), g = id => d.ingredients.find(x => x.id === id);
  assert.strictEqual(g('f7').price, 39); assert.match(g('f7').source, /BPICC/); assert.ok(!g('f7').est);
  assert.strictEqual(g('f8').price, 70, 'a non-zero master price is never overwritten'); assert.ok(!g('f8').source);
  assert.strictEqual(g('f15').price, 1.5); assert.strictEqual(g('f15').cur, 'USD');
  assert.strictEqual(g('f22').price, 80); assert.strictEqual(g('f22').est, true);
  assert.strictEqual(g('f25').name, 'Valine'); assert.strictEqual(g('f25').price, 610, 'missing ingredient added from the SEED record');
  for (const id of ['f41', 'f43', 'f48', 'f61', 'f57', 'f60', 'f53', 'f55']) assert.strictEqual(g(id).price, 0, id);
  assert.ok(!d.ingredients.some(x => x.id === 'x1'), 'non-Pathway additive removed');
  d.ingredients.filter(x => s.ctx.isAdditive_(x)).forEach(x => assert.ok(s.ctx.ourProduct_(x.name) || s.ctx.commodity_(x.name), x.name));
});

test('BD defaults: "Blank prices" start gets the formulas but no prices', () => {
  const { d } = createWith(masterLike(), 'blank');
  assert.ok(BD_F.every(id => d.formulas.some(f => f.id === id)));
  assert.strictEqual(d.ingredients.find(g => g.id === 'f7').price, 0);
  assert.strictEqual(d.ingredients.find(g => g.id === 'bd_vtm').price, 0);
});

test('BD defaults: merging twice adds nothing and replaces nothing', () => {
  const s = makeServer(), d = JSON.parse(JSON.stringify(SEED));
  s.ctx.addBdDefaults_(d);
  d.formulas[0].name = 'Renamed by member'; d.ingredients.find(g => g.id === 'f7').price = 41;
  const before = JSON.stringify(d);
  s.ctx.addBdDefaults_(d);
  assert.strictEqual(JSON.stringify(d), before);
});

test('BD defaults: recalculated nutrients match the package check within 0.5%, and every standard is met', () => {
  const s = makeServer(), d = JSON.parse(JSON.stringify(SEED));
  s.ctx.addBdDefaults_(d); s.ctx.memberSafeData_(d);
  const ing = id => d.ingredients.find(g => g.id === id);
  for (const id of BD_F) {
    const f = d.formulas.find(x => x.id === id), q = {}; let others = 0;   // calcFeed: the balancer fills to batchKg
    f.items.forEach(it => { if (it.ing !== f.balancer) { q[it.ing] = (q[it.ing] || 0) + +it.kg; others += +it.kg; } });
    q[f.balancer] = f.batchKg - others;
    const tot = Object.values(q).reduce((a, b) => a + b, 0), nut = {}; let raw = 0;
    for (const k in q) { const g = ing(k); raw += q[k] * (+g.price || 0); for (const n in g.nut) nut[n] = (nut[n] || 0) + q[k] * g.nut[n]; }
    assert.strictEqual(tot, 1000, id + ' total');
    const ck = PKG.check[id];
    for (const n in ck.nutrients) {
      const v = (nut[n] || 0) / tot, e = ck.nutrients[n];
      assert.ok(e ? Math.abs(v - e) / Math.abs(e) <= 0.005 : Math.abs(v) < 1e-9, `${id} ${n}: ${v} vs ${e}`);
    }
    const st = d.standards.find(x => x.id === f.standard);
    for (const n in st.vals) {
      const v = (nut[n] || 0) / tot, lim = st.vals[n], R = x => Math.abs(lim.min != null ? lim.min : lim.max) >= 100 ? Math.round(x) : Math.round(x * 1000) / 1000;   // as stdStatus
      if (lim.min != null) assert.ok(R(v) >= R(lim.min), `${id} ${n} ${v} < ${lim.min}`);
      if (lim.max != null) assert.ok(R(v) <= R(lim.max), `${id} ${n} ${v} > ${lim.max}`);
      assert.strictEqual(ck.standardCheck[n], 'OK', id + ' ' + n);
    }
    assert.ok(Math.abs(raw / tot - ck.memberRawCostTkKg) < 0.011, `${id} member raw cost ${raw / tot} vs ${ck.memberRawCostTkKg}`);
  }
});

/* ---------- V4.10: formula review on the Free board ---------- */
function boardServer() {
  const s = makeServer();
  const sheets = {}, files = {}, folders = {};
  let fid = 0;
  const mkSheet = name => {
    const data = [];
    const cell = v => (typeof v === 'string' && v[0] === "'" ? v.slice(1) : v);   // Sheets keeps the text, not the '
    const sh = { name, data,
      getLastRow: () => data.length,
      getLastColumn: () => data.reduce((m, r) => Math.max(m, r.length), 0),
      appendRow: r => { data.push(r.map(cell)); },
      setFrozenRows() {},
      getRange: (r, c, nr, nc) => ({
        getValues: () => data.slice(r - 1, r - 1 + (nr || 1)).map(row => { const o = []; for (let i = 0; i < (nc || 1); i++) o.push(row[c - 1 + i] === undefined ? '' : row[c - 1 + i]); return o; }),
        setValues: v => { v.forEach((row, i) => row.forEach((x, j) => { data[r - 1 + i][c - 1 + j] = cell(x); })); return { setFontWeight: () => ({ setBackground() {} }) }; },
        setValue: x => { data[r - 1][c - 1] = cell(x); },
        setFontWeight: () => ({ setBackground() {} }) }) };
    return sh;
  };
  const book = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mkSheet(n)), getSheets: () => Object.values(sheets), getId: () => 'bk' };
  s.props.boardBook = 'bk';
  s.ctx.SpreadsheetApp = { openById: () => book };
  const mkFolder = name => {
    const f = { name, sub: {}, files: [],
      getFoldersByName: n => { let done = !f.sub[n]; return { hasNext: () => !done, next: () => { done = true; return f.sub[n]; } }; },
      createFolder: n => (f.sub[n] = mkFolder(n)),
      createFile: (n, text, mime) => { const id = 'file' + (++fid); files[id] = { name: n, text, mime, folder: f }; f.files.push(id); return { getId: () => id }; } };
    return f;
  };
  ['1001', '1002'].forEach(no => { folders[no] = mkFolder('member ' + no); });
  folders.root = mkFolder('members');
  s.ctx.folderOf_ = no => folders[no] || null;
  s.ctx.root_ = () => folders.root;
  s.ctx.DriveApp = { getFileById: id => { if (!files[id]) throw new Error('gone'); return { getBlob: () => ({ getDataAsString: () => files[id].text }) }; } };
  // who_ checks the session against the member records; here the session object is the person
  s.ctx.who_ = sess => sess;
  return Object.assign(s, { sheets, files, folders, book });
}
const A = { admin: false, no: '1001', name: 'Green Farm' }, B = { admin: false, no: '1002', name: 'Blue Feeds' }, ADM = { admin: true, no: 'admin', name: 'Administrator' };
const SNAP = () => ({
  name: 'Broiler starter', stage: 'Starter', type: 'Crumble', batchKg: 1000, standard: 'Ross 308', sourceId: 'F1abc',
  price: 987.65, cost: { packing: 4321.5, mfg: 3 }, salePrice: 55.55, rawKg: 44.44, totalCost: 66.66, supplier: 'Secret supplier Ltd',
  items: [
    { key: 'f7', name: 'Maize', pct: 58.5, price: 31.25, kg: 585, amt: 18281.25, cost: 777.77, supplier: 'Secret supplier Ltd' },
    { key: 'f8', name: 'Soya Meal', pct: 36.5, price: 62.5, kg: 365, priceHistory: [{ price: 61 }] },
    { key: 'f20', name: 'Premix', pct: 5, price: 250, cur: 'BDT' }],
  nutrients: [{ k: 'ME', label: 'ME', unit: 'kcal/kg', v: 2990, min: 2975, max: null, price: 12.34 },
    { k: 'CP', label: 'CP crude protein', unit: '%', v: 22.1, min: 21.5, max: 23, cost: 1 }],
  extra: { prices: { f7: 31.25 } } });
const PRICE_KEY = /price|cost|amt|supplier|sale|kg$|^cur$|^extra$|prices|raw/i;
function keysDeep(o, out) { out = out || []; if (o && typeof o === 'object') for (const k in o) { out.push(k); keysDeep(o[k], out); } return out; }

test('formula review: the snapshot is saved price-free as a file in the "Board formulas" subfolder; the row keeps only its id', () => {
  const s = boardServer();
  const r = s.ctx.psBoardSave(A, { board: 'free', title: 'Please check', text: 'My starter', visibility: 'public', formula: SNAP() });
  const row = s.sheets.Posts.data.find(x => x[0] === r.id);
  const fileId = row[11];
  assert.match(fileId, /^file\d+$/, 'the post row keeps a file id, not the formula');
  const f = s.files[fileId];
  assert.ok(s.folders['1001'].sub['Board formulas'].files.includes(fileId), 'file in the author\'s Board formulas subfolder');
  assert.strictEqual(s.folders['1001'].files.length, 0, 'nothing in the member folder itself (newestJson_ reads that)');
  const saved = JSON.parse(f.text);
  const bad = keysDeep(saved).filter(k => PRICE_KEY.test(k) && k !== 'batchKg');
  assert.deepStrictEqual(bad, [], 'no price / cost keys at any depth');
  ['987.65', '4321.5', '55.55', '31.25', '62.5', '250', '18281', '777.77', '12.34', 'Secret supplier'].forEach(v => assert.ok(!f.text.includes(v), v + ' must not be saved'));
  assert.deepStrictEqual(saved.items, [{ key: 'f7', name: 'Maize', pct: 58.5 }, { key: 'f8', name: 'Soya Meal', pct: 36.5 }, { key: 'f20', name: 'Premix', pct: 5 }]);
  assert.deepStrictEqual(saved.nutrients[0], { k: 'ME', label: 'ME', unit: 'kcal/kg', v: 2990, min: 2975, max: null });
  assert.strictEqual(saved.sourceId, 'F1abc');
  // the snapshot is frozen: an edit of the post does not take a new formula
  s.ctx.psBoardSave(A, { id: r.id, board: 'free', title: 'Please check', text: 'edited', formula: Object.assign(SNAP(), { name: 'Other' }) });
  assert.strictEqual(J(s.ctx.psBoardGet(A, r.id)).formula.name, 'Broiler starter');
  // notices never carry a formula
  const n = s.ctx.psBoardSave(ADM, { board: 'notice', title: 'N', text: 't', formula: SNAP() });
  assert.strictEqual(s.sheets.Posts.data.find(x => x[0] === n.id)[11], '');
});

test('formula review: a suggested revision is saved price-free too, and only with rows of the snapshot adding to 100%', () => {
  const s = boardServer();
  const id = s.ctx.psBoardSave(A, { board: 'free', title: 'T', text: 'x', formula: SNAP() }).id;
  const add = items => s.ctx.psRevisionAdd(B, { postId: id, items, note: 'less soya' });
  assert.throws(() => add([{ key: 'f99', pct: 10 }]), /not in the attached formula/);
  assert.throws(() => add([{ key: 'f7', pct: 101 }]), /from 0 to 100/);
  assert.throws(() => add([{ key: 'f7', pct: 70 }]), /add up to 111\.5%/);
  assert.throws(() => add([]), /at least one/);
  const P = J(add([{ key: 'f7', pct: 60.5, price: 31.25, cost: 9 }, { key: 'f8', pct: 34.5, kg: 345 }]));
  assert.strictEqual(P.revisions.length, 1);
  assert.deepStrictEqual(P.revisions[0].items, [{ key: 'f7', name: 'Maize', pct: 60.5 }, { key: 'f8', name: 'Soya Meal', pct: 34.5 }, { key: 'f20', name: 'Premix', pct: 5 }]);
  assert.strictEqual(P.revisions[0].author, 'Blue Feeds');
  const rf = Object.values(s.files).find(f => /-rev-/.test(f.name));
  assert.ok(s.folders['1001'].sub['Board formulas'].files.length === 2, 'revision stored next to the snapshot of the post');
  assert.deepStrictEqual(keysDeep(JSON.parse(rf.text)).filter(k => PRICE_KEY.test(k)), []);
  assert.ok(!/31\.25|345/.test(rf.text));
});

test('formula review: private posts, their formula, comments and revisions are only for the author and the administrator', () => {
  const s = boardServer();
  const prv = s.ctx.psBoardSave(A, { board: 'free', title: 'Private one', text: 'x', visibility: 'private', formula: SNAP() }).id;
  const pub = s.ctx.psBoardSave(A, { board: 'free', title: 'Public one', text: 'y', formula: SNAP() }).id;
  const ids = w => J(s.ctx.psBoardList(w, { board: 'free' })).items.map(x => x.id).sort();
  assert.deepStrictEqual(ids(B), [pub], 'another member does not see the private post in the list');
  assert.deepStrictEqual(ids(A), [prv, pub].sort());
  assert.deepStrictEqual(ids(ADM), [prv, pub].sort());
  assert.throws(() => s.ctx.psBoardGet(B, prv), /private/);
  assert.throws(() => s.ctx.psCommentAdd(B, { postId: prv, text: 'hi' }), /private/);
  assert.throws(() => s.ctx.psCommentAdd(B, { postId: prv, text: 'hi', target: 'ing:f7' }), /private/);
  assert.throws(() => s.ctx.psRevisionAdd(B, { postId: prv, items: [{ key: 'f7', pct: 60.5 }, { key: 'f8', pct: 34.5 }] }), /private/);
  assert.throws(() => s.ctx.psBoardDelete(B, prv), /private/);
  assert.throws(() => s.ctx.psBoardSave(B, { id: prv, board: 'free', title: 'x', text: 'y' }));
  const c = J(s.ctx.psCommentAdd(ADM, { postId: prv, text: 'Lower the soya', target: 'ing:f8' }));
  assert.strictEqual(c.comments[0].target, 'ing:f8');
  assert.throws(() => s.ctx.psCommentDelete(B, s.sheets.Comments.data[1][0]), /private|own/);
  const g = J(s.ctx.psBoardGet(A, prv));
  assert.strictEqual(g.private, true); assert.strictEqual(g.formula.items.length, 3); assert.strictEqual(g.comments.length, 1);
  // public post: everyone, line comments only on rows of the formula
  assert.strictEqual(J(s.ctx.psBoardGet(B, pub)).formula.name, 'Broiler starter');
  assert.throws(() => s.ctx.psCommentAdd(B, { postId: pub, text: 'x', target: 'ing:f99' }), /not in the attached formula/);
  assert.strictEqual(J(s.ctx.psCommentAdd(B, { postId: pub, text: 'ME ok', target: 'nut:ME' })).comments[0].target, 'nut:ME');
  // the author can make it private later; then B loses access
  s.ctx.psBoardSave(A, { id: pub, board: 'free', title: 'Public one', text: 'y', visibility: 'private' });
  assert.throws(() => s.ctx.psBoardGet(B, pub), /private/);
});

test('formula review: older board sheets get the new header cells; old posts stay public', () => {
  const s = boardServer();
  const old = ['ID', 'Board', 'Title', 'Text', 'Author no.', 'Author name', 'Created', 'Updated', 'Pinned', 'Deleted'];
  s.book.insertSheet('Posts').appendRow(old); s.sheets.Posts.appendRow(['p1', 'free', 'Old', 'text', '1001', 'Green Farm', new Date(), new Date(), false, false]);
  s.book.insertSheet('Comments').appendRow(['ID', 'Post ID', 'Text', 'Author no.', 'Author name', 'Created', 'Deleted']);
  const L = J(s.ctx.psBoardList(B, { board: 'free' }));
  assert.deepStrictEqual(s.sheets.Posts.data[0].slice(10), ['Visibility', 'Formula file']);
  assert.strictEqual(s.sheets.Comments.data[0][7], 'Target');
  assert.ok(s.sheets.Revisions, 'Revisions sheet made');
  assert.deepStrictEqual(L.items.map(x => [x.id, x.private, x.formula]), [['p1', false, false]]);
});

/* ---------- V4.11: archive paused members, then delete ---------- */
test('members: only paused members can be archived; archived ones cannot be activated or sign in; restore keeps them paused', () => {
  const s = makeServer();
  s.ctx.requireAdmin_ = () => {}; s.ctx.newSession_ = () => 'tok';
  s.ctx.DriveApp = { getFolderById() { throw new Error('none'); } };
  s.props['m:m7'] = JSON.stringify({ no: 'M7', name: 'Member seven', active: true, folderId: 'f7', pw: s.ctx.hashPw_('goodpass1', 1) });
  assert.throws(() => s.ctx.psAdminArchive({}, { no: 'M7', archived: true }), /Pause M7 first/);
  s.ctx.psAdminUpdate({}, { no: 'M7', active: false });
  const L = J(s.ctx.psAdminArchive({}, { no: 'M7', archived: true })).members;
  assert.ok(L[0].archived > 0 && L[0].active === false);
  assert.throws(() => s.ctx.psAdminUpdate({}, { no: 'M7', active: true }), /Restore M7 from the archive first/);
  assert.throws(() => s.ctx.psLogin('m7', 'goodpass1'), /paused/);
  const R = J(s.ctx.psAdminArchive({}, { no: 'M7', archived: false })).members[0];
  assert.strictEqual(R.archived, null); assert.strictEqual(R.active, false, 'restored as paused');
  assert.throws(() => s.ctx.psAdminArchive({}, { no: '0000', archived: true }), /not found/);
});

test('members: delete needs the archive and the typed number; it removes the record and counts and trashes the folder', () => {
  const s = makeServer();
  s.ctx.requireAdmin_ = () => {};
  const trashed = [];
  s.ctx.DriveApp = { getFolderById: id => ({ setTrashed: t => trashed.push([id, t]), getFiles: () => ({ hasNext: () => false }) }) };
  s.props['m:m7'] = JSON.stringify({ no: 'M7', name: 'Member seven', active: false, folderId: 'f7' });
  s.props['v:m7'] = JSON.stringify({ n: 3 });
  s.props['m:m8'] = JSON.stringify({ no: 'M8', name: 'Member eight', active: true, folderId: 'f8' });
  assert.throws(() => s.ctx.psAdminDelete({}, { no: 'M7', confirm: 'M7' }), /Archive M7 first/);
  s.ctx.psAdminArchive({}, { no: 'M7', archived: true });
  assert.throws(() => s.ctx.psAdminDelete({}, { no: 'M7', confirm: 'M8' }), /Type the member number M7/);
  assert.ok(s.props['m:m7'], 'nothing removed on a wrong confirmation');
  const r = J(s.ctx.psAdminDelete({}, { no: 'M7', confirm: 'm7' }));
  assert.strictEqual(r.deleted, 'M7'); assert.strictEqual(r.trashed, true);
  assert.deepStrictEqual(trashed, [['f7', true]], 'only M7\'s folder goes to the trash');
  assert.strictEqual(s.props['m:m7'], undefined); assert.strictEqual(s.props['v:m7'], undefined);
  assert.deepStrictEqual(r.members.map(m => m.no), ['M8']);
});

/* ---------- V4.12: "Keep me signed in" for 12 months ---------- */
function signinServer() {
  const s = makeServer();
  s.ctx.adminList_ = () => [];
  s.props['m:m7'] = JSON.stringify({ no: 'M7', name: 'Member seven', active: true, folderId: 'f7', pw: s.ctx.hashPw_('goodpass1', 1) });
  s.setNow = t => vm.runInContext('Date.now = () => ' + t, s.ctx);
  s.who = tok => J(s.ctx.session_({ token: tok }));
  return s;
}
const DAY = 864e5;
test('sign-in: "Keep me signed in" lasts 12 months, otherwise 6 hours; both survive the script cache', () => {
  const s = signinServer(), t0 = Date.UTC(2026, 11, 18, 9);
  s.setNow(t0);
  const long = s.ctx.psLogin('m7', 'goodpass1', true).token, short = s.ctx.psLogin('m7', 'goodpass1', false).token, old = s.ctx.psLogin('m7', 'goodpass1').token;
  assert.match(long, /^[A-Za-z0-9_-]+\.[0-9a-f]{64}$/);
  for (const k of Object.keys(s.cache)) delete s.cache[k];   // the cache keeps nothing longer than 6 hours
  assert.deepStrictEqual(s.who(long), { role: 'member', no: 'M7', v: 1, rem: true, exp: t0 + 365 * DAY });
  assert.strictEqual(s.who(short).rem, false);
  s.setNow(t0 + 6 * 3600e3 + 1);
  assert.throws(() => s.who(short), /session has ended/, 'a normal sign-in ends after 6 hours');
  assert.throws(() => s.who(old), /session has ended/, 'an older page (no remember flag) gets 6 hours');
  s.setNow(t0 + 364 * DAY);
  assert.strictEqual(s.who(long).no, 'M7', 'still signed in after 11+ months');
  assert.strictEqual(s.ctx.me_({ token: long }).rec.no, 'M7', 'and it works for real calls');
  s.setNow(t0 + 365 * DAY + 1);
  assert.throws(() => s.who(long), /session has ended/, 'ends after 12 months');
});

test('sign-in: forged or edited tokens fail; sign-out and a password change end long sign-ins', () => {
  const s = signinServer();
  const tok = s.ctx.psLogin('m7', 'goodpass1', true).token, [body, sig] = tok.split('.');
  const fake = Buffer.from(JSON.stringify({ r: 'admin', n: '', v: 1, k: 1, e: Date.now() + 1e10 })).toString('base64url');
  assert.throws(() => s.who(fake + '.' + sig), /session has ended/, 'payload changed, signature kept');
  assert.throws(() => s.who(body + '.' + '0'.repeat(64)), /session has ended/);
  assert.strictEqual(s.who(tok).no, 'M7');
  // sign-out on one device ends only that token
  const other = s.ctx.psLogin('m7', 'goodpass1', true).token;
  s.ctx.psLogout({ token: tok });
  assert.throws(() => s.who(tok), /session has ended/);
  assert.strictEqual(s.who(other).no, 'M7');
  // a password change ends every other device; the tab that changed it keeps a 12-month sign-in
  const r = s.ctx.psChangePassword({ token: other, no: 'M7' }, 'goodpass1', 'newpass123');
  assert.throws(() => s.ctx.me_({ token: other }), /session has ended/);
  assert.strictEqual(s.who(r.token).rem, true);
  assert.strictEqual(s.ctx.me_({ token: r.token }).rec.no, 'M7');
  // the signing key is made once and kept
  assert.match(s.props.sessKey, /^[0-9a-f]{96}$/);
});

/* ---------- V4.13: faster start-up and saves ---------- */
function driveServer() {
  const s = makeServer();
  const files = {}, reads = { n: 0 };
  let seq = 0;
  const folder = { getId: () => 'fold7', files,
    getFiles: () => { const l = Object.values(files); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; },
    createFile: (name, text) => mk(name, text) };
  const mk = (name, text, t) => { const id = 'id' + (++seq); let content = text, desc = '', upd = t || Date.now() + seq;
    const f = files[id] = { getId: () => id, getName: () => name, isTrashed: () => false, getParents: () => { let d = false; return { hasNext: () => !d, next: () => { d = true; return folder; } }; },
      getBlob: () => ({ getDataAsString: () => { reads.n++; return content; } }), setContent: x => { content = x; upd = Date.now(); }, getSize: () => Buffer.byteLength(content),
      getDescription: () => desc, setDescription: x => { desc = x; }, getLastUpdated: () => new Date(upd) };
    return f; };
  s.ctx.ctx_ = () => ({ admin: false, member: { no: 'M7', name: 'Member seven' }, folder });
  s.ctx.DriveApp = { getFileById: id => { if (!files[id]) throw new Error('none'); return files[id]; } };
  const env = d => JSON.stringify({ app: 'PathwaySolution', schema: 2, data: Object.assign({ ingredients: [], formulas: [] }, d || {}) });
  return Object.assign(s, { files, reads, mk, env });
}

test('start-up: psOpen gives folder, file and data in one request; no download when the browser has that version', () => {
  const s = driveServer();
  s.mk('old.json', s.env({ v: 1 }), 1000); s.mk('data.json', s.env({ v: 2 }), 2000);
  let r = J(s.ctx.psOpen({}, {}));
  assert.strictEqual(r.user, 'M7'); assert.strictEqual(r.folder, 'M7 · Member seven');
  assert.strictEqual(r.file.name, 'data.json', 'no id: the newest file'); assert.strictEqual(JSON.parse(r.text).data.v, 2);
  // the page saves; from then on the version token lives in the file description
  const sv = J(s.ctx.psSave({}, { id: r.file.id, baseToken: r.file.token, text: s.env({ v: 3 }) }));
  assert.ok(sv.ok); assert.ok(!/\n/.test(s.files[sv.file.id].getBlob().getDataAsString()), 'saved compact');
  s.reads.n = 0;
  r = J(s.ctx.psOpen({}, { id: sv.file.id, token: sv.file.token }));
  assert.strictEqual(r.text, null, 'same version: data not sent again'); assert.strictEqual(r.file.token, sv.file.token);
  assert.strictEqual(s.reads.n, 0, 'and not even read on the server');
  r = J(s.ctx.psOpen({}, { id: sv.file.id, token: 'older' }));
  assert.strictEqual(JSON.parse(r.text).data.v, 3, 'other version: data sent');
  r = J(s.ctx.psOpen({}, { id: 'gone', token: 'x' }));
  assert.strictEqual(r.newest, true, 'a missing file falls back to the newest');
  assert.strictEqual(J(s.ctx.psOpen({}, { id: sv.file.id })).file.token, token(s, sv.file.id));
});
function token(s, id) { return s.ctx.token_(s.files[id].getBlob().getDataAsString()); }

test('save: conflict check uses the stored token, and still catches a file changed outside the program', () => {
  const s = driveServer();
  const f = s.mk('data.json', s.env({ v: 1 }));
  const a = J(s.ctx.psSave({}, { id: f.getId(), baseToken: s.ctx.token_(s.env({ v: 1 })), text: s.env({ v: 2 }) }));
  assert.ok(a.ok);
  assert.strictEqual(a.file.token, token(s, f.getId()), 'token of what is in the file');
  s.reads.n = 0;
  const stale = J(s.ctx.psSave({}, { id: f.getId(), baseToken: 'old', text: s.env({ v: 9 }) }));
  assert.strictEqual(stale.conflict, true); assert.strictEqual(s.reads.n, 0, 'checked without downloading');
  f.setContent(s.env({ v: 2, edited: 'by hand in Drive' }));   // size changes, description does not
  const c = J(s.ctx.psSave({}, { id: f.getId(), baseToken: a.file.token, text: s.env({ v: 3 }) }));
  assert.strictEqual(c.conflict, true, 'outside change detected'); assert.strictEqual(c.file.token, token(s, f.getId()));
  assert.strictEqual(J(s.ctx.psMeta({}, f.getId())).token, token(s, f.getId()));
});

test('board: sheet set-up is checked once, then the cached book is used; frozen formula files are read once', () => {
  const s = boardServer();
  const id = s.ctx.psBoardSave(A, { board: 'free', title: 'T', text: 'x', formula: SNAP() }).id;
  let opens = 0; const real = s.ctx.SpreadsheetApp.openById;
  s.ctx.SpreadsheetApp = { openById: k => { opens++; return real(k); } };
  let sheetLookups = 0; const gs = s.book.getSheetByName; s.book.getSheetByName = n => { sheetLookups++; return gs(n); };
  s.ctx.psBoardList(B, { board: 'free' }); const first = sheetLookups;
  s.ctx.psBoardList(B, { board: 'free' });
  assert.ok(sheetLookups - first <= 2, 'second request does not re-check every sheet: ' + (sheetLookups - first));
  let driveReads = 0; const gf = s.ctx.DriveApp.getFileById; s.ctx.DriveApp.getFileById = x => { driveReads++; return gf(x); };
  assert.strictEqual(J(s.ctx.psBoardGet(B, id)).formula.name, 'Broiler starter');
  assert.strictEqual(driveReads, 0, 'snapshot came from the cache (saved there when posted)');
  for (const k of Object.keys(s.cache)) if (k.startsWith('fj:')) delete s.cache[k];
  s.ctx.psBoardGet(B, id); s.ctx.psBoardGet(B, id);
  assert.strictEqual(driveReads, 1, 'read from Drive once, then cached');
  assert.ok(opens >= 1);
});
