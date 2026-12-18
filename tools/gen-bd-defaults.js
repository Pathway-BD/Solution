// writes server/BdDefaults.gs from server/bd_defaults_2026-12.json. Run: node tools/gen-bd-defaults.js .
const fs=require('fs'), path=require('path'), root=process.argv[2];
const pkg=JSON.parse(fs.readFileSync(path.join(root,'server/bd_defaults_2026-12.json'),'utf8'));
const code=`/*
 * PathwaySolution V4.9 – Bangladesh default formulas for NEW member accounts (broiler 4 phases, layer 5 phases).
 * Paste this file into the Apps Script project as a script file named "BdDefaults" (next to Code.gs and Board.gs).
 *
 * BD_DEFAULTS is generated from server/bd_defaults_2026-12.json – edit the JSON and regenerate, do not edit it here.
 * createMember_ (Code.gs) calls withBdDefaults_ after the V4.6.2 member filter, so only accounts made after this
 * update get the defaults. Existing members are never changed.
 */
const BD_DEFAULTS = ${JSON.stringify(pkg)};

/** Envelope text → the same with the defaults merged in (see addBdDefaults_). Returns the text unchanged if it is not JSON. */
function withBdDefaults_(text, opts) {
  let env; try { env = JSON.parse(text); } catch (e) { return text; }
  const d = env && env.data ? env.data : env;
  const log = addBdDefaults_(d, opts);
  memberSafeData_(d);   // the V4.6.2 rules still hold: only Pathway additives (plus choline chloride, soda), all at price 0, no customer data
  if (log.length) Logger.log('BD defaults: ' + log.join(' · '));
  return JSON.stringify(env);
}

/** Merges BD_DEFAULTS into data d. Adds only what is missing and never deletes or replaces anything, so it can run twice.
 *  opts.prices === false: leave prices alone (the "Blank prices" start). Returns a list of log lines. */
function addBdDefaults_(d, opts) {
  const P = BD_DEFAULTS, log = [], withPrices = !(opts && opts.prices === false);
  d.ingredients = d.ingredients || []; d.standards = d.standards || []; d.formulas = d.formulas || [];
  const byId = {}; d.ingredients.forEach(function (g) { byId[g.id] = g; });
  const need = {};
  P.formulas.forEach(function (f) { f.items.forEach(function (it) { need[it.ing] = true; }); });
  Object.keys(need).forEach(function (id) {
    if (byId[id]) return;
    const src = P.newIngredients.filter(function (g) { return g.id === id; })[0] || P.seedIngredients[id];
    if (!src) { log.push('no record for ingredient ' + id); return; }
    const g = JSON.parse(JSON.stringify(src)); g.supplier = g.supplier || ''; g.price = 0; g.nut = g.nut || {};
    d.ingredients.push(g); byId[id] = g; log.push('added ingredient ' + id + ' ' + g.name);
  });
  if (withPrices) Object.keys(P.prices).forEach(function (id) {
    const g = byId[id], p = P.prices[id]; if (!g) return;
    const cur = g.price;
    if (cur == null || cur === '' || !(+cur)) {   // never overwrite a price the master already has
      g.price = p.memberPrice; delete g.cur;
      if (!g.source) g.source = p.source + (p.date ? ' (' + p.date + ')' : '');
      if (p.estimate) g.est = true;
    }
  });
  const hasStd = {}; d.standards.forEach(function (s) { hasStd[s.id] = true; });
  P.standards.forEach(function (s) { if (!hasStd[s.id]) d.standards.push(JSON.parse(JSON.stringify(s))); });
  const hasF = {}; d.formulas.forEach(function (f) { hasF[f.id] = true; });
  d.formulas = P.formulas.filter(function (f) { return !hasF[f.id]; }).map(function (f) { return JSON.parse(JSON.stringify(f)); }).concat(d.formulas);
  // prices in the package are Tk: new members see Taka
  d.settings = d.settings || {}; d.settings.cur = d.settings.cur || { rates: [] }; d.settings.cur.display = 'BDT';
  return log;
}

/** Run once from the editor after deploying V4.9: compares the master data (0000) with the ingredient values the
 *  default formulas were made with. Changes nothing; the result is in the execution log. */
function checkBdDefaultsV49() {
  const out = [], f = newestJson_(folderOf_(MASTER_NO));
  if (!f) { Logger.log('No master data file.'); return ['No master data file.']; }
  const env = JSON.parse(readText_(f)), d = env.data || env, byId = {};
  (d.ingredients || []).forEach(function (g) { byId[g.id] = g; });
  Object.keys(BD_DEFAULTS.seedIngredients).forEach(function (id) {
    const s = BD_DEFAULTS.seedIngredients[id], g = byId[id];
    if (!g) { out.push(id + ' ' + s.name + ': not in the master data (it will be added for new members)'); return; }
    const keys = {}; Object.keys(s.nut || {}).concat(Object.keys(g.nut || {})).forEach(function (k) { keys[k] = true; });
    const diff = Object.keys(keys).filter(function (k) { return Math.abs((+((g.nut || {})[k]) || 0) - (+((s.nut || {})[k]) || 0)) > 1e-9; })
      .map(function (k) { return k + ' master ' + ((g.nut || {})[k] == null ? '–' : g.nut[k]) + ' / default ' + ((s.nut || {})[k] == null ? '–' : s.nut[k]); });
    if (diff.length) out.push(id + ' ' + g.name + ': ' + diff.join(', '));
  });
  if (!out.length) out.push('The master data matches: the default formulas will show the values in the report.');
  Logger.log(out.join('\\n'));
  return out;
}
`;
fs.writeFileSync(path.join(root,'server/BdDefaults.gs'),code);
