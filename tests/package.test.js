/*
 * Tests for the formula package export (index.html, V4.7).
 * Run: node --test tests/package.test.js
 *  1. The pure block between "// @pkg-begin" and "// @pkg-end" plus the no-library xlsx writer run in Node:
 *     sheet names, headers, totals and the zero-price flag.
 *  2. The written .xlsx is opened with python openpyxl (skipped if python3/openpyxl is missing).
 *  3. The real app runs in Chromium (skipped if playwright is missing): a formula is packaged through the app's own
 *     functions, and the version label follows Save version.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (a, b) => { const i = HTML.indexOf(a), j = HTML.indexOf(b, i); assert.ok(i >= 0 && j > i, 'markers ' + a); return HTML.slice(i, j); };

function loadPkg() {
  const src = cut('const CRC=(()=>', '/* ---------- RM Matrix: new, export, import') + '\n' + cut('// @pkg-begin', '// @pkg-end');
  const ctx = { TextEncoder, Blob, Uint8Array, Uint32Array, DataView, ArrayBuffer, Math, String, isFinite };
  vm.createContext(ctx);
  vm.runInContext(src + '\n;this.out={xlsxBlob,pkgSheets,pkgFileName,PKG_SHEETS};', ctx);
  return ctx.out;
}

const SAMPLE = {
  cur: 'USD',
  info: [['Formula name', 'Broiler Starter'], ['Customer', 'UAE Feed Co.'], ['Batch size (kg)', 1000], ['Version', 3], ['Status', 'Draft']],
  items: [
    { name: 'Maize', cat: 'Grains & meals', kg: 600, price: 0.3, nut: { ME: 3200, CP: 8.5 } },
    { name: 'Soya Meal', cat: 'Grains & meals', kg: 330, price: 0.5, nut: { ME: 2100, CP: 43 }, source: 'Supplier spec' },
    { name: 'Premix', cat: 'Feed mix', kg: 70, price: 0, nut: {}, est: true },
  ],
  nuts: [
    { k: 'ME', l: 'ME', u: 'kcal/kg', d: 0, v: 2763, min: 3000, max: null, status: 'Low', diff: -237 },
    { k: 'CP', l: 'Crude protein', u: '%', d: 3, v: 19.29, min: 18, max: 23, status: 'OK', diff: 1.29 },
    { k: 'CF', l: 'Crude fibre', u: '%', d: 3, v: 2.1, min: null, max: null, status: '', diff: null },
  ],
  mxNuts: [{ k: 'ME', u: 'kcal/kg' }, { k: 'CP', u: '%' }],
  basis: 'total',
};

test('package has the 4 sheets with fixed headers', () => {
  const P = loadPkg(), sh = P.pkgSheets(SAMPLE);
  assert.deepStrictEqual(Array.from(sh, s => s.name), ['Info', 'Formula', 'Nutrients', 'Matrix']);
  assert.deepStrictEqual(Array.from(P.PKG_SHEETS), ['Info', 'Formula', 'Nutrients', 'Matrix']);
  assert.deepStrictEqual(Array.from(sh[1].rows[0]), ['Ingredient', 'Inclusion kg', 'Inclusion %', 'Price (USD/kg)', 'Cost contribution (USD/t)', 'Flag']);
  assert.deepStrictEqual(Array.from(sh[2].rows[0]), ['Nutrient', 'Unit', 'Calculated', 'Target min', 'Target max', 'Difference', 'Status']);
  assert.deepStrictEqual(Array.from(sh[3].rows[0]), ['Ingredient', 'Category', 'Price (USD/kg)', 'ME (kcal/kg)', 'CP (%)', 'Basis', 'Source', 'Estimate']);
  assert.deepStrictEqual(Array.from(sh[0].rows[0]), ['Field', 'Value']);
});

test('formula totals: kg adds up to the batch, % to 100; zero price is flagged', () => {
  const sh = loadPkg().pkgSheets(SAMPLE)[1].rows, body = sh.slice(1, -1), total = sh[sh.length - 1];
  assert.strictEqual(body.length, 3);
  assert.deepStrictEqual(Array.from(body, r => r[0]), ['Maize', 'Soya Meal', 'Premix'], 'largest first');
  assert.ok(Math.abs(body.reduce((t, r) => t + r[1], 0) - 1000) < 1e-6);
  assert.ok(Math.abs(body.reduce((t, r) => t + r[2], 0) - 100) < 1e-3);
  assert.strictEqual(total[0], 'Total'); assert.strictEqual(total[1], 1000); assert.strictEqual(total[2], 100);
  assert.strictEqual(body[0][4], 180); // 600 kg/t × 0.30 USD/kg
  assert.strictEqual(total[4], 180 + 165);
  assert.strictEqual(body[2][5], 'Price 0'); assert.strictEqual(body[0][5], '');
  assert.match(total[5], /1 without price/);
});

test('nutrients: status and difference only where a limit exists', () => {
  const N = loadPkg().pkgSheets(SAMPLE)[2].rows;
  assert.deepStrictEqual(Array.from(N[1]), ['ME', 'kcal/kg', 2763, 3000, '', -237, 'Low']);
  assert.strictEqual(N[2][6], 'OK');
  assert.deepStrictEqual(Array.from(N[3]).slice(3), ['', '', '', '']);
});

test('matrix sheet lists only used ingredients, with basis, source and estimate', () => {
  const M = loadPkg().pkgSheets(SAMPLE)[3].rows;
  assert.strictEqual(M.length, 4);
  assert.deepStrictEqual(Array.from(M[2]), ['Soya Meal', 'Grains & meals', 0.5, 2100, 43, 'total', 'Supplier spec', '']);
  assert.strictEqual(M[3][3], ''); assert.strictEqual(M[3][7], 'Y');
});

test('file name: Customer_Formula_vN_YYYYMMDD.xlsx, unsafe characters removed', () => {
  const P = loadPkg();
  assert.strictEqual(P.pkgFileName('UAE Feed Co.', 'BR/ST "Starter"', 3, '2026-12-18'), 'UAE-Feed-Co._BRST-Starter_v3_20261218.xlsx');
  assert.strictEqual(P.pkgFileName('', '', 1, '2026-01-02'), 'NoCustomer_Formula_v1_20260102.xlsx');
});

const hasPy = spawnSync('python3', ['-c', 'import openpyxl'], { encoding: 'utf8' }).status === 0;
test('written .xlsx opens in openpyxl with the same values', { skip: !hasPy && 'python3 with openpyxl not found' }, async () => {
  const P = loadPkg(), blob = P.xlsxBlob(P.pkgSheets(SAMPLE));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-')), 'p.xlsx');
  fs.writeFileSync(file, Buffer.from(await blob.arrayBuffer()));
  const py = `import json,sys,openpyxl
wb=openpyxl.load_workbook(sys.argv[1])
print(json.dumps({n:[[c for c in r] for r in wb[n].iter_rows(values_only=True)] for n in wb.sheetnames}))`;
  const r = spawnSync('python3', ['-I', '-c', py, file], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const wb = JSON.parse(r.stdout);
  assert.deepStrictEqual(Object.keys(wb), ['Info', 'Formula', 'Nutrients', 'Matrix']);
  assert.strictEqual(wb.Formula[4][0], 'Total'); assert.strictEqual(wb.Formula[4][1], 1000);
  assert.strictEqual(wb.Formula[3][5], 'Price 0');
  assert.strictEqual(wb.Info[4][1], 3);
});

let pw = null; try { pw = require('playwright'); } catch (e) { /* optional */ }
test('in the app: package from a sample formula, version follows Save version', { skip: !pw && 'playwright not found', timeout: 60000 }, async () => {
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto('file://' + path.join(__dirname, '..', 'index.html'));
    await page.waitForFunction(() => typeof pkgData === 'function' && typeof S === 'object' && S && S.ingredients);
    const out = await page.evaluate(async () => {
      S.ingredients.find(g => g.id === 'f7').price = 36.84; // Tk/kg
      S.ingredients.find(g => g.id === 'f8').price = 61.4;
      const f = { id: 'tpkg', name: 'Test Starter', customer: 'Test Co', stage: 'Starter', type: 'Mash', date: '2026-12-18', status: 'active', standard: 'stdS', batchKg: 1000, balancer: 'f7',
        items: [{ ing: 'f7', kg: '' }, { ing: 'f8', kg: 330 }, { ing: 'f26', kg: 3 }], cost: {}, salePrice: 0, bagKg: 50 };
      S.formulas.push(f); cache = {};
      const before = fVer(f);
      const d = pkgData(f), sh = pkgSheets(d);
      S.archive = S.archive || []; S.archive.push(makeArch(f, { version: before.n })); cache = {};
      const saved = fVer(f);
      f.items[1].kg = 340; cache = {};
      const changed = fVer(f);
      const bytes = Array.from(new Uint8Array(await xlsxBlob(sh).arrayBuffer()));
      return { before, saved: { n: saved.n, saved: saved.saved }, changed: { n: changed.n, saved: changed.saved }, sh, cur: d.cur, bytes };
    });
    assert.deepStrictEqual(errs, []);
    assert.deepStrictEqual([out.before.n, out.before.saved], [1, false]);
    assert.deepStrictEqual(out.saved, { n: 1, saved: true });
    assert.deepStrictEqual(out.changed, { n: 2, saved: false });
    assert.strictEqual(out.cur, 'USD');
    const F = out.sh[1].rows, body = F.slice(1, -1), tot = F[F.length - 1];
    assert.ok(Math.abs(body.reduce((t, r) => t + r[1], 0) - 1000) < 1e-3, 'kg = batch');
    assert.ok(Math.abs(body.reduce((t, r) => t + r[2], 0) - 100) < 1e-2, '% = 100');
    assert.strictEqual(body.find(r => r[0] === 'Maize')[3], 0.3); // 36.84 Tk/kg at 122.80 Tk/USD
    assert.strictEqual(body.find(r => r[0] === 'Salt')[5], 'Price 0');
    assert.match(tot[5], /without price/);
    const info = Object.fromEntries(out.sh[0].rows.slice(1));
    assert.strictEqual(info['Raw material cost (USD/t)'], '', 'no cost total while a price is 0');
    assert.strictEqual(info.Version, 1);
    assert.deepStrictEqual(out.sh[3].rows.slice(1).map(r => r[0]).sort(), ['Maize', 'Salt', 'Soya Meal']);
    if (hasPy) {
      const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-')), 'app.xlsx');
      fs.writeFileSync(file, Buffer.from(out.bytes));
      const r = spawnSync('python3', ['-I', '-c', 'import sys,openpyxl;wb=openpyxl.load_workbook(sys.argv[1]);print(",".join(wb.sheetnames))', file], { encoding: 'utf8' });
      assert.strictEqual(r.stdout.trim(), 'Info,Formula,Nutrients,Matrix', r.stderr);
    }
  } finally { await browser.close(); }
});
