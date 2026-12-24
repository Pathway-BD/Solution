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
  ctx.who_ = s => (s === 'admin' ? { admin: true, no: 'admin', name: 'Administrator' } : { admin: false, no: '1001', name: 'Green Farm' });
  ctx.memberByNo_ = () => ({ no: '1001', name: 'Green Farm', email: 'farm@example.com' });
  ctx.upSheet_ = () => ({ appendRow: r => rows.push(r), getLastRow: () => rows.length + 1, getLastColumn: () => 10,
    getRange: () => ({ getValues: () => rows.map(r => r.slice()) }) });
  return { ctx, mails, rows };
}
const b64 = buf => Buffer.from(buf).toString('base64');
const XLSX = b64(Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(200, 1)]));

test('server: psUploadSend mails the file to the owner and logs it; rules and daily cap', () => {
  const { ctx, mails, rows } = server();
  const r = ctx.psUploadSend('s', { level: 'L2', note: 'Broiler starter', file: { name: 'my formula.xlsx', data: XLSX }, matrix: { name: 'mx.csv', data: b64('CP,ME\n1,2') } });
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
  assert.throws(() => ctx.psUploadSend('admin', { level: 'L1', text: 'x' }), /member account/);
  assert.strictEqual(mails.length, 2, 'refused files are not mailed');

  // daily cap: 5 per member in 24 hours
  for (let i = 0; i < 3; i++) ctx.psUploadSend('s', { level: 'L3', text: 'x' + i });
  assert.throws(() => ctx.psUploadSend('s', { level: 'L3', text: 'y' }), /up to 5 files in 24 hours/);
  rows.forEach(r => { r[0] = new Date(Date.now() - 25 * 3600 * 1000); });   // a day later
  assert.strictEqual(ctx.psUploadSend('s', { level: 'L3', text: 'z' }).left, 4);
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
            if (fn === 'psUploadSend') ok({ id: 'UABC', left: 4, email: true, level: a[1].level === 'L2' && !a[1].matrix ? 'L1' : a[1].level }); else bad(new Error('not stubbed: ' + String(fn))); }, 10); }; } }); };
      window.google = { script: { get run() { return run(); } } };
    });
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof viewUpload === 'function');
    await page.evaluate(() => { psSess.token = 't'; psSess.no = '1001'; psSess.role = 'member'; psSess.name = 'Green Farm';
      document.getElementById('psGate').classList.remove('on'); document.documentElement.classList.remove('nosess'); ui.view = 'upload'; render(); });
    assert.match(await page.textContent('.subtabs'), /Customer requests.*Ask Pathway/);
    assert.ok(await page.isDisabled('[data-act="upSend"]'), 'send waits for a level');
    assert.ok(await page.isDisabled('[data-act="upPick"]'), 'file waits for a level');
    assert.match(await page.textContent('.upw'), /What would you like to do\?.*Auto Formula.*Nutrient Check.*Consulting/s);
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
    await page.setInputFiles('#upFile', { name: 'starter.csv', mimeType: 'text/csv', buffer: Buffer.from('Maize,60\nSoya,35\n') });
    await page.waitForSelector('.upfile .upchip');
    assert.match(await page.textContent('.upfile .upchip'), /starter\.csv/);
    await page.click('[data-act="upPick"][data-slot="matrix"]');
    await page.setInputFiles('#upFile', { name: 'matrix.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK..') });
    await page.waitForSelector('.upmx .upchip');
    await page.fill('#upNote', 'Broiler starter, please check lysine');
    await page.click('[data-act="upSend"]');
    await page.waitForSelector('.updone');
    assert.match(await page.textContent('.updone'), /Thank you\. Your answer will be sent by email in about 30 minutes to 1 hour\./);
    const c = await page.evaluate(() => __calls.find(x => x.fn === 'psUploadSend').args[0]);
    assert.strictEqual(c.level, 'L2'); assert.strictEqual(c.note, 'Broiler starter, please check lysine');
    assert.strictEqual(c.file.name, 'starter.csv'); assert.strictEqual(c.matrix.name, 'matrix.xlsx'); assert.strictEqual(Buffer.from(c.file.data, 'base64').toString(), 'Maize,60\nSoya,35\n');
    // Consulting: other thank-you text
    await page.click('[data-act="upAgain"]');
    await page.click('[data-act="upLevel"][data-lv="L3"]');
    await page.fill('#upText', 'Maize 60');
    await page.click('[data-act="upSend"]');
    await page.waitForSelector('.updone');
    assert.match(await page.textContent('.updone'), /Thank you\. Our team will review your request and contact you about the consulting\./);
    assert.deepStrictEqual(errs, []);
  } finally { await browser.close(); }
});
