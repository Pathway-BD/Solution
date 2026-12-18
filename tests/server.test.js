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
