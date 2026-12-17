/*
 * Tests for the Apps Script server (server/Code.gs + server/Board.gs), run in Node with mocked Google services.
 * Run: node --test tests/server.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const SRC = ['Code.gs', 'Board.gs'].map(f => fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8')).join('\n');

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
      sleep() {},
      DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => Array.from(crypto.createHash(alg).update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
    },
    MailApp: { sendEmail(m) { if (opts.mailFails) throw new Error('quota'); mails.push(m); }, getRemainingDailyQuota: () => 100 },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'admin@example.com' }) },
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
