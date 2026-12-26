/**
 * PathwaySolution V4.6.2 – data server for the GitHub page (also still serves the page itself)
 *
 * How it works
 *  - The web app runs as the administrator (Execute as: Me). Members never see a Google
 *    permission screen and need no Google account. Nothing is shared with them on Drive.
 *  - All data stays in the administrator's Drive, one folder per member.
 *  - A member signs in with member number (or name) + password. The server checks the
 *    password (salted, hashed) and gives a session that opens only that member's folder.
 *  - Wrong passwords: 5 tries per member in 15 minutes, then that member is locked for 15 minutes.
 *  - The administrator signs in with "admin" + the admin password and sees every member.
 *  - V4.6: account requests from the sign-in page, and the member board (Notices, Free board).
 *  - V4.6.2: member data never carries other companies' additives or any additive price (memberSafeData_).
 *  - V4.6.1: applicants get an acknowledgement email; signing in with an ID that is still a Pending request
 *    says the request is under review instead of "Wrong member number or password".
 *    Their code is in Board.gs (a second file in this project).
 *
 * First time: set the admin password with setAdminPassword() (see 배포_안내.md).
 */

const ADMIN_LOGIN = 'admin';
const ADMIN_PASSWORD_SETUP = '';                          // type a password here ONLY to run setAdminPassword(), then clear it
// V4.3: members and the admin can change their own password and email (Settings → My account), and reset a
// forgotten password with a 6-digit code mailed to the email on file. Run authorizeMail() once in the editor and allow.
const ROOT_FOLDER_NAME = 'PathwaySolution_V4_members';
const V39_DATA_FILE_NAME = 'pathwaysolution-data.json';
const APP_TITLE = 'PathwaySolution';
const MAX_CHARS = 9 * 1024 * 1024;
const MASTER_NO = '0000';
const SESSION_SECONDS = 6 * 60 * 60;
const SESSION_LONG_SECONDS = 365 * 24 * 60 * 60;   // V4.12: "Keep me signed in" lasts 12 months
const MAX_FAILS = 5, LOCK_SECONDS = 15 * 60, GLOBAL_MAX_FAILS = 40;
const SESSION_ENDED = 'Your session has ended. Please sign in again.';
const MIN_PW = 8;
const CODE_SECONDS = 15 * 60, CODE_TRIES = 5;
const RESET_PER_MEMBER = 3, RESET_GLOBAL = 30, RESET_WINDOW = 60 * 60;   // codes mailed per member / in total per hour
const RESET_SENT = 'If this member number has an email address on file, a 6-digit code has been sent to it. It is valid for 15 minutes. No email? Please ask the administrator.';
const CODE_BAD = 'The code is wrong or has expired. Ask for a new code if needed.';

/* ---------------- page ---------------- */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle(APP_TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/* ---------------- API for the GitHub page (fetch POST, text/plain JSON) ---------------- */
function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fns = { psLogin: psLogin, psLogout: psLogout, psInfo: psInfo, psList: psList, psMeta: psMeta, psLoad: psLoad, psSave: psSave,
      psOpen: psOpen,   // V4.13: start-up in one request
      psAdminList: psAdminList, psAdminAdd: psAdminAdd, psAdminUpdate: psAdminUpdate, psAdminResetPw: psAdminResetPw,
      psAdminArchive: psAdminArchive, psAdminDelete: psAdminDelete,   // V4.11: archive paused members, then delete
      psAccount: psAccount, psChangePassword: psChangePassword, psSetEmail: psSetEmail, psResetRequest: psResetRequest, psResetConfirm: psResetConfirm,
      // V4.6 (Board.gs): account requests and the member board
      psSignupRequest: psSignupRequest, psAdminRequests: psAdminRequests, psAdminDecide: psAdminDecide,
      psBoardList: psBoardList, psBoardGet: psBoardGet, psBoardSave: psBoardSave, psBoardDelete: psBoardDelete,
      psCommentAdd: psCommentAdd, psCommentDelete: psCommentDelete,
      psRevisionAdd: psRevisionAdd,   // V4.10: suggested revision of a formula attached to a Free board post
      psUploadSend: psUploadSend,
      psUploadList: psUploadList, psUploadGet: psUploadGet, psUploadAnswer: psUploadAnswer, psUploadDecide: psUploadDecide, psUploadSetStatus: psUploadSetStatus, psBdStandards: psBdStandards, psReviewDraftsNow: psReviewDraftsNow, psRefDefaults: psRefDefaults, psAdminTrial: psAdminTrial, psTrialRequest: psTrialRequest, psTrialSignup: psTrialSignup, psSetAvatar: psSetAvatar };   // V4.45: trial accounts   // V4.17: AI Review   // V4.16 (Board.gs): a member sends a file for review to the owner's Gmail
    if (typeof req.fn !== 'string' || !Object.prototype.hasOwnProperty.call(fns, req.fn)) throw new Error('Unknown request.');
    out = { ok: true, result: fns[req.fn].apply(null, Array.isArray(req.args) ? req.args : []) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- login ---------------- */
/** V4.12: remember = true ("Keep me signed in") makes the sign-in last 12 months; otherwise 6 hours. */
function psLogin(input, password, remember) {
  const typed = String(input || '').trim().toLowerCase();
  const pw = String(password || '');
  if (!typed || !pw) throw new Error('Enter your member number and password.');
  const cache = CacheService.getScriptCache();
  if (+(cache.get('fail:all') || 0) >= GLOBAL_MAX_FAILS) throw new Error('Too many wrong passwords. Please try again in 15 minutes.');
  const props = PropertiesService.getScriptProperties();

  if (typed === ADMIN_LOGIN) {
    const a = JSON.parse(props.getProperty('admin') || 'null');
    if (!a) throw new Error('The administrator password is not set yet.');
    checkLock_(cache, 'admin');
    if (!pwOk_(pw, a)) { fail_(cache, 'admin'); throw new Error('Wrong member number or password.'); }
    cache.remove('fail:admin');
    const token = newSession_({ role: 'admin', no: '', v: a.v }, remember === true);
    return { role: 'admin', user: 'admin', token: token, members: adminList_() };
  }
  const m = allMembers_().filter(function (x) {
    return x.no !== MASTER_NO && (x.no.toLowerCase() === typed || x.name.toLowerCase() === typed);
  })[0];
  const key = m ? m.no.toLowerCase() : 'x:' + typed;
  checkLock_(cache, key);
  if (!m && hasPendingRequest_(typed)) { fail_(cache, key); throw new Error(PENDING_LOGIN); }   // V4.6.1
  if (!m || !m.pw || !pwOk_(pw, m.pw)) { fail_(cache, key); throw new Error('Wrong member number or password.'); }
  if (m.trial && !m.trial.start) { m.trial.start = Date.now(); putMember_(m); }   // V4.45: the trial clock starts at the first sign-in
  if (trialEnded_(m)) { cache.remove('fail:' + key); throw new Error(TRIAL_ENDED); }
  if (!m.active) throw new Error('This member account is paused. Please contact the administrator.');
  cache.remove('fail:' + key);
  noteVisit_(m.no, Date.now());   // V4.8: last sign-in and sign-in count
  const token = newSession_({ role: 'member', no: m.no, v: m.pw.v }, remember === true);
  if (!avOk_(m.av)) putMember_(m);   // V4.53: members from before profile icons get one now
  return { role: 'member', user: m.no, token: token, member: { no: m.no, name: m.name, trial: trialInfo_(m), av: m.av } };
}

function psLogout(sess) {
  if (sess && sess.token) { CacheService.getScriptCache().remove('s:' + sess.token); revokeToken_(String(sess.token)); }
  return true;
}

/* ---------------- data calls (every call is checked again) ---------------- */
function psInfo(sess) {
  const c = ctx_(sess);
  return { user: c.admin ? 'admin' : c.member.no, folder: c.member.no + ' · ' + c.member.name, role: c.admin ? 'admin' : 'member' };
}

function psList(sess) {
  const c = ctx_(sess);
  const out = [];
  const it = c.folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (!/\.json$/i.test(f.getName()) || f.isTrashed()) continue;
    const d = readDesc_(f);
    out.push({ id: f.getId(), name: f.getName(), savedAt: d.savedAt || f.getLastUpdated().getTime(), savedBy: d.savedBy || '' });
  }
  out.sort(function (a, b) { return b.savedAt - a.savedAt; });
  return out;
}

function psMeta(sess, id) {
  const c = ctx_(sess);
  return metaFast_(fileIn_(c.folder, id));
}

/** V4.13: everything the page needs at start-up in one request (each request costs about a second).
 *  p = {id, token}: the file this browser had open and the version it holds. Returns {user, folder, file, text}:
 *  text only when the browser does not have that version yet. Without a usable id, the newest file is opened. */
function psOpen(sess, p) {
  const c = ctx_(sess);
  p = p || {};
  const out = { user: c.admin ? 'admin' : c.member.no, folder: c.member.no + ' · ' + c.member.name, file: null, text: null };
  let f = null;
  // V4.47.1: a file that is no longer a .json data file (a re-seed backup, a renamed copy) is not opened: the newest data file is
  if (p.id) { try { f = fileIn_(c.folder, p.id); if (f.isTrashed() || !/\.json$/i.test(f.getName())) f = null; } catch (e) { f = null; } }
  if (f) {
    out.file = metaFast_(f);
    if (out.file.token !== String(p.token || '')) { out.text = readText_(f); out.file = metaOf_(f, out.text); }
    return out;
  }
  f = newestJson_(c.folder);
  if (f) { out.text = readText_(f); out.file = metaOf_(f, out.text); out.newest = true; }
  return out;
}

function psLoad(sess, id) {
  const c = ctx_(sess);
  const f = fileIn_(c.folder, id);
  const text = readText_(f);
  const m = metaOf_(f, text);
  m.text = text;
  return m;
}

function psSave(sess, req) {
  const c = ctx_(sess);
  if (!req || typeof req.text !== 'string') throw new Error('Nothing to save.');
  if (req.text.length > MAX_CHARS) throw new Error('The data is too large for one Drive file.');
  let env;
  try { env = JSON.parse(req.text); } catch (e) { throw new Error('The data could not be read (not valid JSON).'); }
  if (!env || env.app !== 'PathwaySolution' || !env.data ||
      !Array.isArray(env.data.ingredients) || !Array.isArray(env.data.formulas)) {
    throw new Error('This is not PathwaySolution data.');
  }
  const by = c.admin ? 'admin' : c.member.no + ' ' + c.member.name;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Drive is busy with another save. Please try again in a few seconds.');
  try {
    const now = Date.now();
    // V4.13: compact JSON (smaller file, faster to load); the version token is kept in the file description,
    // so the conflict check and start-up do not have to download the whole file
    const text = JSON.stringify({
      app: 'PathwaySolution', schema: env.schema, appVersion: env.appVersion, build: env.build,
      exportedAt: env.exportedAt, exportedBy: env.exportedBy, member: c.member.no,
      savedBy: by, savedAt: new Date(now).toISOString(), data: env.data
    });
    let f;
    if (req.id) {
      f = fileIn_(c.folder, req.id);
      if (!/\.json$/i.test(f.getName())) throw new Error('This data was replaced on the server. Please reload the page to open the current data.');   // V4.47.1
      if (!req.force) {
        const cur = metaFast_(f);
        if (cur.token !== req.baseToken) return { ok: false, conflict: true, file: cur };
      }
      f.setContent(text);
    } else {
      f = c.folder.createFile(uniqueName_(c.folder, cleanName_(req.name)), text, 'application/json');
    }
    const tok = token_(text);
    f.setDescription(JSON.stringify({ savedBy: by, savedAt: now, size: f.getSize(), token: tok }));
    try { CacheService.getScriptCache().put('ls:' + c.member.no.toLowerCase(), JSON.stringify({ savedAt: now, savedBy: by }), SESSION_SECONDS); } catch (e) {}
    return { ok: true, file: { id: f.getId(), name: f.getName(), token: tok, savedAt: now, savedBy: by } };
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- admin ---------------- */
function psAdminList(sess) { requireAdmin_(sess); return adminList_(); }

/** {no, name, email, password, from:'master'|'blank', blank:'<envelope text>'} → {members, password} */
function psAdminAdd(sess, p) {
  requireAdmin_(sess);
  let password = String((p && p.password) || '');
  if (password && password.length < 6) throw new Error('Password: at least 6 characters (or leave it empty to make one).');
  if (!password) password = randomPw_();
  const no = createMember_(p, hashPw_(password, 1));
  return { members: adminList_(), password: password, no: no };
}

/** V4.6: makes a member with a folder and starting data. Used by "Add a member" and by approving an account request.
 *  p = {no, name, email, from:'master'|'blank', blank:'<envelope text>'}, pwRec = hashPw_() record. Returns the member number. */
function createMember_(p, pwRec) {
  const no = cleanNo_(p && p.no), name = String((p && p.name) || '').trim().slice(0, 80);
  const email = String((p && p.email) || '').trim().slice(0, 120);
  if (!no) throw new Error('Member number: use letters, digits or - only (max 20).');
  if (no === MASTER_NO || no.toLowerCase() === ADMIN_LOGIN) throw new Error(no + ' is reserved.');
  if (!name) throw new Error('Enter the member name.');
  if (name.toLowerCase() === ADMIN_LOGIN) throw new Error('This name is reserved.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again.');
  try {
    const all = allMembers_();
    if (all.some(function (x) { return x.no.toLowerCase() === no.toLowerCase(); })) throw new Error('Member number ' + no + ' already exists.');
    if (all.some(function (x) { return x.name.toLowerCase() === name.toLowerCase(); })) throw new Error('A member with this name already exists.');
    const text = memberStartText_(p);
    const folder = root_().createFolder(no + ' - ' + cleanName_(name).replace(/\.json$/, ''));
    const now = Date.now();
    const f = folder.createFile('data.json', stamp_(text, no, 'admin', now), 'application/json');
    f.setDescription(JSON.stringify({ savedBy: 'admin', savedAt: now, size: f.getSize() }));
    putMember_({ no: no, name: name, email: email, active: true, folderId: folder.getId(), created: now, pw: pwRec });
    return no;
  } finally { lock.releaseLock(); }
}

/** The starting data of a new member: a copy of the master data (or the blank start), member-safe, with the Bangladesh defaults. */
function memberStartText_(p) {
  let text = null;
  if (p.from !== 'blank') { const mf = newestJson_(folderOf_(MASTER_NO)); if (mf) text = readText_(mf); }
  if (!text) text = typeof p.blank === 'string' ? p.blank : null;
  if (!text) throw new Error('No starting data found.');
  text = memberSafeText_(text);   // V4.6.2: members get only our own additives, all additive prices 0
  return withBdDefaults_(text, { prices: p.from !== 'blank' });   // V4.9 (BdDefaults.gs): Bangladesh default formulas, prices in Tk
}

function psAdminUpdate(sess, p) {
  requireAdmin_(sess);
  const m = memberByNo_(p && p.no);
  if (!m || m.no === MASTER_NO) throw new Error('Member not found.');
  if (p.name != null) {
    const n = String(p.name).trim().slice(0, 80);
    if (!n) throw new Error('Enter the member name.');
    if (allMembers_().some(function (x) { return x.no !== m.no && x.name.toLowerCase() === n.toLowerCase(); })) throw new Error('A member with this name already exists.');
    m.name = n;
  }
  if (p.email != null) m.email = String(p.email).trim().slice(0, 120);
  if (p.active != null) {
    if (p.active && m.archived) throw new Error('Restore ' + m.no + ' from the archive first.');
    m.active = !!p.active;
  }
  putMember_(m);
  return { members: adminList_() };
}

/** V4.11: p = {no, archived: true|false}. Only a paused member can be archived. An archived member stays paused
 *  (cannot sign in) and keeps all data; restoring puts it back in the list as paused. */
function psAdminArchive(sess, p) {
  requireAdmin_(sess);
  const m = memberByNo_(p && p.no);
  if (!m || m.no === MASTER_NO) throw new Error('Member not found.');
  if (p.archived) {
    if (m.active) throw new Error('Pause ' + m.no + ' first. Only paused members can be archived.');
    if (!m.archived) m.archived = Date.now();
  } else delete m.archived;
  putMember_(m);
  return { members: adminList_() };
}

/** V4.11: p = {no, confirm: the member number typed again}. Only an archived member can be deleted.
 *  The member record and sign-in count are removed (the number can be used again); the member's Drive folder goes to
 *  the Drive trash, where the owner can restore it for 30 days. Board posts keep the author's name. */
function psAdminDelete(sess, p) {
  requireAdmin_(sess);
  const m = memberByNo_(p && p.no);
  if (!m || m.no === MASTER_NO) throw new Error('Member not found.');
  if (!m.archived) throw new Error('Archive ' + m.no + ' first. Only archived members can be deleted.');
  if (String((p && p.confirm) || '').trim().toLowerCase() !== m.no.toLowerCase()) throw new Error('Type the member number ' + m.no + ' to confirm.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again.');
  let trashed = false;
  try {
    try { if (m.folderId) { DriveApp.getFolderById(m.folderId).setTrashed(true); trashed = true; } } catch (e) { Logger.log('Folder of ' + m.no + ' not trashed: ' + e); }
    const props = PropertiesService.getScriptProperties(), k = m.no.toLowerCase();
    props.deleteProperty('m:' + k);
    props.deleteProperty('v:' + k);
    CacheService.getScriptCache().remove('fail:' + k);
  } finally { lock.releaseLock(); }
  return { members: adminList_(), deleted: m.no, trashed: trashed };
}

/** New password for a member (typed by the admin, or made here). Old sessions end. */
function psAdminResetPw(sess, p) {
  requireAdmin_(sess);
  const m = memberByNo_(p && p.no);
  if (!m || m.no === MASTER_NO) throw new Error('Member not found.');
  let password = String((p && p.password) || '');
  if (password && password.length < 6) throw new Error('Password: at least 6 characters (or leave it empty to make one).');
  if (!password) password = randomPw_();
  m.pw = hashPw_(password, ((m.pw && m.pw.v) || 0) + 1);
  putMember_(m);
  CacheService.getScriptCache().remove('fail:' + m.no.toLowerCase());
  return { members: adminList_(), password: password, no: m.no };
}

/* ---------------- my account (V4.3) ---------------- */
/** The signed-in person's own account: the admin's, or the member's. */
function me_(sess) {
  const s = session_(sess);
  const props = PropertiesService.getScriptProperties();
  if (s.role === 'admin') {
    const a = JSON.parse(props.getProperty('admin') || 'null');
    if (!a || a.v !== s.v) throw new Error(SESSION_ENDED);
    return { admin: true, s: s, rec: a };
  }
  const m = memberByNo_(s.no);
  if (!m || m.no === MASTER_NO || !m.pw || m.pw.v !== s.v) throw new Error(SESSION_ENDED);
  if (trialEnded_(m)) throw new Error(TRIAL_ENDED);
  if (!m.active) throw new Error('This member account is paused. Please contact the administrator.');
  return { admin: false, s: s, rec: m };
}
function psAccount(sess) {
  const c = me_(sess);
  if (c.admin) return { role: 'admin', no: ADMIN_LOGIN, name: 'Administrator', email: PropertiesService.getScriptProperties().getProperty('adminEmail') || '' };
  if (!avOk_(c.rec.av)) putMember_(c.rec);
  return { role: 'member', no: c.rec.no, name: c.rec.name, email: c.rec.email || '', trial: trialInfo_(c.rec), av: c.rec.av };
}
/* ---------------- V4.53: profile icons ----------------
 * Each member has an icon and a colour, stored as "icon.colour" (indexes into the page's lists): AV_ICONS × AV_COLORS
 * combinations. A new member (any way it is made: admin, request, trial) gets a random one that no other member has, if
 * there is one left; members from before get theirs the next time their record is saved, they sign in or post. */
const AV_ICONS = 85, AV_COLORS = 20;   // V4.56: 85 (egg, goat, two-hump camel, shrimp, fish added at the end)
const AV_RETIRED = { 7: 1, 22: 1, 25: 1, 33: 1, 34: 1, 43: 1, 58: 1, 61: 1, 62: 1, 74: 1 };   // V4.54/V4.55: retired icons (pig, snail, snake, shark, crocodile, bat, mushroom, lightning, fire, chili); a member who has one gets a new one at random
function avOk_(v) { const m = /^(\d{1,3})\.(\d{1,2})$/.exec(String(v || '')); return !!m && +m[1] < AV_ICONS && +m[2] < AV_COLORS && !AV_RETIRED[+m[1]]; }
function avPick_(used) {
  const free = [];
  for (let i = 0; i < AV_ICONS; i++) if (!AV_RETIRED[i]) for (let c = 0; c < AV_COLORS; c++) if (!used[i + '.' + c]) free.push(i + '.' + c);
  // prefer an icon nobody has yet, so two members differ by more than the colour
  const iu = {}; Object.keys(used).forEach(function (k) { iu[k.split('.')[0]] = 1; });
  const fresh = free.filter(function (k) { return !iu[k.split('.')[0]]; });
  const L = fresh.length ? fresh : free;
  return L.length ? L[Math.floor(Math.random() * L.length)] : '0.' + Math.floor(Math.random() * AV_COLORS);
}
function avUsed_(exceptNo) {
  const used = {}, p = PropertiesService.getScriptProperties().getProperties();
  Object.keys(p).forEach(function (k) { if (k.indexOf('m:') !== 0 || k === 'm:' + String(exceptNo || '').toLowerCase()) return;
    try { const x = JSON.parse(p[k]); if (x && avOk_(x.av)) used[x.av] = 1; } catch (e) {} });
  return used;
}
/** The icon of a member number for the board ("admin" for the administrator); gives one to a member who has none. */
function avOfNo_(no, memo) {
  no = String(no || ''); if (!no) return '';
  if (no === ADMIN_LOGIN) return 'admin';
  if (memo && memo[no] != null) return memo[no];
  let m = memberByNo_(no), v = '';
  if (m) { if (!avOk_(m.av)) putMember_(m); v = m.av || ''; }
  if (memo) memo[no] = v;
  return v;
}
/** p = {av:"icon.colour"}: the member's own choice (any combination, also one another member has). */
function psSetAvatar(sess, p) {
  const c = me_(sess), v = String(p && p.av || '');
  if (!avOk_(v)) throw new Error('Pick an icon and a colour.');
  if (c.admin) throw new Error('The administrator always shows the Pathway mark.');
  c.rec.av = v; putMember_(c.rec);
  return { av: v };
}
/** Checks the current password the same way as sign-in (counts wrong tries, locks after 5). */
function checkOwnPw_(c, pw) {
  const cache = CacheService.getScriptCache();
  const key = c.admin ? 'admin' : c.rec.no.toLowerCase();
  checkLock_(cache, key);
  if (!pwOk_(String(pw || ''), c.admin ? c.rec : c.rec.pw)) { fail_(cache, key); throw new Error('The current password is wrong.'); }
  cache.remove('fail:' + key);
}
function newPwCheck_(pw) {
  pw = String(pw || '');
  if (pw.length < MIN_PW) throw new Error('New password: at least ' + MIN_PW + ' characters.');
  if (pw.length > 100) throw new Error('New password: at most 100 characters.');
  return pw;
}
/** Change your own password. Every other session of this account ends; this tab gets a new session. */
function psChangePassword(sess, oldPw, newPw) {
  const c = me_(sess);
  const pw = newPwCheck_(newPw);
  checkOwnPw_(c, oldPw);
  if (pwOk_(pw, c.admin ? c.rec : c.rec.pw)) throw new Error('The new password is the same as the current one.');
  const props = PropertiesService.getScriptProperties();
  const cache = CacheService.getScriptCache();
  cache.remove('s:' + String(sess.token));
  const keep = !!c.s.rem;   // this tab keeps the same kind of sign-in; all others end (the password version changes)
  if (c.admin) {
    const rec = hashPw_(pw, (c.rec.v || 0) + 1);
    props.setProperty('admin', JSON.stringify(rec));
    return { token: newSession_({ role: 'admin', no: '', v: rec.v }, keep) };
  }
  const m = c.rec;
  m.pw = hashPw_(pw, ((m.pw && m.pw.v) || 0) + 1);
  putMember_(m);
  return { token: newSession_({ role: 'member', no: m.no, v: m.pw.v }, keep) };
}
/** Change your own email (used for "Forgot password"). Needs the current password. */
function psSetEmail(sess, pw, email) {
  const c = me_(sess);
  const e = String(email || '').trim().slice(0, 120);
  if (e && !EMAIL_RE.test(e)) throw new Error('Enter a valid email address (or leave it empty).');
  checkOwnPw_(c, pw);
  if (c.admin) PropertiesService.getScriptProperties().setProperty('adminEmail', e);
  else { c.rec.email = e; putMember_(c.rec); }
  return psAccount(sess);
}
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[A-Za-z]{2,}$/;

/* ---------------- forgot password (V4.3) ---------------- */
/** Step 1: mail a 6-digit code to the email on file. Always gives the same answer. */
function psResetRequest(input) {
  const typed = String(input || '').trim().toLowerCase().slice(0, 80);
  if (!typed) throw new Error('Enter your member number.');
  const cache = CacheService.getScriptCache();
  const started = Date.now();
  const all = +(cache.get('rq:all') || 0);
  if (all >= RESET_GLOBAL) throw new Error('Too many code requests. Please try again in an hour.');
  cache.put('rq:all', String(all + 1), RESET_WINDOW);
  const key = typed === ADMIN_LOGIN ? 'admin' : typed;
  const n = +(cache.get('rq:' + key) || 0);
  if (n < RESET_PER_MEMBER) {
    cache.put('rq:' + key, String(n + 1), RESET_WINDOW);
    const t = resetTarget_(typed);
    if (t && t.email && EMAIL_RE.test(t.email)) {
      const code = ('00000' + secureInt_(1000000)).slice(-6);
      const salt = Utilities.getUuid();
      cache.put('rc:' + t.key, JSON.stringify({ salt: salt, hash: codeHash_(code, salt), tries: 0, exp: Date.now() + CODE_SECONDS * 1000 }), CODE_SECONDS);
      try {
        MailApp.sendEmail({
          to: t.email, name: APP_TITLE, subject: APP_TITLE + ' password reset code: ' + code,
          body: 'Your ' + APP_TITLE + ' password reset code for member ' + t.label + ' is:\n\n    ' + code + '\n\n' +
                'Enter it on the sign-in page under "Forgot password?" within 15 minutes.\n' +
                'If you did not ask for this, you can ignore this email; your password has not changed.'
        });
      } catch (e) { cache.remove('rc:' + t.key); Logger.log('Reset mail failed: ' + e); }
    }
  }
  const wait = 2500 - (Date.now() - started);      // same answer time whether or not a mail was sent
  if (wait > 0) Utilities.sleep(wait);
  return { message: RESET_SENT };
}
/** Step 2: code + new password. */
function psResetConfirm(input, code, newPw) {
  const typed = String(input || '').trim().toLowerCase().slice(0, 80);
  const pw = newPwCheck_(newPw);
  const cache = CacheService.getScriptCache();
  const gk = 'rcfail:all';
  if (+(cache.get(gk) || 0) >= GLOBAL_MAX_FAILS) throw new Error('Too many wrong codes. Please try again in 15 minutes.');
  const t = resetTarget_(typed);
  const key = t ? t.key : 'x:' + typed;
  const raw = t ? cache.get('rc:' + key) : null;
  const rec = raw ? JSON.parse(raw) : null;
  const c = String(code || '').replace(/\s/g, '');
  const okCode = rec && rec.exp > Date.now() && rec.tries < CODE_TRIES && /^\d{6}$/.test(c) && codeHash_(c, rec.salt) === rec.hash;
  if (!okCode) {
    cache.put(gk, String(+(cache.get(gk) || 0) + 1), LOCK_SECONDS);
    if (rec) {
      rec.tries++;
      if (rec.tries >= CODE_TRIES || rec.exp <= Date.now()) cache.remove('rc:' + key);
      else cache.put('rc:' + key, JSON.stringify(rec), Math.max(1, Math.ceil((rec.exp - Date.now()) / 1000)));
    }
    Utilities.sleep(700);
    throw new Error(CODE_BAD);
  }
  cache.remove('rc:' + key);
  const props = PropertiesService.getScriptProperties();
  if (t.admin) {
    const old = JSON.parse(props.getProperty('admin') || 'null');
    props.setProperty('admin', JSON.stringify(hashPw_(pw, ((old && old.v) || 0) + 1)));
  } else {
    const m = memberByNo_(t.no);
    m.pw = hashPw_(pw, ((m.pw && m.pw.v) || 0) + 1);
    putMember_(m);
  }
  cache.remove('fail:' + key);
  return { message: 'Your password has been changed. Sign in with the new password.' };
}
/** Who a reset is for: the admin (only with an admin email set) or an active member with an email. */
function resetTarget_(typed) {
  if (!typed) return null;
  const props = PropertiesService.getScriptProperties();
  if (typed === ADMIN_LOGIN) {
    const a = JSON.parse(props.getProperty('admin') || 'null');
    const e = props.getProperty('adminEmail') || '';
    return a && e ? { admin: true, key: 'admin', email: e, label: ADMIN_LOGIN } : null;
  }
  const m = memberByNo_(typed);
  if (!m || m.no === MASTER_NO || !m.active || !m.pw) return null;
  return { admin: false, no: m.no, key: m.no.toLowerCase(), email: m.email || '', label: m.no };
}
function codeHash_(code, salt) { return derive_(String(code), String(salt)); }
function secureInt_(max) {
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now(), Utilities.Charset.UTF_8);
  let n = 0; for (let i = 0; i < 6; i++) n = n * 256 + (b[i] & 255);
  return n % max;
}

/* ---------------- run from the editor ---------------- */
/** Creates the member folder and master data (safe to run again). */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let root;
  try { root = DriveApp.getFolderById(props.getProperty('rootId')); } catch (e) { root = null; }
  if (!root) { root = DriveApp.createFolder(ROOT_FOLDER_NAME); props.setProperty('rootId', root.getId()); }
  if (!memberByNo_(MASTER_NO)) {
    const folder = root.createFolder(MASTER_NO + ' - Master (admin only)');
    const it = DriveApp.getFilesByName(V39_DATA_FILE_NAME);
    const src = it.hasNext() ? it.next() : null;
    if (src) {
      const now = Date.now();
      const f = folder.createFile('master.json', stamp_(readText_(src), MASTER_NO, 'admin', now), 'application/json');
      f.setDescription(JSON.stringify({ savedBy: 'admin', savedAt: now, size: f.getSize() }));
    }
    putMember_({ no: MASTER_NO, name: 'Master data', email: '', active: true, folderId: folder.getId(), created: Date.now() });
  }
  // V4.0 → V4.1: members no longer get Drive access; take back old folder shares
  allMembers_().forEach(function (m) {
    try {
      const folder = DriveApp.getFolderById(m.folderId);
      folder.getEditors().forEach(function (u) { folder.removeEditor(u); });
      folder.getViewers().forEach(function (u) { folder.removeViewer(u); });
    } catch (e) {}
  });
  Logger.log('Ready. Folder: ' + root.getUrl());
}

/** V4.3: run once and allow, so the web app may send reset-code emails. */
function authorizeMail() {
  Logger.log('Mail is allowed. Emails left today: ' + MailApp.getRemainingDailyQuota());
}

function setAdminPassword() {
  const pw = String(ADMIN_PASSWORD_SETUP || '');
  if (pw.length < 8) throw new Error('Type a password of at least 8 characters in ADMIN_PASSWORD_SETUP, run this again, then clear it.');
  const props = PropertiesService.getScriptProperties();
  const old = JSON.parse(props.getProperty('admin') || 'null');
  props.setProperty('admin', JSON.stringify(hashPw_(pw, ((old && old.v) || 0) + 1)));
  CacheService.getScriptCache().remove('fail:admin');
  Logger.log('Admin password saved. Now delete the password from ADMIN_PASSWORD_SETUP and save the file.');
}

/** Easiest way: run this once. It makes a new admin password and shows it in the log
 *  (View > Logs / Execution log). Write it down; old admin sessions end. */
function makeAdminPassword() {
  const pw = randomPw_();
  const props = PropertiesService.getScriptProperties();
  const old = JSON.parse(props.getProperty('admin') || 'null');
  props.setProperty('admin', JSON.stringify(hashPw_(pw, ((old && old.v) || 0) + 1)));
  CacheService.getScriptCache().remove('fail:admin');
  CacheService.getScriptCache().remove('fail:all');
  Logger.log('New admin password: ' + pw + '   (sign in with "admin" and this password)');
}

/* ---------------- helpers ---------------- */
/* V4.12: sessions are signed tokens: <payload>.<HMAC-SHA256 hex>. The payload holds role, member no., password
   version and expiry, so a sign-in can last 12 months (the script cache keeps nothing longer than 6 hours).
   A sign-in ends when it expires, on sign-out (the token is listed as revoked until it would have expired) and
   for every device when the password changes (the password version no longer matches). Tokens made before
   V4.12 (64 hex characters, kept in the cache) still work until their 6 hours are over. */
function newSession_(s, remember) {
  const p = { r: s.role, n: s.no || '', v: s.v, k: remember ? 1 : 0, e: Date.now() + (remember ? SESSION_LONG_SECONDS : SESSION_SECONDS) * 1000 };
  const body = Utilities.base64EncodeWebSafe(JSON.stringify(p)).replace(/=+$/, '');
  return body + '.' + sign_(body);
}
function session_(sess) {
  const t = sess && String(sess.token || '');
  if (/^[0-9a-f]{64}$/.test(t)) {   // before V4.12
    const raw = CacheService.getScriptCache().get('s:' + t);
    if (!raw) throw new Error(SESSION_ENDED);
    return JSON.parse(raw);
  }
  const m = /^([A-Za-z0-9_-]{10,600})\.([0-9a-f]{64})$/.exec(t);
  if (!m || sign_(m[1]) !== m[2]) throw new Error(SESSION_ENDED);
  let p = null;
  try { const b = m[1] + '==='.slice((m[1].length + 3) % 4); p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString()); } catch (e) {}
  if (!p || !(+p.e > Date.now()) || isRevoked_(m[2])) throw new Error(SESSION_ENDED);
  return { role: p.r, no: p.n, v: p.v, rem: p.k === 1, exp: +p.e };
}
/** HMAC-SHA256 with a random key made once and kept in the script properties. */
function sign_(text) {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('sessKey');
  if (!key) {
    const lock = LockService.getScriptLock(); lock.tryLock(10000);
    try { key = props.getProperty('sessKey'); if (!key) { key = (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); props.setProperty('sessKey', key); } }
    finally { try { lock.releaseLock(); } catch (e) {} }
  }
  return Utilities.computeHmacSha256Signature(text, key).map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
/** Signed-out tokens: script property 'srv' = {first 32 hex of the signature: expiry ms}; expired entries are dropped. */
function revokeToken_(t) {
  const m = /^[A-Za-z0-9_-]{10,600}\.([0-9a-f]{64})$/.exec(t); if (!m) return;
  let exp = 0; try { exp = session_({ token: t }).exp; } catch (e) { return; }   // already invalid: nothing to do
  const props = PropertiesService.getScriptProperties(), now = Date.now();
  let r = {}; try { r = JSON.parse(props.getProperty('srv') || '{}') || {}; } catch (e) {}
  Object.keys(r).forEach(function (k) { if (!(r[k] > now)) delete r[k]; });
  r[m[1].slice(0, 32)] = exp;
  props.setProperty('srv', JSON.stringify(r));
}
function isRevoked_(sig) {
  const t = PropertiesService.getScriptProperties().getProperty('srv');
  if (!t) return false;
  try { return Object.prototype.hasOwnProperty.call(JSON.parse(t), sig.slice(0, 32)); } catch (e) { return false; }
}
function requireAdmin_(sess) {
  const s = session_(sess);
  const a = JSON.parse(PropertiesService.getScriptProperties().getProperty('admin') || 'null');
  if (s.role !== 'admin' || !a || a.v !== s.v) throw new Error(s.role === 'admin' ? SESSION_ENDED : 'Administrator only.');
  return s;
}
/** Whose folder this call may touch: admin any member, a member only their own. */
function ctx_(sess) {
  const s = session_(sess);
  const no = String((sess && sess.no) || '').trim();
  if (s.role === 'admin') {
    requireAdmin_(sess);
    const m = memberByNo_(no);
    if (!m) throw new Error('Member not found.');
    return { admin: true, member: m, folder: DriveApp.getFolderById(m.folderId) };
  }
  const m = memberByNo_(s.no);
  if (!m || m.no === MASTER_NO || m.no !== no || !m.pw || m.pw.v !== s.v) throw new Error(SESSION_ENDED);
  if (trialEnded_(m)) throw new Error(TRIAL_ENDED);
  if (!m.active) throw new Error('This member account is paused. Please contact the administrator.');
  return { admin: false, member: m, folder: DriveApp.getFolderById(m.folderId) };
}
function checkLock_(cache, key) {
  if (+(cache.get('fail:' + key) || 0) >= MAX_FAILS) throw new Error('Too many wrong passwords. Please try again in 15 minutes.');
}
function fail_(cache, key) {
  cache.put('fail:' + key, String(+(cache.get('fail:' + key) || 0) + 1), LOCK_SECONDS);
  cache.put('fail:all', String(+(cache.get('fail:all') || 0) + 1), LOCK_SECONDS);
  Utilities.sleep(700);
}
function hex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function hashPw_(pw, v) {
  const salt = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random(), Utilities.Charset.UTF_8)).slice(0, 32);
  return { salt: salt, hash: derive_(pw, salt), v: v || 1 };
}
function derive_(pw, salt) {
  let h = salt + ':' + pw;
  for (let i = 0; i < 2000; i++) h = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  return h;
}
function pwOk_(pw, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  const a = derive_(pw, rec.salt), b = rec.hash;
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function randomPw_() {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid(), Utilities.Charset.UTF_8);
  let s = ''; for (let i = 0; i < 10; i++) s += abc.charAt((bytes[i] & 255) % abc.length);
  return s;
}
function allMembers_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(p).filter(function (k) { return k.indexOf('m:') === 0; })
    .map(function (k) { try { return JSON.parse(p[k]); } catch (e) { return null; } })
    .filter(function (x) { return x && x.no; })
    .sort(function (a, b) { return String(a.no).localeCompare(String(b.no)); });
}
function memberByNo_(no) {
  if (!no) return null;
  const t = PropertiesService.getScriptProperties().getProperty('m:' + String(no).toLowerCase());
  try { return t ? JSON.parse(t) : null; } catch (e) { return null; }
}
function putMember_(m) {
  if (m.no !== MASTER_NO && !avOk_(m.av)) m.av = avPick_(avUsed_(m.no));   // V4.53: every member has a profile icon
  PropertiesService.getScriptProperties().setProperty('m:' + m.no.toLowerCase(), JSON.stringify(m));
}
function adminList_() {
  const all = allMembers_();
  let used = {}; if (all.some(function (m) { return m.trial; })) try { used = upCountByMember_(); } catch (e) {}
  return all.map(function (m) {
    let last = null;
    const cached = CacheService.getScriptCache().get('ls:' + m.no.toLowerCase());   // V4.13: set on each save
    if (cached) { try { last = JSON.parse(cached); } catch (e) {} }
    if (!last) {
      try { const f = newestJson_(DriveApp.getFolderById(m.folderId)); if (f) { const d = readDesc_(f); last = { savedAt: d.savedAt || f.getLastUpdated().getTime(), savedBy: d.savedBy || '' }; } } catch (e) {}
      if (last) try { CacheService.getScriptCache().put('ls:' + m.no.toLowerCase(), JSON.stringify(last), SESSION_SECONDS); } catch (e) {}
    }
    const v = visitsOf_(m.no);
    return { no: m.no, name: m.name, email: m.email || '', active: m.active, archived: m.archived || null, master: m.no === MASTER_NO, hasPw: !!m.pw, last: last,
      visits: { n: v.n, last: v.last, first: v.first }, trial: m.trial ? Object.assign(trialInfo_(m), { uploads: used[m.no] || 0, max: TRIAL_UPLOADS, noPrice: m.trial.noPrice || [] }) : null };
  });
}
/* ---------------- V4.8: member sign-ins ----------------
   Kept apart from the member record, as script property 'v:<no>' = {n, first, last, months:{'yyyy-MM': n}}.
   n is the total; months is kept for a later year / month summary (dates in the script's time zone). */
function visitsOf_(no) {
  const t = PropertiesService.getScriptProperties().getProperty('v:' + String(no).toLowerCase());
  let v = null; try { v = t ? JSON.parse(t) : null; } catch (e) {}
  return v && typeof v === 'object' ? { n: +v.n || 0, first: v.first || null, last: v.last || null, months: v.months || {} } : { n: 0, first: null, last: null, months: {} };
}
function noteVisit_(no, now) {
  const lock = LockService.getScriptLock(), locked = lock.tryLock(3000);   // a busy lock never blocks the sign-in
  try {
    const v = visitsOf_(no), mk = Utilities.formatDate(new Date(now), Session.getScriptTimeZone(), 'yyyy-MM');
    v.n += 1; v.last = Math.max(v.last || 0, now); v.first = v.first ? Math.min(v.first, now) : now; v.months[mk] = (v.months[mk] || 0) + 1;
    PropertiesService.getScriptProperties().setProperty('v:' + String(no).toLowerCase(), JSON.stringify(v));
  } catch (e) {
    // counting must never stop a member from signing in
  } finally { if (locked) lock.releaseLock(); }
}
function root_() {
  const id = PropertiesService.getScriptProperties().getProperty('rootId');
  if (!id) throw new Error('Run setup() once from the Apps Script editor first.');
  return DriveApp.getFolderById(id);
}
function folderOf_(no) { const m = memberByNo_(no); return m ? DriveApp.getFolderById(m.folderId) : null; }
function newestJson_(folder) {
  if (!folder) return null;
  let best = null, it = folder.getFiles();
  while (it.hasNext()) { const f = it.next(); if (/\.json$/i.test(f.getName()) && !f.isTrashed() && (!best || f.getLastUpdated() > best.getLastUpdated())) best = f; }
  return best;
}
function fileIn_(folder, id) {
  let f;
  try { f = DriveApp.getFileById(String(id)); } catch (e) { throw new Error('File not found.'); }
  const ps = f.getParents(), want = folder.getId();
  while (ps.hasNext()) if (ps.next().getId() === want) return f;
  throw new Error('File not found.');
}
function stamp_(text, no, by, now) {
  let env; try { env = JSON.parse(text); } catch (e) { throw new Error('Starting data is not valid JSON.'); }
  if (!env.data && env.ingredients) env = { app: 'PathwaySolution', schema: 2, data: env };
  env.app = 'PathwaySolution'; env.member = no; env.savedBy = by; env.savedAt = new Date(now).toISOString();
  return JSON.stringify(env, null, 1);
}
function readText_(f) { return f.getBlob().getDataAsString('UTF-8'); }
function readDesc_(f) { try { return JSON.parse(f.getDescription() || '{}') || {}; } catch (e) { return {}; } }
function token_(text) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text, Utilities.Charset.UTF_8)); }
/** V4.13: meta without downloading the file when its description holds the token of the current content
 *  (the size must still match, so a file changed outside the program is read again). */
function metaFast_(f) {
  const d = readDesc_(f);
  if (d.token && +d.size === f.getSize()) return { id: f.getId(), name: f.getName(), token: d.token, savedAt: d.savedAt || f.getLastUpdated().getTime(), savedBy: d.savedBy || '' };
  return metaOf_(f, readText_(f));
}
function metaOf_(f, text) {
  const d = readDesc_(f);
  return { id: f.getId(), name: f.getName(), token: token_(text), savedAt: d.savedAt || f.getLastUpdated().getTime(), savedBy: d.savedBy || '' };
}
function cleanNo_(s) { const t = String(s || '').trim(); return /^[A-Za-z0-9-]{1,20}$/.test(t) ? t : ''; }
function cleanName_(s) {
  let n = String(s || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'pathwaysolution-data';
  return /\.json$/i.test(n) ? n : n + '.json';
}
function uniqueName_(folder, name) {
  const base = name.replace(/\.json$/i, '');
  let n = name, i = 2;
  while (folder.getFilesByName(n).hasNext()) n = base + ' (' + (i++) + ').json';
  return n;
}

/* ---------------- V4.6.2: what members may see of the admin's data ----------------
 * The admin's master data (0000) keeps everything. Every member copy is cleaned:
 *  - additives and enzymes (also "Feed mix items" of those kinds) that are not our own products are removed,
 *    together with their rows in formulas, feed mixes, saved versions, customer RM Matrices and the price log;
 *  - our own products stay, with price 0 and no supplier;
 *  - our products missing from the list are added (price 0, no values yet).
 * Choline chloride and sodium bicarbonate are commodity nutrient sources, not brands, so they stay (price 0).
 * Customer data (requests, customer formulas and matrices) is not copied at all: see dropCustomerData_.
 */
const OUR_PRODUCTS = [   // [normalised name prefix(es), name used when it has to be added]
  [['lipidol'], 'Lipidol Plus'], [['endopower', 'edopower'], 'Endopower Plus'], [['probebac'], 'ProBe-Bac PE'],
  [['genikan'], 'Genikan'], [['coccilock'], 'Coccilock'], [['qlife'], 'Q-life'], [['growmax'], 'Growmax'],
  [['fermkito'], 'Fermkito'], [['endophos'], 'Endophos Plus'], [['strex'], 'StreX'], [['yeamune'], 'Yeamune-Up']];
const KEEP_ADDITIVES = ['cholinechloride', 'choline', 'sodibicurb', 'sodiumbicarb', 'sodiumbicarbonate', 'soda'];
const ADD_CATS_ = ['Additives', 'Enzymes'];
function normIng_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function ourProduct_(name) { const n = normIng_(name); return OUR_PRODUCTS.some(function (p) { return p[0].some(function (k) { return n.indexOf(k) === 0; }); }); }
function isAdditive_(g) { return !!g && !g.premixId && (ADD_CATS_.indexOf(g.cat) >= 0 || (g.cat === 'Feed mix items' && ADD_CATS_.indexOf(g.sub) >= 0)); }
function commodity_(name) { const n = normIng_(name); return KEEP_ADDITIVES.some(function (k) { return n.indexOf(k) === 0; }); }

/** d = the data object (S). Changes and returns it. keepCustomer: leave customer data (for members' own existing data). */
function memberSafeData_(d, keepCustomer) {
  if (!d || !Array.isArray(d.ingredients)) return d;
  if (!keepCustomer) dropCustomerData_(d);
  const gone = {}, add = {};
  d.ingredients = d.ingredients.filter(function (g) {
    if (!isAdditive_(g)) return true;
    if (!ourProduct_(g.name) && !commodity_(g.name)) { gone[g.id] = true; return false; }
    add[g.id] = true; g.price = 0; g.supplier = ''; delete g.cur; return true;
  });
  OUR_PRODUCTS.forEach(function (p) {
    if (d.ingredients.some(function (g) { return isAdditive_(g) && p[0].some(function (k) { return normIng_(g.name).indexOf(k) === 0; }); })) return;
    const id = 'ours_' + normIng_(p[1]);
    d.ingredients.push({ id: id, name: p[1], cat: 'Additives', supplier: '', price: 0, nut: {} }); add[id] = true;
  });
  const keep = function (it) { return it && !gone[it.ing]; };
  (d.formulas || []).forEach(function (f) {
    f.items = (f.items || []).filter(keep);
    if (gone[f.balancer]) f.balancer = '';
  });
  (d.premixes || []).forEach(function (pm) { pm.items = (pm.items || []).filter(keep); });
  (d.archive || []).forEach(function (a) {
    if (a.snap) { a.snap.items = (a.snap.items || []).filter(keep); if (gone[a.snap.balancer]) a.snap.balancer = ''; }
    if (a.at && a.at.prices) Object.keys(a.at.prices).forEach(function (id) { if (gone[id]) delete a.at.prices[id]; else if (add[id]) a.at.prices[id] = 0; });
  });
  (d.matrices || []).forEach(function (mx) {
    mx.rows = (mx.rows || []).filter(function (r) {
      if (r.ing && gone[r.ing]) return false;
      const addRow = (r.ing && add[r.ing]) || (!r.ing && (ADD_CATS_.indexOf(r.cat) >= 0));
      if (!r.ing && addRow && !ourProduct_(r.name) && !commodity_(r.name)) return false;
      if (addRow) r.price = 0;
      return true;
    });
  });
  d.priceLog = (d.priceLog || []).filter(function (e) { return !gone[e.id] && !add[e.id]; });
  d.dups = (d.dups || []).filter(function (p) { return Array.isArray(p) && !gone[p[0]] && !gone[p[1]]; });
  return d;
}
/** Customer data stays with the admin: customer requests (Review), formulas for a customer or on a customer RM Matrix,
 *  their saved versions, customer RM Matrices, customer target standards and the ingredients a customer file added. */
function dropCustomerData_(d) {
  const mine = function (f) { return f && !f.review && !String(f.customer || '').trim() && !f.matrix; };
  const out = (d.formulas || []).filter(function (f) { return !mine(f); });
  const outId = {}, custIng = {};
  out.forEach(function (f) { outId[f.id] = true; ((f.review && f.review.newIngs) || []).forEach(function (id) { custIng[id] = true; }); });
  d.formulas = (d.formulas || []).filter(mine);
  d.formulas.forEach(function (f) {
    if (Array.isArray(f.compare)) f.compare = f.compare.filter(function (id) { return !outId[id]; });
    (f.items || []).forEach(function (it) { delete custIng[it.ing]; });
  });
  d.archive = (d.archive || []).filter(function (a) {
    const sn = a.snap || {};
    return !outId[a.fid] && !String(sn.customer || '').trim() && !sn.matrix && !(a.at && a.at.matrix && a.at.matrix !== 'Our RM Matrix');
  });
  (d.archive || []).forEach(function (a) { ((a.snap && a.snap.items) || []).forEach(function (it) { delete custIng[it.ing]; }); });
  (d.premixes || []).forEach(function (pm) { (pm.items || []).forEach(function (it) { delete custIng[it.ing]; }); });
  d.matrices = [];
  const usedStd = {};
  d.formulas.concat(d.archive.map(function (a) { return a.snap || {}; })).forEach(function (f) { if (f.standard) usedStd[f.standard] = true; });
  d.standards = (d.standards || []).filter(function (st) { return st.group !== 'Customer requests' || usedStd[st.id]; });
  d.ingredients = d.ingredients.filter(function (g) { return !custIng[g.id]; });
  d.priceLog = (d.priceLog || []).filter(function (e) { return !custIng[e.id]; });
  return d;
}

/** The same for a saved envelope text ({app, schema, data} or bare data). */
function memberSafeText_(text, keepCustomer) {
  let env; try { env = JSON.parse(text); } catch (e) { return text; }
  if (env && env.data) memberSafeData_(env.data, keepCustomer); else memberSafeData_(env, keepCustomer);
  return JSON.stringify(env);
}

/** Run once from the editor after deploying V4.6.2: cleans the additives in the newest data file of every existing member.
 *  Customer data is not removed here: an existing member's formulas for their own customers are theirs.
 *  The old file is kept in the member's folder as "<name>.before-V4.6.2.bak". The master data (0000) is not touched. */
function cleanMemberDataV462() {
  const log = [];
  allMembers_().forEach(function (m) {
    if (m.no === MASTER_NO) return;
    try {
      const folder = DriveApp.getFolderById(m.folderId), f = newestJson_(folder);
      if (!f) { log.push(m.no + ': no data file'); return; }
      const text = readText_(f), safe = memberSafeText_(text, true);   // members' own formulas for their customers stay
      if (safe === JSON.stringify(JSON.parse(text))) { log.push(m.no + ': nothing to change'); return; }
      folder.createFile(f.getName().replace(/\.json$/i, '') + '.before-V4.6.2.bak', text, 'text/plain');
      const now = Date.now(), d = readDesc_(f);
      f.setContent(safe);
      f.setDescription(JSON.stringify({ savedBy: 'admin', savedAt: now, size: f.getSize(), prev: d.savedAt || null }));
      log.push(m.no + ': cleaned');
    } catch (e) { log.push(m.no + ': failed – ' + e); }
  });
  Logger.log(log.join('\n'));
  return log;
}

/* ---------------- V4.45: 7-day trial accounts ----------------
 * The administrator makes a trial account ("Create trial account"): a member number TRnnnn and a password, shown once.
 * Nothing is mailed. The account starts like any new member (master data, Bangladesh default formulas, only our own
 * additives, with no price), but every raw-material price is moved 5–10 % up or down from the test account's price, so real
 * prices are never shown as they are. Script Property PS_TRIAL_PRICES_FROM = the member number or name to take
 * prices from (default: the first member whose number or name contains "test"; without one, the master prices).
 * The 7 days count from the first sign-in. AI Review: at most TRIAL_UPLOADS requests. After the end the account cannot sign
 * in; the page shows "Trial ended" with "Request full account" (mails the administrator). The daily job (Board.gs,
 * psDailyJobs) archives a trial TRIAL_KEEP_DAYS after its end (paused, all data kept, never deleted). The administrator
 * can extend a trial or make it a full member account, keeping all data. */
const TRIAL_DAYS = 7, TRIAL_UPLOADS = 3, TRIAL_KEEP_DAYS = 30, TRIAL_WARN_DAYS = 2;
const TRIAL_ENDED = 'Your 7-day trial has ended. Thank you for trying PathwaySolution.';
function trialInfo_(m, now) {
  if (!m || !m.trial) return null;
  now = now || Date.now();
  const t = m.trial, days = +t.days || TRIAL_DAYS, ends = t.start ? t.start + days * 864e5 : 0;
  return { start: t.start || 0, days: days, ends: ends, left: ends ? Math.max(0, Math.ceil((ends - now) / 864e5)) : days,
    ended: !!ends && now >= ends, warn: !!ends && now < ends && ends - now <= TRIAL_WARN_DAYS * 864e5, requested: t.requested || 0, max: TRIAL_UPLOADS };
}
function trialEnded_(m) { const t = trialInfo_(m); return !!(t && t.ended); }

/** Administrator: p = {op:'create', name, email} | {op:'extend', no, days} | {op:'convert', no} */
function psAdminTrial(sess, p) {
  requireAdmin_(sess);
  p = p || {};
  if (p.op === 'create') {
    const t = createTrial_(String(p.name || '').trim(), p.email, {});
    return { members: adminList_(), password: t.password, no: t.no, trial: true, seed: t.seed };
  }
  const m = memberByNo_(p.no);
  if (!m || !m.trial) throw new Error('Trial account not found.');
  if (p.op === 'extend') {
    const add = Math.min(60, Math.max(1, Math.floor(+p.days || TRIAL_DAYS)));
    const t = trialInfo_(m);
    // an ended trial starts again from today; a running one gets the days on top
    if (t.ended) { m.trial.start = Date.now(); m.trial.days = add; } else m.trial.days = (+m.trial.days || TRIAL_DAYS) + add;
    if (m.trial.autoArchived) { delete m.archived; m.active = true; delete m.trial.autoArchived; }
    putMember_(m);
    return { members: adminList_() };
  }
  if (p.op === 'reseed') {   // V4.45.1: start the trial's data again (the old file is kept as a .bak in its folder)
    // V4.47.1: every data file of the account moves to the subfolder "Backups" (kept, not deleted), so no browser can open
    // or save an old one again; then one new data.json is made and seeded
    const folder = DriveApp.getFolderById(m.folderId), bit = folder.getFoldersByName('Backups'), bk = bit.hasNext() ? bit.next() : folder.createFolder('Backups');
    const old = [], it = folder.getFiles();
    while (it.hasNext()) { const x = it.next(); if (/\.(json|bak)$/i.test(x.getName()) && !x.isTrashed()) old.push(x); }
    const stampMs = Date.now();
    old.forEach(function (x) { x.setName(x.getName().replace(/\.(json|bak)$/i, '') + '.before-reseed-' + stampMs + '.bak'); x.moveTo(bk); });
    const now = Date.now(), text = stamp_(memberStartText_({ from: 'master' }), m.no, 'admin', now);
    const nf = folder.createFile('data.json', text, 'application/json');
    nf.setDescription(JSON.stringify({ savedBy: 'admin', savedAt: now, size: text.length }));
    const seed = trialSeed_(m, nf);
    try { CacheService.getScriptCache().remove('ls:' + m.no.toLowerCase()); } catch (e) {}
    return { members: adminList_(), reseeded: m.no, seed: seed };
  }
  if (p.op === 'convert') {
    delete m.trial; delete m.archived; m.active = true;   // a full member account, with all its data
    putMember_(m);
    return { members: adminList_() };
  }
  throw new Error('Unknown request.');
}

/** Makes a trial account (number TRnnnn, a new password) with its trial data. extra: kept on the trial record. */
function createTrial_(name, email, extra) {
  let no = '';
  for (let i = 0; i < 20 && !no; i++) { const c = 'TR' + ('000' + secureInt_(10000)).slice(-4); if (!memberByNo_(c)) no = c; }
  if (!no) throw new Error('Could not make a free trial number. Please try again.');
  name = String(name || '').trim().slice(0, 80) || 'Trial ' + no;
  if (allMembers_().some(function (x) { return x.name.toLowerCase() === name.toLowerCase(); })) name = (name.slice(0, 72) + ' ' + no);
  const password = randomPw_();
  createMember_({ no: no, name: name, email: email, from: 'master' }, hashPw_(password, 1));
  const m = memberByNo_(no);
  m.trial = Object.assign({ days: TRIAL_DAYS, created: Date.now() }, extra || {});
  putMember_(m);
  let seed = null; try { seed = trialSeed_(m); } catch (e) { Logger.log('Trial seed ' + no + ': ' + e); }
  return { no: no, name: name, password: password, seed: seed };
}

/* V4.47: "Try free for 7 days" on the sign-in box – a visitor makes a trial account. Name, company and email are required;
 * one trial per email address; at most TRIAL_SELF_PER_HOUR in an hour and TRIAL_SELF_PER_DAY in a day for everyone.
 * The number and password are shown once on the visitor's screen (not mailed); the administrator gets a mail. */
const TRIAL_SELF_PER_HOUR = 5, TRIAL_SELF_PER_DAY = 15;
function psTrialSignup(p) {
  p = p || {};
  if (p.website) throw new Error('Please try again.');   // hidden field: only robots fill it in
  const name = oneLine_(p.name, 60), company = oneLine_(p.company, 60), email = oneLine_(p.email, 120).toLowerCase();
  if (name.length < 2) throw new Error('Enter your full name.');
  if (company.length < 2) throw new Error('Enter your company or farm.');
  if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
  const props = PropertiesService.getScriptProperties(), ek = 'te:' + token_(email);
  const used = props.getProperty(ek) || allMembers_().some(function (x) { return String(x.email || '').toLowerCase() === email; });
  if (used) throw new Error('A PathwaySolution account was already made with this email address. Please sign in with it, or ask us for a full account.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again.');
  try {
    const day = new Date().toISOString().slice(0, 10);
    let c = {}; try { c = JSON.parse(props.getProperty('PS_TRIAL_SELF') || '{}') || {}; } catch (e) {}
    if (c.d !== day) c = { d: day, n: 0 };
    if (c.n >= TRIAL_SELF_PER_DAY) throw new Error('Many trial accounts were made today. Please try again tomorrow.');
    rate_('trialSelf', TRIAL_SELF_PER_HOUR, 'Many trial accounts were made in the last hour. Please try again later.');
    const t = createTrial_(company + ' – ' + name, email, { self: true, company: company, person: name });
    c.n += 1; props.setProperty('PS_TRIAL_SELF', JSON.stringify(c));
    props.setProperty(ek, t.no);
    const to = adminEmail_();
    if (to) try { MailApp.sendEmail({ to: to, subject: '[PS Trial] New self-serve trial: ' + t.no + ' ' + company,
      body: 'A visitor started a 7-day trial on the sign-in page.\n\nTrial number: ' + t.no + '\nName: ' + name + '\nCompany / farm: ' + company + '\nEmail: ' + email +
        '\n\nThe 7 days start at the first sign-in. In Members you can extend it, make it a full member, or pause it.\n', name: APP_TITLE }); } catch (e) { Logger.log('Trial signup mail: ' + e); }
    return { no: t.no, password: t.password, days: TRIAL_DAYS, uploads: TRIAL_UPLOADS };
  } finally { lock.releaseLock(); }
}

/** V4.45.1: the data of a trial account, as Ralph set it:
 *  - formulas: only the Bangladesh default formulas (no working formulas of the master or any other account);
 *  - additives: one clean entry per Pathway product, with its proper name and no price (misspelled copies are merged);
 *    choline chloride and soda are raw materials here (Minerals), priced like the others;
 *  - raw-material prices: the test account's price (or the master's) moved 5–10 % up or down.
 *  Returns {priced, total, noPrice: [names]}. */
const TRIAL_ONE_OF = [[/sodibicurb|\bsoda\b|bi\s*-?\s*carb|bicarbonate|nahco3/i, 'Sodium Bicarbonate (Soda)'], [/choline/i, 'Choline Chloride']];
function trialSeed_(m, file) {
  const props = PropertiesService.getScriptProperties(), want = String(props.getProperty('PS_TRIAL_PRICES_FROM') || '').trim().toLowerCase();
  const src = allMembers_().filter(function (x) { return x.no !== MASTER_NO && !x.trial && x.no !== m.no; })
    .filter(function (x) { return want ? (x.no.toLowerCase() === want || x.name.toLowerCase() === want) : /test/i.test(x.no + ' ' + x.name); })[0];
  const base = {};
  if (src) try {
    const se = JSON.parse(readText_(newestJson_(DriveApp.getFolderById(src.folderId)))), sd = se.data || se;
    (sd.ingredients || []).forEach(function (g) { if (+g.price > 0 && (!isAdditive_(g) || commodity_(g.name)) && (!g.cur || g.cur === 'BDT')) {
      base[normIng_(g.name)] = +g.price;
      TRIAL_ONE_OF.forEach(function (q) { if (q[0].test(g.name) && base['#' + q[1]] == null) base['#' + q[1]] = +g.price; }); } });
  } catch (e) { Logger.log('Trial price source ' + src.no + ': ' + e); }
  const f = file || newestJson_(DriveApp.getFolderById(m.folderId));
  const env = JSON.parse(readText_(f)), d = env.data || env;
  // formulas: the Bangladesh defaults only
  const bd = {}; BD_DEFAULTS.formulas.forEach(function (x) { bd[x.id] = true; });
  d.formulas = (d.formulas || []).filter(function (x) { return bd[x.id]; });
  d.archive = (d.archive || []).filter(function (a) { return bd[a.fid]; });
  // additives: one entry per Pathway product, canonical name, no price; duplicates point to the kept one
  const keep = {}, swap = {};
  // V4.48.1: one sodium bicarbonate and one choline chloride (the master has "Sodium Bi carb" next to "Sodibicurb / Soda"):
  // the one the default formulas use stays, with a clear name; the others point to it
  const usedIng = {}; d.formulas.forEach(function (x) { (x.items || []).forEach(function (it) { usedIng[it.ing] = true; }); });
  TRIAL_ONE_OF.forEach(function (q) {
    const hit = (d.ingredients || []).filter(function (g) { return !g.premixId && q[0].test(g.name || ''); });
    if (!hit.length) return;
    const k = hit.filter(function (g) { return usedIng[g.id]; })[0] || hit[0];
    k.name = q[1]; k.cat = 'Minerals'; delete k.sub;
    hit.forEach(function (g) { if (g !== k) swap[g.id] = k.id; });
  });
  d.ingredients = (d.ingredients || []).filter(function (g) { return !swap[g.id]; });
  d.ingredients = d.ingredients.filter(function (g) {
    if (!isAdditive_(g)) return true;
    if (commodity_(g.name)) { g.cat = 'Minerals'; delete g.sub; return true; }   // choline chloride, soda: raw materials
    const op = OUR_PRODUCTS.filter(function (q) { return q[0].some(function (k) { return normIng_(g.name).indexOf(k) === 0; }); })[0];
    if (!op) return false;
    if (keep[op[1]]) { swap[g.id] = keep[op[1]].id; return false; }
    g.name = op[1]; g.price = 0; g.supplier = ''; delete g.cur; keep[op[1]] = g; return true;
  });
  const fix = function (it) { if (it && swap[it.ing]) it.ing = swap[it.ing]; };
  d.formulas.forEach(function (x) { (x.items || []).forEach(fix); if (swap[x.balancer]) x.balancer = swap[x.balancer]; });
  (d.premixes || []).forEach(function (pm) { (pm.items || []).forEach(fix); });
  d.archive.forEach(function (a) { ((a.snap && a.snap.items) || []).forEach(fix); });
  // prices
  const byId = {}, noPrice = []; let n = 0;
  d.ingredients.forEach(function (g) {
    if (isAdditive_(g) || g.premixId) { g.price = 0; byId[g.id] = 0; return; }
    const b = base[normIng_(g.name)] != null ? base[normIng_(g.name)] : base['#' + g.name] != null ? base['#' + g.name] : (!g.cur || g.cur === 'BDT' ? +g.price : 0);
    if (!(b > 0)) { g.price = 0; delete g.cur; byId[g.id] = 0; noPrice.push(g.name); return; }
    const r = (0.05 + Math.random() * 0.05) * (Math.random() < 0.5 ? -1 : 1);
    g.price = Math.round(b * (1 + r) * 100) / 100; delete g.cur; delete g.est; g.source = 'Trial – indicative price'; byId[g.id] = g.price; n++;
  });
  d.archive.forEach(function (a) { if (a.at && a.at.prices) Object.keys(a.at.prices).forEach(function (id) { a.at.prices[id] = byId[id] != null ? byId[id] : 0; }); });
  d.priceLog = [];
  const now = Date.now(), text = stamp_(JSON.stringify(env), m.no, 'admin', now);
  f.setContent(text); f.setDescription(JSON.stringify({ savedBy: 'admin', savedAt: now, size: text.length }));
  const seed = { priced: n, total: d.ingredients.filter(function (g) { return !isAdditive_(g) && !g.premixId; }).length, noPrice: noPrice.slice(0, 60) };
  const mm = memberByNo_(m.no); if (mm && mm.trial) { mm.trial.noPrice = seed.noPrice; putMember_(mm); }
  return seed;
}

/** Trial ended: the member asks for a full account (password checked as at sign-in). Mails the administrator once a day at most. */
function psTrialRequest(input, password) {
  const typed = String(input || '').trim().toLowerCase(), pw = String(password || '');
  const cache = CacheService.getScriptCache();
  const m = allMembers_().filter(function (x) { return x.no !== MASTER_NO && (x.no.toLowerCase() === typed || x.name.toLowerCase() === typed); })[0];
  const key = m ? m.no.toLowerCase() : 'x:' + typed;
  checkLock_(cache, key);
  if (!m || !m.pw || !pwOk_(pw, m.pw)) { fail_(cache, key); throw new Error('Wrong member number or password.'); }
  if (!m.trial) throw new Error('This is not a trial account.');
  if (m.trial.requested && Date.now() - m.trial.requested < 864e5) return { ok: true, again: true };
  m.trial.requested = Date.now(); putMember_(m);
  const to = adminEmail_();
  if (to) try { MailApp.sendEmail({ to: to, subject: '[PS Trial] Full account request: ' + m.no + ' ' + m.name,
    body: 'The trial account ' + m.no + ' (' + m.name + (m.email ? ', ' + m.email : '') + ') asks for a full account.\n\nOpen Members in PathwaySolution and use "Make full member" (all data is kept) or "Extend".\n', name: APP_TITLE }); } catch (e) { Logger.log('Trial request mail: ' + e); }
  return { ok: true };
}
