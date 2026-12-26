/**
 * PathwaySolution V4.6.1 – account requests and the member board.
 * Add this as a second script file (Board.gs) in the same Apps Script project as Code.gs.
 *
 * Account requests
 *  - Anyone can send a request from the sign-in page: wanted ID, password, name, country, email, mobile, reason.
 *  - The password is never stored or mailed as typed: only its salted hash is kept until the request is decided.
 *  - Every request is added to the Google Sheet "PathwaySolution account requests" in the members folder,
 *    and the administrator gets an email. V4.6.1: the applicant gets an automatic acknowledgement email too.
 *  - The administrator approves or declines in Members → Account requests. Approving makes the member
 *    (with the password they chose) and emails them; declining emails them too.
 *
 * Board
 *  - Two boards: Notices (only the administrator posts) and Free board (every member posts and comments).
 *  - Posts and comments are kept in the Google Sheet "PathwaySolution board" in the members folder.
 *  - Authors can edit or delete their own posts and comments; the administrator can delete any of them
 *    and pin posts to the top. Deleted rows stay in the sheet, marked as deleted.
 *
 * V4.10: formula review on the Free board
 *  - A post can carry a frozen snapshot of one of the author's formulas: ingredient names, inclusion % and the
 *    nutrients against their targets. It is kept as a JSON file in the author's "Board formulas" subfolder;
 *    the post row keeps only the file id. cleanSnapshot_ rebuilds it from allowed fields, so no price or cost
 *    ever reaches the file, whatever the page sends.
 *  - Visibility per post: public (all members) or private (author and administrator). Enforced here for the
 *    post, its snapshot, its comments and its suggested revisions.
 *  - Comments can point at one ingredient or nutrient row (Target column). Suggested revisions (new inclusion %,
 *    price-free) are files in the same subfolder, listed in the Revisions sheet.
 *
 * After adding this file, run authorizeV46() once in the editor and allow, then deploy a new version.
 */

const APP_LINK = 'https://pathway-bd.github.io/Solution/';
const SIGNUP_PER_HOUR = 20, SIGNUP_PER_EMAIL = 3;
const SIGNUP_SENT = 'Your request has been sent, and we have emailed you a confirmation. The administrator will review it, and you will receive another email once your account is approved.';
const MAIL_FROM = APP_TITLE + ' (no-reply)';   // sender name of every email to applicants (noReply:true needs Google Workspace, so not used)
const PENDING_LOGIN = 'Your account request is still under review. You will receive an email once it is approved.';
const POST_MAX_TITLE = 120, POST_MAX_TEXT = 5000, CMT_MAX = 1000, LIST_MAX = 300;
const POSTS_PER_HOUR = 20, CMTS_PER_HOUR = 60;
const BOARDS = ['notice', 'free'];

const REQ_HEAD = ['Submitted', 'Request ID', 'Wanted ID', 'Name', 'Country', 'Email', 'Mobile', 'Company / farm', 'Reason', 'Status', 'Decided', 'Member no.'];
const POST_HEAD = ['ID', 'Board', 'Title', 'Text', 'Author no.', 'Author name', 'Created', 'Updated', 'Pinned', 'Deleted', 'Visibility', 'Formula file'];
const CMT_HEAD = ['ID', 'Post ID', 'Text', 'Author no.', 'Author name', 'Created', 'Deleted', 'Target'];
const REV_HEAD = ['ID', 'Post ID', 'Author no.', 'Author name', 'Created', 'File ID', 'Note', 'Deleted'];
const SNAP_FOLDER = 'Board formulas', SNAP_MAX_ITEMS = 200, SNAP_MAX_NUTS = 60, REV_PER_HOUR = 30, REV_MAX_NOTE = 500;

/* ---------------- account requests ---------------- */
/** From the sign-in page, no session. p = {id, password, name, country, email, dial, phone, company, reason, website} */
function psSignupRequest(p) {
  p = p || {};
  if (p.website) return { message: SIGNUP_SENT };                 // hidden field: only robots fill it in
  const id = String(p.id || '').trim();
  if (!/^[A-Za-z0-9-]{3,20}$/.test(id)) throw new Error('ID: 3 to 20 letters, digits or - only.');
  if (id.toLowerCase() === ADMIN_LOGIN || id === MASTER_NO) throw new Error('This ID is not available. Please choose another.');
  const pw = String(p.password || '');
  if (pw.length < MIN_PW) throw new Error('Password: at least ' + MIN_PW + ' characters.');
  if (pw.length > 100) throw new Error('Password: at most 100 characters.');
  const name = oneLine_(p.name, 80);
  if (name.length < 2) throw new Error('Enter your full name.');
  const country = oneLine_(p.country, 60);
  if (!country) throw new Error('Choose your country.');
  const email = oneLine_(p.email, 120);
  if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
  const dial = String(p.dial || '').trim();
  if (!/^\+\d{1,4}$/.test(dial)) throw new Error('Choose the country code of your mobile number.');
  const digits = String(p.phone || '').replace(/[\s\-().]/g, '');
  if (!/^\d{6,15}$/.test(digits)) throw new Error('Mobile number: 6 to 15 digits.');
  const company = oneLine_(p.company, 120);
  const reason = String(p.reason || '').replace(/\r/g, '').trim().slice(0, 1000);
  if (reason.length < 5) throw new Error('Tell us briefly why you want to use PathwaySolution.');

  const cache = CacheService.getScriptCache();
  const all = +(cache.get('su:all') || 0);
  if (all >= SIGNUP_PER_HOUR) throw new Error('Too many requests right now. Please try again in an hour.');
  const ek = 'su:' + email.toLowerCase();
  if (+(cache.get(ek) || 0) >= SIGNUP_PER_EMAIL) throw new Error('A request from this email address was already sent. The administrator will contact you.');

  const rec = { rid: Utilities.getUuid().replace(/-/g, '').slice(0, 12), id: id, name: name, country: country, email: email,
    phone: dial + ' ' + digits, company: company, reason: reason, created: Date.now(), pw: hashPw_(pw, 1) };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again in a few seconds.');
  try {
    if (memberByNo_(id) || allMembers_().some(function (m) { return m.name.toLowerCase() === id.toLowerCase(); }))
      throw new Error('This ID is already taken. Please choose another.');
    if (requests_().some(function (r) { return r.id.toLowerCase() === id.toLowerCase(); }))
      throw new Error('Someone has already asked for this ID. Please choose another.');
    try {
      reqSheet_().appendRow([new Date(rec.created), rec.rid, txt_(id), txt_(name), txt_(country), txt_(email), txt_(rec.phone),
        txt_(company), txt_(reason), 'Pending', '', '']);
    } catch (e) {
      Logger.log('Request sheet failed: ' + e);
      throw new Error('The request could not be saved. Please try again later.');
    }
    PropertiesService.getScriptProperties().setProperty('r:' + rec.rid, JSON.stringify(rec));
  } finally { lock.releaseLock(); }
  sendRequestAck_(rec);
  cache.put('su:all', String(all + 1), 3600);
  cache.put(ek, String(+(cache.get(ek) || 0) + 1), 3600);

  try {
    const to = adminEmail_();
    if (to) MailApp.sendEmail({
      to: to, replyTo: email, name: APP_TITLE,
      subject: APP_TITLE + ': account request from ' + name + ' (' + country + ')',
      body: 'A new account request was sent from the sign-in page.\n\n' +
            'Wanted ID:  ' + id + '\nName:       ' + name + '\nCountry:    ' + country + '\nEmail:      ' + email +
            '\nMobile:     ' + rec.phone + (company ? '\nCompany:    ' + company : '') + '\n\nReason:\n' + reason + '\n\n' +
            'To approve or decline: sign in as admin at ' + APP_LINK + ' → Members → Account requests.\n' +
            'All requests: ' + reqBook_().getUrl()
    });
  } catch (e) { Logger.log('Request mail failed: ' + e); }
  return { message: SIGNUP_SENT };
}

/** Pending requests for the administrator (no password data). */
function psAdminRequests(sess) {
  requireAdmin_(sess);
  return { requests: requestList_(), sheet: reqBook_().getUrl() };
}

/** p = {rid, approve, no, from:'master'|'blank', blank:'<envelope text>'} */
function psAdminDecide(sess, p) {
  requireAdmin_(sess);
  p = p || {};
  const props = PropertiesService.getScriptProperties();
  const key = 'r:' + String(p.rid || '');
  const raw = props.getProperty(key);
  if (!raw) throw new Error('This request was already handled. Press Refresh.');
  const r = JSON.parse(raw);
  let no = '';
  if (p.approve) {
    no = cleanNo_(p.no || r.id);
    if (!no) throw new Error('Member number: use letters, digits or - only (max 20).');
    let name = r.name;
    if (allMembers_().some(function (m) { return m.name.toLowerCase() === name.toLowerCase(); })) name = (name + ' (' + no + ')').slice(0, 80);
    createMember_({ no: no, name: name, email: r.email, from: p.from || 'master', blank: p.blank }, r.pw);
  }
  props.deleteProperty(key);
  try { markRequest_(r.rid, p.approve ? 'Approved' : 'Declined', no); } catch (e) { Logger.log('Request sheet update failed: ' + e); }
  let mailed = false;
  try {
    MailApp.sendEmail({
      to: r.email, name: MAIL_FROM,
      subject: p.approve ? 'Your ' + APP_TITLE + ' account is ready' : 'Your ' + APP_TITLE + ' account request',
      body: p.approve
        ? 'Dear ' + r.name + ',\n\nYour ' + APP_TITLE + ' account has been approved.\n\n' +
          'Open: ' + APP_LINK + '\nMember number (ID): ' + no + '\nPassword: the one you chose in your request.\n\n' +
          'Forgot it? Use "Forgot your password?" on the sign-in page; a code is sent to this email address.\n\nPathway Intermediates'
        : 'Dear ' + r.name + ',\n\nThank you for your interest in ' + APP_TITLE + '. We are not able to approve your account request at this time.\n\n' +
          'If you have questions, please reply to this email.\n\nPathway Intermediates'
    });
    mailed = true;
  } catch (e) { Logger.log('Decision mail failed: ' + e); }
  return { requests: requestList_(), members: adminList_(), no: no, approved: !!p.approve, mailed: mailed, email: r.email };
}

/** V4.6.1: automatic "we received your request" email to the applicant. A mail failure never blocks the request. */
function sendRequestAck_(rec) {
  try {
    MailApp.sendEmail({
      to: rec.email, name: MAIL_FROM,
      subject: 'We received your ' + APP_TITLE + ' account request',
      body: 'Dear ' + rec.name + ',\n\n' +
            'Thank you for contacting us and for your interest in ' + APP_TITLE + '.\n\n' +
            'We have received your account request, and it is now under review:\n\n' +
            'Wanted ID:  ' + rec.id + '\nName:       ' + rec.name + '\n\n' +
            'Once the review is complete, we will send you a confirmation email.\n\n' +
            'This is an automated message. Please do not reply.\n\n' +
            'Kind regards,\nPathway Intermediates'
    });
    return true;
  } catch (e) { Logger.log('Request acknowledgement mail failed: ' + e); return false; }
}

/** V4.6.1: is there a Pending account request for this wanted ID (case-insensitive)? */
function hasPendingRequest_(id) {
  id = String(id || '').trim().toLowerCase();
  if (!id) return false;
  try { return requests_().some(function (r) { return String(r.id || '').toLowerCase() === id; }); }
  catch (e) { return false; }
}

function requests_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(all).filter(function (k) { return k.indexOf('r:') === 0; })
    .map(function (k) { try { return JSON.parse(all[k]); } catch (e) { return null; } })
    .filter(function (x) { return x && x.rid; });
}
function requestList_() {
  return requests_().map(function (r) {
    return { rid: r.rid, id: r.id, name: r.name, country: r.country, email: r.email, phone: r.phone, company: r.company || '', reason: r.reason, created: r.created,
      taken: !!memberByNo_(r.id) };
  }).sort(function (a, b) { return b.created - a.created; });
}
function markRequest_(rid, status, no) {
  const sh = reqSheet_();
  const ids = sh.getRange(1, 2, sh.getLastRow(), 1).getValues();
  for (let i = ids.length - 1; i >= 1; i--) {
    if (String(ids[i][0]) === rid) { sh.getRange(i + 1, 10, 1, 3).setValues([[status, new Date(), no ? txt_(no) : '']]); return; }
  }
}
function adminEmail_() {
  const e = PropertiesService.getScriptProperties().getProperty('adminEmail') || '';
  if (e) return e;
  try { return Session.getEffectiveUser().getEmail() || ''; } catch (err) { return ''; }
}

/* ---------------- board ---------------- */
/** Who is signed in: the administrator, or an active member. */
function who_(sess) {
  const s = session_(sess);
  if (s.role === 'admin') { requireAdmin_(sess); return { admin: true, no: ADMIN_LOGIN, name: 'Administrator' }; }
  const m = memberByNo_(s.no);
  if (!m || m.no === MASTER_NO || !m.pw || m.pw.v !== s.v) throw new Error(SESSION_ENDED);
  if (trialEnded_(m)) throw new Error(TRIAL_ENDED);
  if (!m.active) throw new Error('This member account is paused. Please contact the administrator.');
  return { admin: false, no: m.no, name: m.name, trial: !!m.trial };
}

/** p = {board:'notice'|'free'} → newest first, pinned posts on top. */
function psBoardList(sess, p) {
  const w = who_(sess);
  const board = boardOf_(p && p.board);
  const book = boardBook_();
  const n = {};
  rows_(book.getSheetByName('Comments')).forEach(function (c) { if (c[6] !== true) n[String(c[1])] = (n[String(c[1])] || 0) + 1; });
  const avm = {};   // V4.53: profile icons
  const items = rows_(book.getSheetByName('Posts')).filter(function (r) { return String(r[1]) === board && r[9] !== true && canSee_(w, r); }).map(function (r) {
    return { id: String(r[0]), title: String(r[2]), preview: String(r[3]).slice(0, 160), authorNo: String(r[4]), author: String(r[5]), av: avOfNo_(r[4], avm),
      created: ms_(r[6]), updated: ms_(r[7]), pinned: r[8] === true, comments: n[String(r[0])] || 0, mine: String(r[4]) === w.no,
      private: isPrivate_(r), formula: !!String(r[11] || '') };
  });
  items.sort(function (a, b) { return (b.pinned - a.pinned) || (b.created - a.created); });
  return { board: board, items: items.slice(0, LIST_MAX), canPost: board === 'free' || w.admin, admin: w.admin, me: w.no };
}

/** One post with its comments. */
function psBoardGet(sess, id) {
  const w = who_(sess);
  const book = boardBook_();
  const v = visiblePost_(w, book, id).v, avm = {};
  const comments = rows_(book.getSheetByName('Comments')).filter(function (c) { return String(c[1]) === String(v[0]) && c[6] !== true; })
    .map(function (c) { return { id: String(c[0]), text: String(c[2]), authorNo: String(c[3]), author: String(c[4]), av: avOfNo_(c[3], avm), created: ms_(c[5]),
      canDelete: w.admin || String(c[3]) === w.no, target: String(c[7] || '') }; })
    .sort(function (a, b) { return a.created - b.created; });
  const formula = v[11] ? readJsonFile_(String(v[11])) : null;
  const revisions = !formula ? [] : rows_(book.getSheetByName('Revisions')).filter(function (x) { return String(x[1]) === String(v[0]) && x[7] !== true; })
    .map(function (x) { const d = readJsonFile_(String(x[5])) || {};
      return { id: String(x[0]), authorNo: String(x[2]), author: String(x[3]), av: avOfNo_(x[2], avm), created: ms_(x[4]), note: String(x[6] || ''), items: d.items || [] }; })
    .sort(function (a, b) { return a.created - b.created; });
  return { id: String(v[0]), board: String(v[1]), title: String(v[2]), text: String(v[3]), authorNo: String(v[4]), author: String(v[5]), av: avOfNo_(v[4], avm),
    created: ms_(v[6]), updated: ms_(v[7]), pinned: v[8] === true, private: isPrivate_(v), mine: String(v[4]) === w.no,
    canEdit: w.admin || String(v[4]) === w.no, canPin: w.admin, admin: w.admin, comments: comments, formula: formula, revisions: revisions };
}

/** New post or edit. p = {id?, board, title, text, pinned, visibility:'public'|'private', formula?: snapshot (new posts only)} */
function psBoardSave(sess, p) {
  const w = who_(sess);
  p = p || {};
  const board = boardOf_(p.board);
  if (board === 'notice' && !w.admin) throw new Error('Only the administrator can post notices.');
  const title = oneLine_(p.title, 1000), text = String(p.text || '').replace(/\r/g, '').trim();
  if (!title) throw new Error('Enter a title.');
  if (title.length > POST_MAX_TITLE) throw new Error('Title: at most ' + POST_MAX_TITLE + ' characters.');
  if (!text) throw new Error('Write the post.');
  if (text.length > POST_MAX_TEXT) throw new Error('Post: at most ' + POST_MAX_TEXT + ' characters.');
  const vis = board === 'free' && p.visibility === 'private' ? 'private' : 'public';
  const snap = board === 'free' && p.formula && !p.id ? cleanSnapshot_(p.formula) : null;
  const sh = boardBook_().getSheetByName('Posts');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again in a few seconds.');
  try {
    const now = new Date();
    if (p.id) {
      const r = findRow_(sh, p.id);
      if (!r || r.v[9] === true) throw new Error('This post was deleted.');
      if (!(w.admin || String(r.v[4]) === w.no)) throw new Error('You can only edit your own posts.');
      const pinned = w.admin ? !!p.pinned : r.v[8] === true;
      sh.getRange(r.row, 3, 1, 2).setValues([[txt_(title), txt_(text)]]);
      sh.getRange(r.row, 8, 1, 2).setValues([[now, pinned]]);
      if (String(r.v[1]) === 'free') sh.getRange(r.row, 11).setValue(vis);
      return { id: String(r.v[0]) };
    }
    rate_('bp:' + w.no, POSTS_PER_HOUR, 'You have written many posts in the last hour. Please try again later.');
    const id = newId_();
    const fileId = snap ? saveJsonFile_(w.no, 'post-' + id + '-formula.json', snap) : '';
    sh.appendRow([id, board, txt_(title), txt_(text), txt_(w.no), txt_(w.name), now, now, w.admin ? !!p.pinned : false, false, vis, fileId]);
    return { id: id };
  } finally { lock.releaseLock(); }
}

function psBoardDelete(sess, id) {
  const w = who_(sess);
  const sh = boardBook_().getSheetByName('Posts');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again in a few seconds.');
  try {
    const r = findRow_(sh, id);
    if (!r || r.v[9] === true) return { ok: true };
    if (!(w.admin || String(r.v[4]) === w.no)) throw new Error(canSee_(w, r.v) ? 'You can only delete your own posts.' : 'This post is private.');
    sh.getRange(r.row, 10).setValue(true);
    return { ok: true, board: String(r.v[1]) };
  } finally { lock.releaseLock(); }
}

/** p = {postId, text, target?: 'ing:<key>' | 'nut:<key>' (a row of the attached formula)} → the post with its comments */
function psCommentAdd(sess, p) {
  const w = who_(sess);
  p = p || {};
  const text = String(p.text || '').replace(/\r/g, '').trim();
  if (!text) throw new Error('Write a comment.');
  if (text.length > CMT_MAX) throw new Error('Comment: at most ' + CMT_MAX + ' characters.');
  const book = boardBook_();
  const post = visiblePost_(w, book, p.postId);
  let target = '';
  if (p.target) {
    const snap = post.v[11] ? readJsonFile_(String(post.v[11])) : null, t = String(p.target);
    const ok = snap && ((t.indexOf('ing:') === 0 && snap.items.some(function (x) { return 'ing:' + x.key === t; })) ||
      (t.indexOf('nut:') === 0 && snap.nutrients.some(function (x) { return 'nut:' + x.k === t; })));
    if (!ok) throw new Error('That row is not in the attached formula.');
    target = t;
  }
  rate_('bc:' + w.no, CMTS_PER_HOUR, 'You have written many comments in the last hour. Please try again later.');
  book.getSheetByName('Comments').appendRow([newId_(), String(post.v[0]), txt_(text), txt_(w.no), txt_(w.name), new Date(), false, txt_(target)]);
  return psBoardGet(sess, String(post.v[0]));
}

function psCommentDelete(sess, id) {
  const w = who_(sess);
  const sh = boardBook_().getSheetByName('Comments');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again in a few seconds.');
  let postId;
  try {
    const r = findRow_(sh, id);
    if (!r) throw new Error('Comment not found.');
    postId = String(r.v[1]);
    visiblePost_(w, boardBook_(), postId, true);
    if (r.v[6] !== true) {
      if (!(w.admin || String(r.v[3]) === w.no)) throw new Error('You can only delete your own comments.');
      sh.getRange(r.row, 7).setValue(true);
    }
  } finally { lock.releaseLock(); }
  return psBoardGet(sess, postId);
}

/** V4.10: p = {postId, items:[{key, pct}], note} → the post. A reviewer's new inclusion rates for the attached formula. */
function psRevisionAdd(sess, p) {
  const w = who_(sess);
  p = p || {};
  const book = boardBook_(), post = visiblePost_(w, book, p.postId);
  const snap = post.v[11] ? readJsonFile_(String(post.v[11])) : null;
  if (!snap) throw new Error('This post has no attached formula.');
  const items = cleanRevision_(snap, p.items);
  const note = String(p.note || '').replace(/\r/g, '').trim().slice(0, REV_MAX_NOTE);
  rate_('br:' + w.no, REV_PER_HOUR, 'You have saved many suggestions in the last hour. Please try again later.');
  const id = newId_();
  const fileId = saveJsonFile_(String(post.v[4]), 'post-' + String(post.v[0]) + '-rev-' + id + '.json',
    { kind: 'revision', postId: String(post.v[0]), authorNo: w.no, author: w.name, created: Date.now(), note: note, items: items });
  book.getSheetByName('Revisions').appendRow([id, String(post.v[0]), txt_(w.no), txt_(w.name), new Date(), fileId, txt_(note), false]);
  return psBoardGet(sess, String(post.v[0]));
}

/* ---------------- V4.10: formula snapshots ---------------- */
function isPrivate_(v) { return String(v[10] || '') === 'private'; }
function canSee_(w, v) { return !isPrivate_(v) || w.admin || String(v[4]) === w.no; }
/** The post row, if it exists, is not deleted and this person may see it. */
function visiblePost_(w, book, id, allowDeleted) {
  const r = findRow_(book.getSheetByName('Posts'), id);
  if (!r || (r.v[9] === true && !allowDeleted)) throw new Error('This post was deleted.');
  if (!canSee_(w, r.v)) throw new Error('This post is private.');
  return r;
}
const snapNum_ = function (v, lo, hi) { if (v === '' || v == null) return null; v = +v; return isFinite(v) && v >= lo && v <= hi ? v : null; };
/** Rebuilds a snapshot from allowed fields only: names, inclusion % and nutrients vs targets. Anything else
 *  (prices, costs, amounts, supplier, sale price, matrix rows…) is dropped, at any depth. */
function cleanSnapshot_(f) {
  if (!f || typeof f !== 'object') throw new Error('No formula to attach.');
  const items = (Array.isArray(f.items) ? f.items : []).slice(0, SNAP_MAX_ITEMS).map(function (it) {
    const key = oneLine_(it && it.key, 40), pct = snapNum_(it && it.pct, 0, 100);
    return /^[A-Za-z0-9_.-]+$/.test(key) && pct != null ? { key: key, name: oneLine_(it.name, 120) || key, pct: Math.round(pct * 10000) / 10000 } : null;
  }).filter(Boolean);
  if (!items.length) throw new Error('The formula has no ingredients.');
  const seen = {};
  const nutrients = (Array.isArray(f.nutrients) ? f.nutrients : []).slice(0, SNAP_MAX_NUTS).map(function (n) {
    const k = oneLine_(n && n.k, 12);
    if (!/^[A-Za-z0-9]+$/.test(k) || seen[k]) return null; seen[k] = true;
    return { k: k, label: oneLine_(n.label, 60) || k, unit: oneLine_(n.unit, 16), v: snapNum_(n.v, -1e9, 1e9), min: snapNum_(n.min, -1e9, 1e9), max: snapNum_(n.max, -1e9, 1e9) };
  }).filter(Boolean);
  return { kind: 'formula', name: oneLine_(f.name, 120) || 'Formula', stage: oneLine_(f.stage, 120), type: oneLine_(f.type, 40),
    batchKg: snapNum_(f.batchKg, 0, 1e7), standard: oneLine_(f.standard, 120), basis: f.basis === 'sid' ? 'sid' : 'total',
    sourceId: /^[A-Za-z0-9_-]{1,40}$/.test(String(f.sourceId || '')) ? String(f.sourceId) : '', takenAt: Date.now(), items: items, nutrients: nutrients };
}
/** A suggested revision: only rows of the snapshot, inclusion % 0–100, adding up to 100 (± 0.5). */
function cleanRevision_(snap, list) {
  const byKey = {}; snap.items.forEach(function (x) { byKey[x.key] = x; });
  const seen = {};
  const items = (Array.isArray(list) ? list : []).map(function (it) {
    const key = String(it && it.key || ''), pct = snapNum_(it && it.pct, 0, 100);
    if (!byKey[key]) throw new Error('A suggested row is not in the attached formula.');
    if (pct == null) throw new Error('Inclusion rates must be numbers from 0 to 100.');
    if (seen[key]) throw new Error('A row is listed twice.'); seen[key] = true;
    return { key: key, name: byKey[key].name, pct: Math.round(pct * 10000) / 10000 };
  });
  if (!items.length) throw new Error('Change at least one inclusion rate.');
  const sum = items.reduce(function (t, x) { return t + x.pct; }, 0) + snap.items.filter(function (x) { return !seen[x.key]; }).reduce(function (t, x) { return t + x.pct; }, 0);
  if (Math.abs(sum - 100) > 0.5) throw new Error('The suggested rates add up to ' + (Math.round(sum * 100) / 100) + '%. They must add up to 100%.');
  snap.items.forEach(function (x) { if (!seen[x.key]) items.push({ key: x.key, name: x.name, pct: x.pct }); });
  return items;
}
/** "Board formulas" subfolder of the member's folder (the administrator's is in the members folder). */
function boardFolder_(no) {
  const base = no === ADMIN_LOGIN ? root_() : folderOf_(no);
  if (!base) throw new Error('Member folder not found.');
  const it = base.getFoldersByName(SNAP_FOLDER);
  return it.hasNext() ? it.next() : base.createFolder(SNAP_FOLDER);
}
function saveJsonFile_(no, name, obj) {
  const t = JSON.stringify(obj), id = boardFolder_(no).createFile(name, t, 'application/json').getId();
  if (t.length < 90000) try { CacheService.getScriptCache().put('fj:' + id, t, 21600); } catch (e) {}
  return id;
}
/** Snapshot and revision files never change once written, so they are kept in the script cache (V4.13). */
function readJsonFile_(id) {
  const cache = CacheService.getScriptCache(), k = 'fj:' + id;
  const hit = cache.get(k);
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  let t = null;
  try { t = DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8'); JSON.parse(t); } catch (e) { return null; }
  if (t.length < 90000) try { cache.put(k, t, 21600); } catch (e) {}
  return JSON.parse(t);
}
/** Older board sheets: add the header cells of columns added later. */
function ensureHead_(sh, head) {
  const n = sh.getLastColumn();
  if (n >= head.length) return;
  sh.getRange(1, n + 1, 1, head.length - n).setValues([head.slice(n)]).setFontWeight('bold').setBackground('#e3f1e7');
}

/* ---------------- sheets ---------------- */
/** Opens (or makes, in the members folder) a spreadsheet with the given sheets and header rows. */
function book_(propKey, title, sheets) {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const id = props.getProperty(propKey);
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  // V4.13: once the sheets are known to be set up, skip checking them on every request (each check is a slow call)
  const okKey = 'bk:' + propKey + ':' + Object.keys(sheets).join(',') + ':' + Object.keys(sheets).map(function (n) { return sheets[n].length; }).join(',');
  if (ss && CacheService.getScriptCache().get(okKey) === id) return ss;
  const names = Object.keys(sheets);
  if (!ss) {
    ss = SpreadsheetApp.create(title);
    try { DriveApp.getFileById(ss.getId()).moveTo(root_()); } catch (e) { Logger.log('Could not move ' + title + ': ' + e); }
    ss.getSheets()[0].setName(names[0]);
    props.setProperty(propKey, ss.getId());
  }
  names.forEach(function (n) {
    let sh = ss.getSheetByName(n);
    if (!sh) sh = ss.insertSheet(n);
    if (sh.getLastRow() === 0) {
      sh.appendRow(sheets[n]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, sheets[n].length).setFontWeight('bold').setBackground('#e3f1e7');
    }
    ensureHead_(sh, sheets[n]);
  });
  try { CacheService.getScriptCache().put(okKey, ss.getId(), 21600); } catch (e) {}
  return ss;
}
function reqBook_() { return book_('reqBook', 'PathwaySolution account requests', { Requests: REQ_HEAD }); }
function reqSheet_() { return reqBook_().getSheetByName('Requests'); }
function boardBook_() { return book_('boardBook', 'PathwaySolution board', { Posts: POST_HEAD, Comments: CMT_HEAD, Revisions: REV_HEAD }); }
function rows_(sh) { const n = sh.getLastRow(); return n < 2 ? [] : sh.getRange(2, 1, n - 1, sh.getLastColumn()).getValues(); }
function findRow_(sh, id) {
  id = String(id || '');
  if (!id) return null;
  const v = rows_(sh);
  for (let i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === id) return { row: i + 2, v: v[i] };
  return null;
}
/** Text for a sheet cell: the leading ' keeps Sheets from reading it as a formula, number or date. */
function txt_(s) { s = String(s == null ? '' : s); return s ? "'" + s : ''; }
function oneLine_(s, max) { return String(s || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
function ms_(v) { return v instanceof Date ? v.getTime() : (+v || 0); }
function boardOf_(b) { b = String(b || ''); if (BOARDS.indexOf(b) < 0) throw new Error('Unknown board.'); return b; }
function newId_() { return Date.now().toString(36) + Utilities.getUuid().replace(/-/g, '').slice(0, 6); }
function rate_(key, max, msg) {
  const cache = CacheService.getScriptCache();
  const n = +(cache.get(key) || 0);
  if (n >= max) throw new Error(msg);
  cache.put(key, String(n + 1), 3600);
}

/* ---------------- run from the editor ---------------- */
/** V4.6: run once and allow (Google Sheets, email). Makes the two spreadsheets in the members folder. */
function authorizeV46() {
  Logger.log('Account requests: ' + reqBook_().getUrl());
  Logger.log('Board: ' + boardBook_().getUrl());
  Logger.log('Request emails go to: ' + (adminEmail_() || '(no email found)') + ' · emails left today: ' + MailApp.getRemainingDailyQuota());
}

/* ---------------- V4.16: customer file uploads for review ----------------
 * A member picks the kind of feedback (L1 Auto Formula / L2 Nutrient Check / L3 Consulting), attaches one Excel or
 * text file (max 2 MB) or pastes text, and for L2 a nutrient matrix file (L2 without a matrix is handled as L1),
 * and sends it. The file is mailed as an attachment to the script owner's own Gmail (subject starts with
 * "[PS Upload][L1]" so it can be found later) and logged in the "Uploads" sheet of the spreadsheet
 * "PathwaySolution uploads" in the members folder. No third-party service is called.
 */
const UP_LEVELS = { L1: 'Auto Formula', L2: 'Nutrient Check', L3: 'Technical Consulting' };   // V4.16.1: L2 without a matrix file is handled as L1
const UP_EXT = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', csv: 'text/csv', txt: 'text/plain' };
const UP_MAX_BYTES = 2 * 1024 * 1024, UP_PER_DAY = 5, UP_ALL_PER_DAY = 60, UP_MAX_NOTE = 2000, UP_MAX_TEXT = 50000;
const UP_RULE = 'Only Excel and text (memo) files up to 2 MB are accepted. If your file is larger, contains large images, or is a PDF, please contact us separately.';
const UP_HEAD = ['Received', 'Upload ID', 'Member no.', 'Member name', 'Member email', 'Level', 'File name', 'Size (bytes)', 'Note', 'Status',
  'Answer', 'Answered', 'Result formula file', 'Decision', 'Decided', 'Animal', 'Stage', 'Target / concern',
  'Result formulas', 'Decisions', 'Formulas in file', 'Auto review', 'Review package', 'Handled by', 'Handled at', 'Decline reasons', 'Uploaded file'];   // V4.44: a copy of the file (or pasted text) in Drive, for the team   // V4.34: the member's reason per declined result   // V4.26: who answered it (Auto / Claude draft / Admin) and when   // V4.25: the review package file (Needs review)   // V4.23: formulas found in the file; what the automatic review did   // V4.21: several result formulas per answer (e.g. starter, grower, finisher) and a choice per formula   // V4.18: animal, stage, target   // V4.17: answers, result formula, member's apply/decline
function upBook_() { return book_('upBook', 'PathwaySolution uploads', { Uploads: UP_HEAD }); }
function upSheet_() { return upBook_().getSheetByName('Uploads'); }
/** V4.31: Script Property PS_UPLOAD_LIMIT_EXEMPT = member numbers or login names, comma-separated (e.g. "1011, ahmed-test").
 *  Those members skip the limit of UP_PER_DAY requests in 24 hours; the limit for everyone together stays. */
function upExempt_(w, m) {
  const raw = PropertiesService.getScriptProperties().getProperty('PS_UPLOAD_LIMIT_EXEMPT') || '';
  const L = raw.split(/[,;\n]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
  if (!L.length) return false;
  return [w.no, w.name, m && m.no, m && m.name, m && m.login, m && m.user].some(function (x) { return x != null && L.indexOf(String(x).trim().toLowerCase()) >= 0; });
}
function upOwner_() {
  try { const e = Session.getEffectiveUser().getEmail(); if (e) return e; } catch (err) {}
  return PropertiesService.getScriptProperties().getProperty('adminEmail') || '';
}
/** Checks the first bytes, so a renamed PDF or picture is refused too. */
function upLooksOk_(ext, bytes) {
  const b = function (i) { return bytes[i] & 255; };
  if (bytes.length < 2) return ext === 'csv' || ext === 'txt';
  if (ext === 'xlsx') return b(0) === 0x50 && b(1) === 0x4B;   // PK (zip)
  if (ext === 'xls') return b(0) === 0xD0 && b(1) === 0xCF;    // OLE2
  const n = Math.min(bytes.length, 4096);
  for (let i = 0; i < n; i++) if (b(i) === 0) return false;    // text files have no NUL bytes
  return !(b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46);   // %PDF
}
/** One attached file {name, data(base64)} → {blob, name, size}; throws UP_RULE for a wrong type or size. */
function upFile_(f) {
  const fname = oneLine_(String(f.name || ''), 120).replace(/[\\\/:*?"<>|]+/g, '_');
  const ext = (fname.match(/\.([A-Za-z0-9]+)$/) || ['', ''])[1].toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(UP_EXT, ext)) throw new Error(UP_RULE);
  if (String(f.data).length > Math.ceil(UP_MAX_BYTES / 3) * 4 + 8) throw new Error(UP_RULE);
  let bytes;
  try { bytes = Utilities.base64Decode(String(f.data)); } catch (e) { throw new Error('The file could not be read. Please try again.'); }
  if (!bytes.length) throw new Error('The file is empty.');
  if (bytes.length > UP_MAX_BYTES || !upLooksOk_(ext, bytes)) throw new Error(UP_RULE);
  return { blob: Utilities.newBlob(bytes, UP_EXT[ext], fname), name: fname, size: bytes.length };
}
/** p = {level:'L1'|'L2'|'L3', note, text, file:{name, data(base64)}, matrix:{name, data}} → {id, left, level, email} */
function psUploadSend(sess, p) {
  const w = who_(sess);
  // V4.44: the administrator may send a TEST request (workspace 0000): handled like a member's, marked TEST, no limit, not in the statistics
  const test = !!w.admin;
  p = p || {};
  const asked = String(p.level || '');
  if (!Object.prototype.hasOwnProperty.call(UP_LEVELS, asked)) throw new Error('Please choose what you would like to do.');
  const note = String(p.note || '').slice(0, UP_MAX_NOTE).trim();
  const animal = oneLine_(p.animal, 40), stage = oneLine_(p.stage, 40), target = oneLine_(p.target, 60);   // V4.18
  const text = String(p.text || '');
  if (text.length > UP_MAX_TEXT) throw new Error('The pasted text is too long. Please send it as a file.');
  let blob = null, fname = '', size = 0;
  if (p.file && p.file.data) {
    const F = upFile_(p.file);
    blob = F.blob; fname = F.name; size = F.size;
  } else if (text.trim()) {
    fname = 'pasted-formula.txt';
    blob = Utilities.newBlob(text, 'text/plain', fname);
    size = text.length;
  } else throw new Error('Please attach a file or paste your formula.');
  const mx = asked === 'L2' && p.matrix && p.matrix.data ? upFile_(p.matrix) : null;
  const level = asked === 'L2' && !mx ? 'L1' : asked;
  const lvTxt = level + ' – ' + UP_LEVELS[level] + (level !== asked ? ' (Nutrient Check asked, no matrix file sent)' : '');
  const files = fname + (mx ? ' + matrix: ' + mx.name : '');
  if (mx) size += mx.size;
  const to = upOwner_();
  if (!to) throw new Error('File uploads are not available right now. Please contact us.');
  const m = memberByNo_(w.no) || {};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again.');
  try {
    const sh = upSheet_(), now = Date.now(), since = now - 24 * 3600 * 1000;
    const recent = rows_(sh).filter(function (r) { return ms_(r[0]) > since; });
    const mine = recent.filter(function (r) { return String(r[2]).replace(/^'/, '') === w.no; }).length;
    const exempt = test || upExempt_(w, m);   // V4.31: test accounts listed in PS_UPLOAD_LIMIT_EXEMPT skip the per-member limit
    if (m.trial) {   // V4.45: a trial account sends at most TRIAL_UPLOADS requests in all (archived ones count too)
      const used = rows_(sh).concat(upArchRows_()).filter(function (r) { return upStr_(r[2]) === w.no; }).length;
      if (used >= TRIAL_UPLOADS) throw new Error('A trial account can send ' + TRIAL_UPLOADS + ' AI Review requests. Ask us for a full account to send more.');
    }
    if (mine >= UP_PER_DAY && !exempt) throw new Error('You can send up to ' + UP_PER_DAY + ' files in 24 hours. Please try again later.');
    if (recent.length >= UP_ALL_PER_DAY) throw new Error('We have received many files today. Please try again tomorrow.');
    const id = 'U' + now.toString(36).toUpperCase() + ('0' + Math.floor(Math.random() * 1296).toString(36).toUpperCase()).slice(-2);
    const when = new Date(now);
    const au = upAutoCheck_(p.auto, level);   // V4.23
    let resFile = '';
    if (au.results.length) resFile = saveJsonFile_(w.no, 'AI review ' + id + '.json', { v: 2, results: au.results, auto: true });
    // V4.25: a request that waits for review keeps its review package (Drive) and the mail carries a copy as an attachment
    // V4.39: the package is kept for every request that has one (the team's "Try in formula" then uses the member's own
    // prices and nutrients); it goes with the mail only when the request waits for review
    const pkgAll = p.auto && p.auto.pkg ? upPackage_(p.auto.pkg, id, w.no) : null, pkg = au.state === 'review' ? pkgAll : null;
    const pkgFile = pkgAll ? saveJsonFile_(w.no, 'AI review ' + id + ' package.json', pkgAll) : '';
    const mail = {
      to: to,
      subject: (test ? '[TEST]' : '') + '[PS Upload][' + level + '] ' + w.no + ' ' + fname + (au.state ? ' · Auto: ' + (au.state === 'published' ? 'Published' : 'Needs review' + (upWhy_(au.log).length ? ' – ' + upWhyHead_(upWhy_(au.log)) : '')) : ''),
      body: 'New file for review (PathwaySolution)\n\n' +
        'Upload ID: ' + id + '\n' +
        'Member no.: ' + w.no + '\n' +
        'Member name: ' + (m.name || w.name || '') + '\n' +
        'Member email: ' + (m.email || '(none on file)') + '\n' +
        'Requested: ' + lvTxt + '\n' +
        'File: ' + files + ' (' + size + ' bytes)\n' +
        'Animal: ' + (animal || '–') + '\n' +
        'Stage: ' + (stage || '–') + '\n' +
        'Target / concern: ' + (target || '–') + '\n' +
        'Received: ' + when.toISOString() + '\n' +
        'Handled by: ' + (au.state === 'published' ? 'Auto' : 'waiting (' + (au.state === 'review' ? 'Needs review' : 'Received') + ')') + '\n\n' +
        'Note from the member:\n' + (note || '(none)') + '\n' +
        (au.state === 'review' ? '\nWHY: ' + upWhy_(au.log).map(function (x) { return x.c + (x.items.length ? ' (' + x.items.join(', ') + ')' : ''); }).join(' · ') + '\n' : '') +
        (au.state ? '\nAutomatic review: ' + au.log + '\n' + (au.state === 'published' ? 'The answer is published in the member\'s My requests.' : 'Open AI Review → All requests → Needs review to check and publish it.') + '\n' : '') +
        (pkg ? '\nReview package attached (ps-review-' + id + '.json). To answer by mail, save a Gmail DRAFT (do not send it) with the subject\n[PS Answer] ' + id + '\nand the answer JSON as its text (docs/ps-review-schema.md). It is checked and published within 10 minutes.\n' : ''),
      name: APP_TITLE + ' uploads',
      attachments: (mx ? [blob, mx.blob] : [blob]).concat(pkg ? [Utilities.newBlob(JSON.stringify(pkg, null, 1), 'application/json', 'ps-review-' + id + '.json')] : [])
    };
    if (EMAIL_RE.test(m.email || '')) mail.replyTo = m.email;   // "Reply" in Gmail goes to the member
    MailApp.sendEmail(mail);
    // V4.44: keep a copy of what was sent in the member's folder, so the team can open it from the app (not only from the mail)
    let upCopy = '';
    try { upCopy = boardFolder_(w.no).createFile(blob.copyBlob ? blob.copyBlob() : blob).setName('AI review ' + id + ' upload – ' + fname).getId(); } catch (e) { upCopy = ''; }
    const pub = au.state === 'published';
    sh.appendRow([when, id, txt_(w.no), txt_(test ? 'TEST – Administrator' : (m.name || w.name || '')), txt_(m.email || ''), level !== asked ? level + ' (from L2, no matrix)' : level, txt_(files), size, txt_(note),
      pub ? 'Answered' : au.state === 'review' ? 'Needs review' : 'Received', pub ? txt_(au.answer) : '', pub ? when : '', resFile, '', '', txt_(animal), txt_(stage), txt_(target),
      au.results.length || '', '', au.detected || '', au.state ? txt_(au.log) : '', pkgFile, pub ? 'Auto' : '', pub ? when : '', '', upCopy]);
    return { id: id, left: exempt ? UP_PER_DAY : UP_PER_DAY - mine - 1, email: !!m.email, level: level, auto: au.state };
  } finally { lock.releaseLock(); }
}

/* ---------------- V4.17: AI Review – request list, answers with a result formula, apply / decline ----------------
 * The administrator answers a request in the app (AI Review page): a text answer and, optionally, one of the
 * administrator's formulas as the result. The result is kept as a price-free snapshot (cleanSnapshot_) in a JSON
 * file in the member's "Board formulas" folder; the Uploads row keeps the answer, the time and the file id.
 * Status and Answer can also be typed into the sheet by hand. The member sees their own requests, and for a result
 * formula chooses Apply (the page adds it to their formulas) or Decline; the choice is written to the row.
 */
/** V4.26: who answered a request (Auto / Claude draft / Admin) and when, in the sheet; and a short mail to the owner,
 *  so a weekly count can be taken from the sheet or from Gmail ("Handled by: …"). */
function upHandled_(R, f, by, n) {
  R.sh.getRange(f.row, 24, 1, 2).setValues([[by, new Date()]]);
  if (by === 'Auto') return;   // the [PS Upload] mail already says so
  const to = upOwner_(); if (!to) return;
  try { MailApp.sendEmail({ to: to, subject: '[PS Upload][Answered] ' + upStr_(f.v[1]) + ' · Handled by: ' + by,
    body: 'Upload ID: ' + upStr_(f.v[1]) + '\nMember no.: ' + upStr_(f.v[2]) + '\nLevel: ' + upStr_(f.v[5]) + '\nResults: ' + (n || 0) + '\nHandled by: ' + by + '\nAnswered: ' + new Date().toISOString() + '\n',
    name: APP_TITLE + ' uploads' }); } catch (e) { Logger.log('Handled-by mail: ' + e); }
}
const UP_LIST_MAX = 200, UP_MAX_ANSWER = 5000, UP_MAX_RESULTS = 8;
/** V4.23: the automatic review done in the member's browser (index.html upAuto). It is published only when every check
 *  holds again here: an Auto Formula request, at least one formula found, one result for every formula found, every result
 *  adds up to 100% and is within its standard. Anything else waits as "Needs review" with the reasons (results kept as a draft). */
/* ---------------- V4.34: why a request waits for review, as short headlines ----------------
 * The reasons of the automatic review (or of a rejected draft) are long and technical. upWhy_ sorts them into a few
 * categories: c = a short headline for the team, m = friendly words for the member, items = the ingredients or nutrients
 * named, d = the technical details (team only). */
const UP_WHY = [
  [/Technical Consulting|Nutrient Check with a matrix/i, 'Consulting – manual', 'Handled by our team'],
  [/switched off/i, 'Auto-publish off', 'Checked by our team before it is published'],
  [/could not be read|no formula (was )?found|review stopped|not valid JSON|subject must be|uploadId in the JSON|no request |not waiting for an answer|^error:/i, 'File unreadable', 'We could not read the formula in your file'],
  [/not in your RM Matrix|not one of the member's ingredients|no such formula/i, 'Ingredient not in your list', 'Some ingredients are not in your RM Matrix'],
  [/no price/i, 'Missing price', 'Some ingredients have no price in your RM Matrix'],
  [/left out of the result|must stay as sent|must stay at|every ingredient sent is kept/i, 'Ingredient dropped (premix/additive)', 'A premix or additive needs a manual check'],
  [/DEB|Na\+K/i, 'Salt balance (Na/Cl/DEB)', 'The sodium / chloride balance needs a manual check'],
  [/Library limit|above \d/i, 'Outside Library limit', 'An ingredient is outside its inclusion limit'],
  [/no standard/i, 'No matching standard', 'No standard was found for this animal or stage'],
  [/standard|above its dose|above \d/i, 'Below standard', 'The standard could not be met automatically'],
  [/add(s)? up to/i, 'Amounts don\'t add up', 'The amounts do not add up to 100%'],
  [/formulas answered|more results than|results for \d+ formulas|at most \d+ results/i, 'Formula count mismatch', 'Not every formula could be answered automatically']
];
function upWhy_(log) {
  const t = String(log || '').replace(/^(Needs review|Draft answer rejected|Not published)\s*[–-]\s*/i, '');
  if (!t || /^Published/.test(t)) return [];
  const out = [];
  t.split(/;\s+/).forEach(function (part) {
    const lm = part.match(/^([^:]{1,60}):\s+(.+)$/);   // drop a "Grower: " label (not "no price: …")
    const frag = (lm && !UP_WHY.some(function (w) { return w[0].test(lm[1]); }) && !/could not|price|matrix|left out|ingredients/i.test(lm[1]) ? lm[2] : part).trim();
    if (!frag || /did not pass/i.test(frag)) return;
    const hit = UP_WHY.filter(function (w) { return w[0].test(part); })[0];
    const c = hit ? hit[1] : 'Other', m = hit ? hit[2] : 'Checked by our team';
    let o = out.filter(function (x) { return x.c === c; })[0];
    if (!o) { o = { c: c, m: m, items: [], d: [] }; out.push(o); }
    const li = frag.match(/:\s*(.+)$/);
    if (li && /RM Matrix|no price|left out|must stay as sent|ingredients/i.test(frag)) li[1].split(/,\s*/).forEach(function (x) { x = x.trim(); if (x && o.items.indexOf(x) < 0 && o.items.length < 8) o.items.push(x.slice(0, 60)); });
    else { const np = frag.match(/^no price:\s*(.+)$/i) || frag.match(/^(.+?) must stay at/i);
      if (np && o.items.indexOf(np[1]) < 0 && o.items.length < 8) o.items.push(np[1].slice(0, 60)); }
    if (o.d.indexOf(part) < 0 && o.d.length < 6) o.d.push(part.slice(0, 200));
  });
  if (!out.length) out.push({ c: 'Other', m: 'Checked by our team', items: [], d: [t.slice(0, 200)] });
  // "2 of 3 formulas answered" only follows from the other reasons: shown alone only
  const main = out.filter(function (x) { return !(x.c === 'Formula count mismatch' && x.d.every(function (y) { return /of \d+ formulas answered/.test(y); })); });
  return (main.length ? main : out).slice(0, 5);
}
const upWhyHead_ = function (w) { return w.map(function (x) { return x.c; }).join(', '); };
/** V4.34: the member's reason for declining a result formula */
const UP_DECLINE = ['Too expensive', 'Nutrient concern', 'Ingredient not available', 'Not practical', 'Other'];
function upAutoOff_() {
  return String(PropertiesService.getScriptProperties().getProperty('PS_AUTO_PUBLISH') || '').trim().toLowerCase() === 'off';
}
function upAutoCheck_(a, level) {
  const out = { state: '', results: [], detected: 0, answer: '', log: '' };
  if (!a || typeof a !== 'object') return out;   // an older page: no automatic review
  const why = [];
  out.detected = Math.max(0, Math.min(50, Math.floor(+a.detected || 0)));
  const list = Array.isArray(a.results) ? a.results.slice(0, UP_MAX_RESULTS) : [];
  list.forEach(function (r, i) {
    const x = upResult_(r);
    if (!x) { why.push('result ' + (i + 1) + ' has no formula'); return; }
    const sum = x.formula.items.reduce(function (t, it) { return t + (+it.pct || 0); }, 0);
    if (Math.abs(sum - 100) > 0.5) why.push(x.label + ': adds up to ' + Math.round(sum * 100) / 100 + '%');
    if (!r.check || +r.check.outside !== 0) why.push(x.label + ': not shown to be within the standard');
    // V4.32: nothing sent may be left out and fixed ingredients (premixes, additives) stay as sent; an older page does not say so
    if (!r.check || r.check.dropped !== 0 || r.check.moved !== 0) why.push(x.label + ': not shown that every ingredient sent is kept and premixes stay as sent');
    out.results.push(x);
  });
  (Array.isArray(a.reasons) ? a.reasons : []).slice(0, 10).forEach(function (t) { why.push(upLine_(t, 300)); });
  if (level === 'L3') why.unshift('Technical Consulting is handled by the team');
  else if (level === 'L2') why.unshift('Nutrient Check with a matrix file is checked by the team');
  else {
    if (!out.detected) why.push('no formula found in the file');
    if (out.results.length < out.detected) why.push(out.results.length + ' of ' + out.detected + ' formulas answered');
    if (out.results.length > out.detected) why.push('more results than formulas found');
    if (a.ok !== true) why.push('the automatic review did not pass');
  }
  // V4.33: kill switch – Script Property PS_AUTO_PUBLISH = "off" sends every automatic answer to Needs review
  // (the results and the review package stay; Gmail drafts and "Publish the answer" still work). Unset or anything else = on.
  if (upAutoOff_()) why.push('automatic publishing is switched off (PS_AUTO_PUBLISH = off)');
  const uniq = why.filter(function (t, i) { return t && why.indexOf(t) === i; });
  if (!uniq.length) {
    out.state = 'published';
    out.answer = ['- Automatic least-cost review of ' + out.results.length + ' formula' + (out.results.length > 1 ? 's' : '') + ' with your own RM Matrix prices',
      '- Each result meets every nutrient limit of its standard and adds up to 100%', '- Every ingredient you sent is kept; premixes and additives at the amount you sent (listed with each result)',
      '- Check a result before you use it; applying it adds a new formula and changes nothing else'].concat(
      list.some(function (r) { return r && r.check && +r.check.defaults > 0; }) ? ['- Ingredients not in your RM Matrix use internal data – recommended default values (±5%); add them to your RM Matrix for exact results'] : []).join('\n');
    out.log = 'Published (' + out.results.length + ' of ' + out.detected + ' formulas)';
  } else {
    out.state = 'review';
    out.log = 'Needs review – ' + uniq.join('; ').slice(0, 900);
  }
  return out;
}
function upRows_() { const sh = upSheet_(); return { sh: sh, v: rows_(sh) }; }
function upFind_(R, id) {
  id = String(id || '');
  for (let i = R.v.length - 1; i >= 0; i--) if (String(R.v[i][1]).replace(/^'/, '') === id && id) return { row: i + 2, v: R.v[i] };
  return null;
}
const upStr_ = function (x) { return String(x == null ? '' : x).replace(/^'/, ''); };
function upItem_(r, admin) {
  const o = { id: upStr_(r[1]), at: ms_(r[0]), level: upStr_(r[5]), file: upStr_(r[6]), size: +r[7] || 0, note: upStr_(r[8]),
    status: upStr_(r[9]) || 'Received', answer: upStr_(r[10]), answeredAt: ms_(r[11]), hasFormula: !!upStr_(r[12]),
    decision: upStr_(r[13]), decidedAt: ms_(r[14]), animal: upStr_(r[15]), stage: upStr_(r[16]), target: upStr_(r[17]) };
  o.formulas = o.hasFormula ? (+r[18] || 1) : 0;
  o.test = upStr_(r[2]) === ADMIN_LOGIN;
  if (admin && upStr_(r[26])) o.uploadUrl = 'https://drive.google.com/file/d/' + upStr_(r[26]) + '/view';   // V4.44: a test request of the administrator
  o.decisions = upDecs_(r[19], o.formulas, o.decision);
  // V4.22: "Needs review" (set by the administrator or by a failed check) hides any answer from the member, who sees "In review"
  // V4.34: why it waits for review, and why the member declined a result
  const why = /^needs review/i.test(o.status) ? upWhy_(r[21]) : [];
  o.why = admin ? why : why.map(function (x) { return { c: x.m, items: /list|price/i.test(x.c) ? x.items : [] }; });
  o.declineWhy = upDecWhy_(r[25], o.formulas);
  if (!admin && /^needs review/i.test(o.status)) { o.status = 'In review'; o.answer = ''; o.answeredAt = 0; o.hasFormula = false; o.formulas = 0; o.decisions = []; o.decision = ''; }
  if (admin) { o.memberNo = upStr_(r[2]); o.memberName = upStr_(r[3]); o.memberEmail = upStr_(r[4]); o.detected = +r[20] || 0; o.auto = upStr_(r[21]); o.handledBy = upStr_(r[23]) || (/^answered/i.test(o.status) ? (/^Published/.test(o.auto) ? 'Auto' : 'Admin') : ''); o.handledAt = ms_(r[24]) || 0; }
  return o;
}
/** V4.34: per result formula the member's reason for declining: {c: one of UP_DECLINE, n: a short note} or null */
function upDecWhy_(cell, n) {
  let a = []; try { a = JSON.parse(upStr_(cell) || '[]'); } catch (e) { a = []; }
  if (!Array.isArray(a)) a = [];
  const out = []; for (let i = 0; i < Math.max(n, 1); i++) { const x = a[i]; out.push(x && UP_DECLINE.indexOf(x.c) >= 0 ? { c: x.c, n: upLine_(x.n, 200) } : null); }
  return out;
}
/** Per-formula choices ('Applied' | 'Declined' | ''), one per result formula. Older rows have only the one Decision. */
function upDecs_(cell, n, one) {
  let a = [];
  try { a = JSON.parse(upStr_(cell) || '[]'); } catch (e) { a = []; }
  if (!Array.isArray(a)) a = [];
  if (!a.length && n === 1 && one) a = [one];
  const out = [];
  for (let i = 0; i < n; i++) out.push(a[i] === 'Applied' || a[i] === 'Declined' ? a[i] : '');
  return out;
}
/** The overall Decision: set once every result formula has a choice. */
function upDecSum_(d) {
  const n = d.length, a = d.filter(x => x === 'Applied').length, no = d.filter(x => x === 'Declined').length;
  if (!n || a + no < n) return '';
  return a === n ? 'Applied' : no === n ? 'Declined' : 'Applied ' + a + '/' + n;
}
const upLine_ = function (x, n) { return oneLine_(String(x == null ? '' : x)).slice(0, n || 300); };
/** A result for the member: a label (stage), a short bulleted summary and the formula without prices. */
function upResult_(r) {
  r = r || {};
  const snap = r.formula ? cleanSnapshot_(r.formula) : null;
  if (!snap) return null;
  const s = r.summary || {};
  // V4.34: the formula as sent (names and %, no prices), for "Try in formula"
  const sent = (Array.isArray(r.sent) ? r.sent : []).slice(0, SNAP_MAX_ITEMS).map(function (it) {
    const key = oneLine_(it && it.key, 40), pct = snapNum_(it && it.pct, 0, 100);
    return pct != null && (key || (it && it.name)) ? { key: /^[A-Za-z0-9_.-]+$/.test(key) ? key : '', name: oneLine_(it.name, 120) || key, pct: Math.round(pct * 10000) / 10000 } : null;
  }).filter(Boolean);
  const o = { label: upLine_(r.label, 60) || upLine_(snap.stage, 60) || upLine_(snap.name, 60),
    summary: { cost: upLine_(s.cost), fixed: upLine_(s.fixed), changes: upLine_(s.changes), notes: upLine_(s.notes) }, formula: snap };
  if (sent.length) o.sent = sent;
  return o;
}
/** The saved result file: V4.21 {v:2, results:[…]}; before that one formula snapshot. */
function upResults_(obj) {
  if (!obj || typeof obj !== 'object') return [];
  const ok = function (f) { return !!f && typeof f === 'object' && Array.isArray(f.items); };
  if (Array.isArray(obj.results)) return obj.results.filter(function (r) { return r && ok(r.formula); });
  if (ok(obj.formula)) return [{ label: '', summary: null, formula: obj.formula }];   // a wrapped single formula
  return ok(obj) ? [{ label: '', summary: null, formula: obj }] : [];               // V4.17–V4.20: the snapshot itself
}
/** The result file of a request; if the id in the sheet cannot be opened, the file is looked up by its name
 *  ("AI review <id>.json") in the member's "Board formulas" folder, newest first. */
function upReadResults_(r) {
  const id = upStr_(r[12]).replace(/^.*\/d\/([A-Za-z0-9_-]+).*$/, '$1').trim();
  let L = upResults_(id ? readJsonFile_(id) : null);
  if (L.length) return { results: L };
  try {
    const it = boardFolder_(upStr_(r[2])).getFilesByName('AI review ' + upStr_(r[1]) + '.json');
    let best = null; while (it.hasNext()) { const f = it.next(); if (!best || f.getLastUpdated() > best.getLastUpdated()) best = f; }
    if (best) L = upResults_(JSON.parse(best.getBlob().getDataAsString('UTF-8')));
  } catch (e) { return { results: [], error: String(e && e.message || e).slice(0, 200) }; }
  return L.length ? { results: L } : { results: [], error: 'result file ' + (id || '(none)') + ' not found or not a formula' };
}
/** V4.38: a result without the formula as uploaded gets it from the review package of the request (Drive), matched by
 *  label, else by position. Each result then says where its "sent" came from: 'answer', 'package' or '' (not stored). */
function upFillSent_(results, r, alsoData) {
  if (!results.length) return null;
  const need = results.some(function (x) { return !(Array.isArray(x.sent) && x.sent.length); });
  let pkg = null;
  if ((need || alsoData) && upStr_(r[22])) { try { pkg = readJsonFile_(upStr_(r[22]).replace(/^.*\/d\/([A-Za-z0-9_-]+).*$/, '$1').trim()); } catch (e) { pkg = null; } }
  const F = pkg && Array.isArray(pkg.formulas) ? pkg.formulas : [];
  results.forEach(function (x, i) {
    if (Array.isArray(x.sent) && x.sent.length) { x.sentFrom = 'answer'; return; }
    const lab = String(x.label || '').toLowerCase(), f = F.filter(function (y) { return y && String(y.label || '').toLowerCase() === lab && lab; })[0] || (F.length === results.length ? F[i] : null);
    const rows = f && Array.isArray(f.rows) ? f.rows : [];
    x.sent = rows.filter(function (y) { return y && +y.pct > 0; }).slice(0, 80).map(function (y) { return { key: y.id && /^[A-Za-z0-9_.-]+$/.test(String(y.id)) ? String(y.id) : '', name: upLine_(y.name, 120), pct: Math.round((+y.pct || 0) * 10000) / 10000 }; });
    x.sentFrom = x.sent.length ? 'package' : '';
  });
  return pkg;
}
function upMine_(w, r) { return w.admin || upStr_(r[2]) === w.no; }
/** The signed-in member's requests (the administrator: everyone's), newest first. */
function psUploadList(sess) {
  const w = who_(sess), R = upRows_(), A = upArchRows_();
  const items = R.v.filter(function (r) { return upStr_(r[1]) && upMine_(w, r); }).map(function (r) { return upItem_(r, w.admin); })
    .concat(A.filter(function (r) { return upStr_(r[1]) && upMine_(w, r); }).map(function (r) { const o = upItem_(r, w.admin); o.archived = true; return o; }));   // V4.45
  if (w.admin) {
    const tr = {}; try { allMembers_().forEach(function (m) { if (m.trial) tr[m.no] = true; }); } catch (e) {}
    items.forEach(function (o) { if (tr[o.memberNo]) o.trial = true; });
    psEnsureDaily_();
  }
  items.sort(function (a, b) { return b.at - a.at; });
  return { admin: w.admin, items: items.slice(0, UP_LIST_MAX), archiveDays: ARCH_DAYS };
}
/** Administrator: p = {id, status: 'Received' | 'Needs review' | 'Answered'} → the updated request. "Answered" needs an answer or a result formula. */
function psUploadSetStatus(sess, p) {
  const w = who_(sess);
  if (!w.admin) throw new Error('Only the administrator can change the status.');
  p = p || {};
  const st = ['Received', 'Needs review', 'Answered'].indexOf(p.status) >= 0 ? p.status : '';
  if (!st) throw new Error('Unknown status.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again.');
  try {
    const R = upRows_(), f = upFind_(R, p.id);
    if (!f) throw new Error('This request was not found.');
    if (st === 'Answered' && !upStr_(f.v[10]) && !upStr_(f.v[12])) throw new Error('Write an answer or attach a result formula first.');
    const det = +f.v[20] || 0, n = upStr_(f.v[12]) ? (+f.v[18] || 1) : 0;
    // V4.51: a text-only answer (no result formula at all, e.g. "please add these ingredients with prices") may be published;
    // an answer WITH results must still cover every formula found in the file
    if (st === 'Answered' && det && n > 0 && n < det) throw new Error(det + ' formulas were found in the file but only ' + n + ' have a result. Add the missing ones first.');
    if (st === 'Answered' && !upStr_(f.v[10])) R.sh.getRange(f.row, 11, 1, 2).setValues([['- Reviewed by the Pathway team', new Date()]]);
    else if (st === 'Answered' && !f.v[11]) R.sh.getRange(f.row, 12, 1, 1).setValues([[new Date()]]);
    R.sh.getRange(f.row, 10, 1, 1).setValues([[st]]);
    if (st === 'Answered' && !/^answered/i.test(upStr_(f.v[9]))) upHandled_(R, f, 'Admin', n);
    return psUploadGet(sess, p.id);
  } finally { lock.releaseLock(); }
}
/** One request with its result formula (if any). */
function psUploadGet(sess, id) {
  const w = who_(sess), R = upRows_();
  let f = upFind_(R, id), arch = false;
  if (!f) { f = upFind_({ v: upArchRows_() }, id); arch = !!f; }   // V4.45: archived requests stay readable
  if (!f || !upMine_(w, f.v)) throw new Error('This request was not found.');
  const o = upItem_(f.v, w.admin);
  if (arch) o.archived = true;
  const rr = o.hasFormula ? upReadResults_(f.v) : { results: [] };   // hasFormula is false for a member while in review
  o.results = rr.results;
  if (rr.error && w.admin) o.resultsError = rr.error;
  const pk = upFillSent_(o.results, f.v, w.admin);   // V4.38: the formula as uploaded, for "Try in formula" (also for answers made before V4.34)
  o.formula = o.results.length ? o.results[0].formula : null;   // older clients read one formula
  // V4.39: the team sees the answer with the member's own prices and nutrients (the data it was worked out with)
  if (w.admin && pk && Array.isArray(pk.ingredients)) o.memberData = { ingredients: pk.ingredients.slice(0, 300) };
  return o;
}
/** Administrator: p = {id, answer, results: [{label, summary:{cost, fixed, changes, notes}, formula}]} (or one `formula`, as before) → the updated request.
 *  New results replace the earlier ones; without results the earlier ones stay. Every new answer clears the member's choices. */
function psUploadAnswer(sess, p) {
  const w = who_(sess);
  if (!w.admin) throw new Error('Only the administrator can answer requests.');
  p = p || {};
  const answer = String(p.answer || '').slice(0, UP_MAX_ANSWER).trim();
  const list = Array.isArray(p.results) ? p.results : p.formula ? [{ formula: p.formula }] : [];
  if (list.length > UP_MAX_RESULTS) throw new Error('At most ' + UP_MAX_RESULTS + ' result formulas per answer.');
  const res = list.map(upResult_).filter(Boolean);
  if (!answer && !res.length) throw new Error('Write an answer or attach a result formula.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again.');
  try {
    const R = upRows_(), f = upFind_(R, p.id);
    if (!f) throw new Error('This request was not found.');
    const no = upStr_(f.v[2]);
    const fileId = res.length ? saveJsonFile_(no, 'AI review ' + upStr_(f.v[1]) + '.json', { v: 2, results: res }) : upStr_(f.v[12]);
    const n = res.length || (fileId ? (+f.v[18] || 1) : 0), det = +f.v[20] || 0;
    if (det && n > 0 && n < det) throw new Error(det + ' formulas were found in the file but the answer has ' + n + '. Add a result for every formula, or send the answer text alone (no result formulas).');
    if (det && !n && answer.length < UP_TEXT_MIN) throw new Error('An answer without result formulas needs a message of at least ' + UP_TEXT_MIN + ' characters (e.g. which ingredients to add, with prices).');
    R.sh.getRange(f.row, 10, 1, 6).setValues([['Answered', txt_(answer), new Date(), fileId, '', '']]);
    R.sh.getRange(f.row, 19, 1, 2).setValues([[n || '', '']]);
    upHandled_(R, f, 'Admin', n);
    return psUploadGet(sess, p.id);
  } finally { lock.releaseLock(); }
}
/** Member: p = {id, decision:'applied'|'declined', index (optional: one result formula; left out: every one not yet chosen)}. */
function psUploadDecide(sess, p) {
  const w = who_(sess);
  p = p || {};
  const d = p.decision === 'applied' ? 'Applied' : p.decision === 'declined' ? 'Declined' : '';
  if (!d) throw new Error('Unknown choice.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Busy, please try again.');
  try {
    const R = upRows_(), f = upFind_(R, p.id);
    if (!f || !upMine_(w, f.v)) throw new Error('This request was not found.');
    if (w.admin && upStr_(f.v[2]) !== ADMIN_LOGIN) throw new Error('Only the member who sent the request can decide.');
    if (!upStr_(f.v[12])) throw new Error('This request has no result formula.');
    if (/^needs review/i.test(upStr_(f.v[9]))) throw new Error('This request is still in review.');
    const n = +f.v[18] || 1, ds = upDecs_(f.v[19], n, upStr_(f.v[13])), dw = upDecWhy_(f.v[25], n);
    const rw = d === 'Declined' && p.reason ? { c: UP_DECLINE.indexOf(p.reason.c) >= 0 ? p.reason.c : 'Other', n: upLine_(p.reason.n, 200) } : null;
    if (p.index != null && p.index !== '') {
      const i = Math.floor(+p.index);
      if (!(i >= 0 && i < n)) throw new Error('This result formula was not found.');
      ds[i] = d; dw[i] = rw;
    } else for (let i = 0; i < n; i++) if (!ds[i]) { ds[i] = d; dw[i] = rw; }
    const sum = upDecSum_(ds);
    R.sh.getRange(f.row, 14, 1, 2).setValues([[sum, sum ? new Date() : '']]);
    R.sh.getRange(f.row, 19, 1, 2).setValues([[n, JSON.stringify(ds)]]);
    if (dw.some(Boolean)) R.sh.getRange(f.row, 26, 1, 1).setValues([[JSON.stringify(dw)]]);
    return upItem_(R.sh.getRange(f.row, 1, 1, UP_HEAD.length).getValues()[0], false);
  } finally { lock.releaseLock(); }
}

/* ---------------- V4.25: answers from Gmail drafts ----------------
 * A request that waits for review carries a review package (built by the member's page: the formulas as sent, the member's
 * ingredients with nutrients and prices, the standards). Whoever answers – the team or Claude working from the mail –
 * saves a Gmail DRAFT in the mailbox of the account that owns this script, subject "[PS Answer] <Upload ID>", with the
 * answer JSON as its text. Every 10 minutes psReviewDrafts reads those drafts (drafts only: mail received from anyone
 * else is never read), checks the answer against the package with the same safeguards as the automatic review, and
 * publishes it, or renames the draft "[PS Answer rejected] …" with the reasons. Nothing else in the mailbox is touched.
 * One-time set-up: run psInstallReviewTrigger once in the editor and allow Gmail access. Format: docs/ps-review-schema.md
 */
const UP_PKG_MAX = 600000, UP_DRAFT_TAG = '[PS Answer]', UP_DRAFT_MAX = 20;
const upN_ = function (x) { const v = +x; return isFinite(v) ? v : 0; };
/** The package from the member's page, kept to what the check needs, with the request's id and member number. */
function upPackage_(pkg, id, no) {
  if (!pkg || typeof pkg !== 'object' || !Array.isArray(pkg.formulas) || !Array.isArray(pkg.ingredients)) return null;
  const nk = function (k) { return /^[A-Za-z0-9]{1,12}$/.test(String(k)); };
  const vals = function (o) { const r = {}; Object.keys(o || {}).slice(0, 40).forEach(function (k) { if (!nk(k)) return; const x = o[k] || {}, m = {};
    if (x.min != null && isFinite(+x.min)) m.min = +x.min; if (x.max != null && isFinite(+x.max)) m.max = +x.max; r[k] = m; }); return r; };
  const out = { v: 1, kind: 'ps-review', uploadId: id, memberNo: no, animal: upLine_(pkg.animal, 40), currency: 'BDT', priceNote: 'price per kg in BDT (Tk)',
    nutrients: (Array.isArray(pkg.nutrients) ? pkg.nutrients : []).slice(0, 40).filter(function (n) { return n && nk(n.k); }).map(function (n) { return { k: String(n.k), label: upLine_(n.label, 60), unit: upLine_(n.unit, 16) }; }),
    rules: pkg.rules && typeof pkg.rules === 'object' ? JSON.parse(JSON.stringify(pkg.rules)) : {},
    formulas: pkg.formulas.slice(0, 50).map(function (f) { f = f || {}; return { label: upLine_(f.label, 60), sheet: upLine_(f.sheet, 60), stage: upLine_(f.stage, 30),
      standard: f.standard ? { id: upLine_(f.standard.id, 40), name: upLine_(f.standard.name, 120), vals: vals(f.standard.vals) } : null,
      rows: (Array.isArray(f.rows) ? f.rows : []).slice(0, 80).map(function (r) { r = r || {}; return { name: upLine_(r.name, 80), pct: upN_(r.pct), id: r.id ? upLine_(r.id, 40) : null }; }),
      problems: (Array.isArray(f.problems) ? f.problems : []).slice(0, 10).map(function (t) { return upLine_(t, 300); }) }; }),
    ingredients: pkg.ingredients.slice(0, 300).filter(function (g) { return g && g.id; }).map(function (g) { const nut = {};
      Object.keys(g.nut || {}).slice(0, 40).forEach(function (k) { if (nk(k) && isFinite(+g.nut[k])) nut[k] = +g.nut[k]; });
      return { id: upLine_(g.id, 40), name: upLine_(g.name, 120), cat: upLine_(g.cat, 40), kind: upLine_(g.kind, 40), fixed: g.fixed === true, price: upN_(g.price), nut: nut,
        maxPct: g.maxPct != null && isFinite(+g.maxPct) ? +g.maxPct : null, minPct: g.minPct != null && isFinite(+g.minPct) ? +g.minPct : null, refDoseGt: g.refDoseGt != null && isFinite(+g.refDoseGt) ? +g.refDoseGt : null }; }) };
  return JSON.stringify(out).length > UP_PKG_MAX ? null : out;
}
/** The nutrients of a mix (pct by ingredient id) from the package's ingredient values; DEB from Na, K and Cl. */
function upMix_(pkg, pct) {
  const by = {}; pkg.ingredients.forEach(function (g) { by[g.id] = g; });
  const v = {}, keys = {}; pkg.ingredients.forEach(function (g) { Object.keys(g.nut).forEach(function (k) { keys[k] = 1; }); });
  Object.keys(keys).forEach(function (k) { let t = 0; Object.keys(pct).forEach(function (id) { t += pct[id] / 100 * upN_((by[id] || { nut: {} }).nut[k]); }); v[k] = t; });
  v.DEB = upN_(v.K) > 0 ? upN_(v.Na) * 10000 / 22.99 + upN_(v.K) * 10000 / 39.1 - upN_(v.Cl) * 10000 / 35.45 : 0;
  let cost = 0; Object.keys(pct).forEach(function (id) { cost += pct[id] / 100 * upN_((by[id] || {}).price); });
  v._cost = cost; return v;
}
const upR2_ = function (x) { return (Math.round(x * 100) / 100).toFixed(2); };
/** Checks one answer (the JSON of a draft) against the request's package; returns {ok, results, answer, reasons}. */
const UP_TEXT_MIN = 20;
function upCheckAnswer_(pkg, ans, detected) {
  const why = [], results = [];
  // V4.51: a text-only answer – "results" left out or empty, and a real message – is published as text: the request leaves review
  if ((!Array.isArray(ans.results) || !ans.results.length)) {
    const txt = String(ans.answerText || '').slice(0, UP_MAX_ANSWER).trim();
    if (txt.length >= UP_TEXT_MIN) return { ok: true, results: [], answer: txt, textOnly: true, reasons: [] };
    return { ok: false, results: [], answer: '', reasons: ['no results and no answerText of at least ' + UP_TEXT_MIN + ' characters'] };
  }
  const by = {}, byName = {}; pkg.ingredients.forEach(function (g) { by[g.id] = g; byName[String(g.name).toLowerCase().replace(/\s+/g, ' ').trim()] = g; });
  const list = Array.isArray(ans.results) ? ans.results : [];
  const need = Math.max(pkg.formulas.length, detected || 0);
  if (list.length !== need) why.push(list.length + ' results for ' + need + ' formulas');
  if (list.length > UP_MAX_RESULTS) return { ok: false, reasons: ['at most ' + UP_MAX_RESULTS + ' results'] };
  list.forEach(function (r, i) {
    r = r || {};
    const F = pkg.formulas[i], lab = upLine_(r.label, 60) || (F && F.label) || ('Formula ' + (i + 1)), bad = [];
    if (!F) { why.push(lab + ': no such formula in the request'); return; }
    if (!F.standard) bad.push('no standard in the package for this formula');
    const pct = {};
    (Array.isArray(r.ingredients) ? r.ingredients : []).forEach(function (it) {
      it = it || {};
      const g = it.id && by[it.id] ? by[it.id] : byName[String(it.name || '').toLowerCase().replace(/\s+/g, ' ').trim()];
      const p = +it.pct;
      if (!g) { bad.push('not one of the member\'s ingredients: ' + upLine_(it.name || it.id, 60)); return; }
      if (!isFinite(p) || p < 0 || p > 100) { bad.push(g.name + ': % must be 0 to 100'); return; }
      if (p > 0) pct[g.id] = (pct[g.id] || 0) + p;
    });
    const sum = Object.keys(pct).reduce(function (t, k) { return t + pct[k]; }, 0);
    if (Math.abs(sum - 100) > 0.05) bad.push('adds up to ' + upR2_(sum) + '%');
    Object.keys(pct).forEach(function (id) { const g = by[id];
      if (!g.fixed && !(g.price > 0)) bad.push('no price: ' + g.name);
      if (g.maxPct != null && pct[id] > g.maxPct + 1e-6) bad.push(g.name + ' above ' + g.maxPct + '%');
      if (g.minPct != null && pct[id] < g.minPct - 1e-6) bad.push(g.name + ' below ' + g.minPct + '% (Library limit)');
      if (g.refDoseGt != null && pct[id] * 1e4 > g.refDoseGt * (1 + 1e-6)) bad.push(g.name + ' above its dose');
    });
    // fixed ingredients (premixes, additives, enzymes) stay as sent
    const sent = {}; F.rows.forEach(function (x) { if (x.id) sent[x.id] = (sent[x.id] || 0) + x.pct; });
    pkg.ingredients.forEach(function (g) { if (!g.fixed) return; const a = pct[g.id] || 0, b = sent[g.id] || 0;
      if (Math.abs(a - b) > 0.01) bad.push(g.name + ' must stay at ' + upR2_(b) + '% (sent)'); });
    const v = upMix_(pkg, pct), out = [], nutL = [];
    if (F.standard) Object.keys(F.standard.vals).forEach(function (k) { const s0 = F.standard.vals[k], x = upN_(v[k]);
      if (s0.min != null && x < s0.min - Math.abs(s0.min) * 0.002 - 1e-9) out.push(k + ' ' + upR2_(x) + ' < ' + s0.min);
      if (s0.max != null && x > s0.max + Math.abs(s0.max) * 0.002 + 1e-9) out.push(k + ' ' + upR2_(x) + ' > ' + s0.max);
      const m = pkg.nutrients.filter(function (n) { return n.k === k; })[0] || { label: k, unit: '' };
      nutL.push({ k: k, label: m.label, unit: m.unit, v: Math.round(x * 1e4) / 1e4, min: s0.min == null ? null : s0.min, max: s0.max == null ? null : s0.max }); });
    if (out.length) bad.push('outside the standard: ' + out.join(', '));
    if (bad.length) { why.push(lab + ': ' + bad.join('; ')); return; }
    const before = upMix_(pkg, sent)._cost, after = v._cost, s = r.summary || {};
    // V4.29: a cost comparison only when every ingredient of the formula sent has a price (unmatched or unpriced ones would count
    // as 0 and make the old formula look cheaper); items without a price on both sides (premixes) are named
    const noOld = F.rows.filter(function (x) { const g = x.id && by[x.id]; return x.pct > 0 && (!g || (!g.fixed && !(g.price > 0))); }).map(function (x) { return x.id && by[x.id] ? by[x.id].name : x.name; });
    const noBoth = Object.keys(pct).filter(function (id) { return !(by[id].price > 0); }).map(function (id) { return by[id].name; });
    const costTxt = (noOld.length ? upR2_(after) + ' Tk/kg (no comparison: no price in the formula sent for ' + noOld.slice(0, 4).join(', ') + ')'
      : upR2_(before) + ' → ' + upR2_(after) + ' Tk/kg (' + (after - before >= 0 ? '+' : '') + upR2_(after - before) + ')') + (noBoth.length ? ' · not costed: ' + noBoth.slice(0, 4).join(', ') : '');
    const ch = Object.keys(Object.assign({}, pct, sent)).map(function (id) { return { n: by[id].name, d: (pct[id] || 0) - (sent[id] || 0) }; })
      .filter(function (c) { return Math.abs(c.d) >= 0.05; }).sort(function (a, b) { return Math.abs(b.d) - Math.abs(a.d); }).slice(0, 4);
    const snap = { name: (lab + ' – reviewed').slice(0, 80), stage: F.stage || lab, type: 'Mash', batchKg: 1000, standard: F.standard.name,
      items: Object.keys(pct).map(function (id) { return { key: id, name: by[id].name, pct: Math.round(pct[id] * 1e4) / 1e4 }; }).sort(function (a, b) { return b.pct - a.pct; }), nutrients: nutL };
    results.push(upResult_({ label: lab, formula: snap, summary: {
      cost: noOld.length ? costTxt : (upLine_(s.cost) || costTxt),
      fixed: upLine_(s.fixed) || 'Within ' + F.standard.name,
      changes: upLine_(s.changes) || (ch.length ? ch.map(function (c) { return c.n + ' ' + (c.d > 0 ? '+' : '−') + upR2_(Math.abs(c.d)) + '%'; }).join(', ') : 'No change needed'),
      notes: upLine_(s.notes) } }));
  });
  const answer = String(ans.answerText || '').slice(0, UP_MAX_ANSWER).trim() ||
    ['- Reviewed by the Pathway team with your own RM Matrix prices', '- Each result meets every nutrient limit of its standard and adds up to 100%',
      '- Premixes and additives were kept as you sent them', '- Check a result before you use it; applying it adds a new formula and changes nothing else'].join('\n');
  return { ok: !why.length && results.length === need && need > 0, results: results, answer: answer, reasons: why };
}
/** One draft: publish the answer or give the reasons. */
function upApplyDraft_(id, body) {
  const R = upRows_(), f = upFind_(R, id);
  if (!f) return { ok: false, reasons: ['no request ' + id] };
  const st = upStr_(f.v[9]);
  if (!/^(needs review|received)$/i.test(st)) return { ok: false, reasons: ['request ' + id + ' is ' + (st || 'not open') + ', not waiting for an answer'] };
  const t = String(body || ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  let ans = null; try { ans = JSON.parse(t.slice(a, b + 1)); } catch (e) { return { ok: false, reasons: ['the draft text is not valid JSON'] }; }
  if (!ans || (ans.uploadId && String(ans.uploadId) !== id)) return { ok: false, reasons: ['uploadId in the JSON is not ' + id] };
  const pf = upStr_(f.v[22]), pkg = pf ? readJsonFile_(pf) : null;
  const log = function (txt) { R.sh.getRange(f.row, 22, 1, 1).setValues([[txt_((upStr_(f.v[21]) ? upStr_(f.v[21]) + ' | ' : '') + txt)]]); };
  if (!pkg) { const why = ['no review package for this request (sent before V4.25, or not an Auto Formula request): answer it in the app'];
    log('Draft answer rejected – ' + why[0]); return { ok: false, reasons: why }; }
  const c = upCheckAnswer_(pkg, ans, +f.v[20] || 0);
  if (!c.ok) { log('Draft answer rejected – ' + c.reasons.join('; ').slice(0, 800)); return { ok: false, reasons: c.reasons }; }
  const no = upStr_(f.v[2]), fileId = c.textOnly ? '' : saveJsonFile_(no, 'AI review ' + id + '.json', { v: 2, results: c.results, from: 'draft' });
  R.sh.getRange(f.row, 10, 1, 6).setValues([['Answered', txt_(c.answer), new Date(), fileId, '', '']]);
  R.sh.getRange(f.row, 19, 1, 2).setValues([[c.results.length || '', '']]);
  log(c.textOnly ? 'Draft answer: Published (text only, no result formula)' : 'Draft answer: Published (' + c.results.length + ' of ' + c.results.length + ')');
  upHandled_(R, f, 'Claude draft', c.results.length);
  return { ok: true, n: c.results.length };
}
/** Time-driven (every 10 minutes): the owner's drafts "[PS Answer] <id>". Received mail is never read. */
function psReviewDrafts() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { done: 0, busy: true };
  const owner = upOwner_(), done = [];
  try {
    const drafts = GmailApp.getDrafts();
    for (let i = 0; i < drafts.length && done.length < UP_DRAFT_MAX; i++) {
      const d = drafts[i], m = d.getMessage(), sub = String(m.getSubject() || '').trim();
      if (sub.indexOf(UP_DRAFT_TAG) !== 0) continue;
      const mm = sub.slice(UP_DRAFT_TAG.length).trim().match(/^(U[A-Z0-9]{4,20})$/);
      let r;
      try { r = mm ? upApplyDraft_(mm[1], m.getPlainBody()) : { ok: false, reasons: ['the subject must be "' + UP_DRAFT_TAG + ' <Upload ID>"'] }; }
      catch (e) { r = { ok: false, reasons: ['error: ' + String(e && e.message || e).slice(0, 200)] }; }
      const id = mm ? mm[1] : sub.slice(0, 40);
      if (r.ok) d.deleteDraft();
      else d.update(owner, '[PS Answer rejected] ' + id + ' · ' + upWhyHead_(upWhy_(r.reasons.join('; '))), 'WHY: ' + upWhyHead_(upWhy_(r.reasons.join('; '))) + '\n\nNot published:\n- ' + r.reasons.join('\n- ') + '\n\nFix the answer and save it again as a new draft "' + UP_DRAFT_TAG + ' ' + id + '".\n\n---\n' + m.getPlainBody());
      done.push({ id: id, ok: r.ok, reasons: r.reasons || [] });
    }
  } finally { lock.releaseLock(); }
  return { done: done.length, items: done };
}
/** Administrator, from the app: check the drafts now. */
function psReviewDraftsNow(sess) {
  if (!who_(sess).admin) throw new Error('Only the administrator can do this.');
  return psReviewDrafts();
}
/** Run once in the Apps Script editor (Run → psInstallReviewTrigger) and allow Gmail access: checks the drafts every 10 minutes. */
function psInstallReviewTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'psReviewDrafts') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('psReviewDrafts').timeBased().everyMinutes(10).create();
  return 'psReviewDrafts will run every 10 minutes for ' + upOwner_();
}

/* ---------------- V4.40: default values for an ingredient that is not in the member's RM Matrix ----------------
 * Sources, in this order (the member's own RM Matrix always comes first, in the page):
 *   1. Company lab average – CP, EE, CF, Ca (as fed). Internal data: it lives only in the Apps Script project, in a file
 *      LabAverage.gs that defines PS_LAB_AVG (never in the public repository). Ash, ADF, NDF, total P are not used.
 *   2. Feedtables (INRAE-CIRAD-AFZ) – a Google Sheet "feedtables_reference_…" (sheets PS_compare and Mapping) in the
 *      folder Reference inside PathwaySolution_V4_members: ME (AMEn broiler), CP, CF, EE, Ca, AvP, Na, K, Cl and the
 *      amino acids (total and SID), for whatever the lab table does not give.
 * Only the values of the ingredients asked for are returned; the tables themselves never leave the server. */
const REF_ALIAS = { 'mcp': 'monocalcium phosphate', 'monocalcium phosphate': 'monocalcium phosphate', 'dcp': 'dicalcium phosphate dihydrate',
  'dicalcium phosphate': 'dicalcium phosphate dihydrate', 'ls': 'limestone', 'lsp': 'limestone', 'limestone': 'limestone', 'limestone powder': 'limestone',
  'soya oil': 'soybean oil', 'soybean oil': 'soybean oil', 'sodium bi carb': 'sodium bicarbonate', 'sodium bicarbonate': 'sodium bicarbonate',
  'sodibicurb': 'sodium bicarbonate', 'soda': 'sodium bicarbonate', 'sodi bicarb': 'sodium bicarbonate', 'sodium bi carbonate': 'sodium bicarbonate',
  'bicarb': 'sodium bicarbonate', 'baking soda': 'sodium bicarbonate', 'nahco3': 'sodium bicarbonate', 'salt': 'sodium chloride', 'maize': 'maize', 'corn': 'maize',
  'soya meal': 'soybean meal', 'soybean meal': 'soybean meal', 'sbm': 'soybean meal', 'soya': 'soybean meal', 'soy': 'soybean meal',
  'soyabean meal': 'soybean meal', 'soya bean meal': 'soybean meal', 'soymeal': 'soybean meal', 'soya doc': 'soybean meal', 'soybean': 'soybean meal', 'wheat': 'wheat', 'rice bran': 'rice bran',
  'full fat soya': 'soybean full fat', 'full fat soybean': 'soybean full fat', 'ff soya': 'soybean full fat', 'ffsoya': 'soybean full fat',
  'fish meal': 'fish meal', 'palm oil': 'palm oil', 'ddgs': 'maize distillers dried grains with solubles' };
/* the company lab rows that stand for a generic name (lab names are codes like "3_ GR YEL CORN-(US)") */
const LAB_ALIAS = { 'maize': 'GR YEL CORN-(US)', 'soybean meal': 'SOYBEAN MEAL-LOC', 'wheat': 'GR WHEAT', 'rice bran': 'RICE BRAN POLISH',
  'sodium chloride': 'SALT', 'limestone': 'CA CARB(FINE)', 'dicalcium phosphate dihydrate': 'DCP', 'fish meal': 'BROWN FISH MEAL',
  'soybean oil': 'VEGETABLE OIL(RBD)', 'palm oil': 'VEGETABLE OIL(RBD)', 'barley': 'GR BARLEY', 'molasses': 'MOLASSES',
  'animal fat': 'ANIMAL FAT', 'corn gluten meal': 'CORN GLUTEN', 'palm kernel meal': 'PALM KERNEL MEAL', 'copra meal': 'COPRA MEAL', 'rapeseed meal': 'RAPESEED MEAL-IND' };
const refNorm_ = function (x) { return String(x == null ? '' : x).toLowerCase().replace(/^\s*\d+_\s*/, '').replace(/[^a-z0-9+]+/g, ' ').trim(); };
const REF_MINERAL = /phosphate|limestone|carbonate|chloride|bicarbonate|salt|dcp|mcp/;
/** The company lab table (PS_LAB_AVG from LabAverage.gs, if that file is in the project) as {norm name: {name, CP, EE, CF, Ca}} */
function refLab_() {
  const L = typeof PS_LAB_AVG !== 'undefined' && Array.isArray(PS_LAB_AVG) ? PS_LAB_AVG : [], out = {};
  L.forEach(function (r) { if (!r || !r.name) return; const o = { name: String(r.name).replace(/^\s*\d+_\s*/, '').trim() };
    ['CP', 'EE', 'CF', 'Ca'].forEach(function (k) { const v = r[k]; if (v !== '' && v != null && v !== '.' && isFinite(+v)) o[k] = +v; });
    out[refNorm_(r.name)] = o; });
  return out;
}
/** The Feedtables sheet, parsed: {rows: [{name, id, nut, sid}], map: {norm PS name: norm feed name or id}} or {error} */
function refFeedtables_() {
  // V4.41: the file sits in PathwaySolution_V4_members itself (or its folder Reference): "Raw materia Matrix_reference_2026-12-18.xlsx"
  // or "feedtables_reference_…". A Google Sheet is read directly; an .xlsx is turned into a Google Sheet once (Advanced Drive
  // service), kept next to it and remembered in the Script Property PS_REF_SHEET.
  const NAME = /(matrix_reference|feedtables_reference)/i, props = PropertiesService.getScriptProperties();
  let sheetId = props.getProperty('PS_REF_SHEET'), xlsx = null, gsheet = null, src = '';
  try {
    const dirs = [root_()], sub = root_().getFoldersByName('Reference'); if (sub.hasNext()) dirs.push(sub.next());
    dirs.forEach(function (dir) { const fs = dir.getFiles();
      while (fs.hasNext()) { const f = fs.next(); if (!NAME.test(f.getName()) || f.isTrashed()) continue;
        if (f.getMimeType() === MimeType.GOOGLE_SHEETS) { if (!gsheet || f.getLastUpdated() > gsheet.getLastUpdated()) gsheet = f; }
        else if (/\.xlsx$/i.test(f.getName())) { if (!xlsx || f.getLastUpdated() > xlsx.getLastUpdated()) xlsx = f; } } });
  } catch (e) { return { error: 'Drive: ' + String(e && e.message || e).slice(0, 150) }; }
  if (gsheet && (!xlsx || gsheet.getLastUpdated() >= xlsx.getLastUpdated())) { sheetId = gsheet.getId(); src = gsheet.getName(); }
  else if (xlsx) {
    const memo = props.getProperty('PS_REF_SRC');
    if (!(sheetId && memo === xlsx.getId() + '|' + xlsx.getLastUpdated().getTime())) {
      if (typeof Drive === 'undefined' || !Drive.Files) return { error: 'found ' + xlsx.getName() + ', but it is an .xlsx: open it in Google Sheets and save it as a Google Sheet in the same folder (or turn on the Advanced Drive service)' };
      try {
        const c = Drive.Files.copy({ title: xlsx.getName().replace(/\.xlsx$/i, '') + ' (sheet)', mimeType: MimeType.GOOGLE_SHEETS, name: xlsx.getName().replace(/\.xlsx$/i, '') + ' (sheet)' }, xlsx.getId(), { convert: true });
        sheetId = c.id; props.setProperty('PS_REF_SHEET', sheetId); props.setProperty('PS_REF_SRC', xlsx.getId() + '|' + xlsx.getLastUpdated().getTime());
      } catch (e) { return { error: 'could not convert ' + xlsx.getName() + ': ' + String(e && e.message || e).slice(0, 120) }; }
    }
    src = xlsx.getName();
  }
  if (!sheetId) return { error: 'no "…Matrix_reference_….xlsx" or "feedtables_reference_…" in ' + ROOT_FOLDER_NAME };
  const ck = CacheService.getScriptCache(), key = 'psref_' + sheetId;
  try { const c = ck.get(key); if (c) return JSON.parse(c); } catch (e) { /* not cached */ }
  let ss; try { ss = SpreadsheetApp.openById(sheetId); } catch (e) { props.deleteProperty('PS_REF_SHEET'); return { error: 'reference sheet could not be opened' }; }
  const sh = ss.getSheetByName('PS_compare');
  if (!sh) return { error: 'sheet PS_compare not found in ' + src };
  const out = refParse_(sh.getDataRange().getValues(), ss.getSheetByName('Mapping') ? ss.getSheetByName('Mapping').getDataRange().getValues() : [], src);
  try { const t = JSON.stringify(out); if (t.length < 90000) ck.put(key, t, 21600); } catch (e) { /* too big to cache */ }
  return out;
}
const REF_COLS = [['ME', /^(ame?n?|me)\b.*broiler|^ame?n\b|^me\b/], ['CP', /^cp\b|crude protein/], ['CF', /^cf\b|crude fib/], ['EE', /^ee\b|ether extract|crude fat/],
  ['Ca', /^ca\b|calcium/], ['AvP', /^avp\b|available p/], ['Na', /^na\b|sodium/], ['K', /^k\b|potassium/], ['Cl', /^cl\b|chlorine|chloride/],
  ['MC', /met\s*\+\s*cys|methionine\s*\+\s*cystine|\bm\s*\+\s*c\b|\bsaa\b/], ['Met', /\bmet\b|methionine/], ['Lys', /\blys\b|lysine/], ['Thr', /\bthr\b|threonine/],
  ['Trp', /\btrp\b|tryptophan/], ['Val', /\bval\b|valine/], ['Arg', /\barg\b|arginine/], ['Ile', /\bile\b|isoleucine/]];
function refParse_(v, map, src) {
  if (!v || v.length < 2) return { error: 'PS_compare is empty' };
  const h = v[0].map(function (x) { return String(x || '').toLowerCase().trim(); });
  const nameC = h.findIndex(function (x) { return /feed|name|ingredient/.test(x) && !/mean|min|max|sd/.test(x); }), idC = h.findIndex(function (x) { return /\bid\b/.test(x); });
  if (nameC < 0) return { error: 'no feed name column in PS_compare' };
  const cols = [];
  h.forEach(function (x, i) { if (!/\bmean\b/.test(x)) return;
    const hit = REF_COLS.filter(function (c) { return c[1].test(x) && !(c[0] === 'Met' && /cys/.test(x)); })[0]; if (!hit) return;
    if (/phytate|total p\b/.test(x) && hit[0] !== 'AvP') return;
    cols.push({ k: hit[0], i: i, sid: /\bsid\b|digest/.test(x) }); });
  const rows = v.slice(1).filter(function (r) { return r[nameC]; }).map(function (r) {
    const o = { name: String(r[nameC]).trim(), id: idC >= 0 ? String(r[idC]).trim() : '', nut: {}, sid: {} };
    cols.forEach(function (c) { const x = r[c.i]; if (x === '' || x == null || !isFinite(+x)) return; let y = +x;
      if (c.k === 'ME' && y > 0 && y < 50) y = Math.round(y * 239.006);   // MJ/kg → kcal/kg
      (c.sid ? o.sid : o.nut)[c.k] = y; });
    return o; });
  const m = {};
  if (map && map.length > 1) { const mh = map[0].map(function (x) { return String(x || '').toLowerCase(); });
    const a = mh.findIndex(function (x) { return /ps|pathway|our|ingredient|alias/.test(x); }), b = mh.findIndex(function (x, i) { return i !== a && /feedtables|feed|id/.test(x); });
    if (a >= 0 && b >= 0) map.slice(1).forEach(function (r) { if (r[a] && r[b]) m[refNorm_(r[a])] = refNorm_(r[b]); }); }
  return { rows: rows, map: m, src: src };
}
/* V4.48.1: the name as the tables know it. "Sodibicurb / Soda", "Sodium Bicarbonate (Soda)", "Soya meal 46%" … : the whole
   name first, then each part (split at / ( ) , + -), then each word */
function refAlias_(name) {
  const n = refNorm_(name);
  if (REF_ALIAS[n]) return REF_ALIAS[n];
  const parts = String(name || '').split(/[\/(),+]| - /).map(refNorm_).filter(Boolean);
  for (let i = 0; i < parts.length; i++) if (REF_ALIAS[parts[i]]) return REF_ALIAS[parts[i]];
  const words = n.split(' ');
  for (let i = 0; i < words.length; i++) if (words[i].length >= 4 && REF_ALIAS[words[i]]) return REF_ALIAS[words[i]];
  for (let i = 0; i < parts.length; i++) if (/^(sodium )?bi ?carb/.test(parts[i])) return 'sodium bicarbonate';
  return n;
}
/* pure chemicals: composition from the formula (NaHCO3: Na 27.37 %; NaCl: Na 39.34 %, Cl 60.66 %), not from any table */
const REF_CHEM = { 'sodium bicarbonate': { Na: 27.37, Ca: 0, AvP: 0, CP: 0, ME: 0, Cl: 0, K: 0 }, 'sodium chloride': { Na: 39.34, Cl: 60.66, Ca: 0, AvP: 0, CP: 0, ME: 0, K: 0 } };
function refFind_(rows, key) {
  if (!key) return null;
  const exact = rows.filter(function (r) { return refNorm_(r.name) === key || refNorm_(r.id) === key; })[0];
  if (exact) return exact;
  const words = key.split(' ').filter(Boolean);
  const all = rows.filter(function (r) { const n = refNorm_(r.name); return words.every(function (w) { return (' ' + n + ' ').indexOf(' ' + w) >= 0; }); });
  // V4.45.1: a plain name ("soybean meal") means the regular product: oil-rich, full-fat or expeller variants come last
  const ODD = /^(oil|fat|full|expeller|extruded|dehulled|hulls?|raw|toasted|fermented|concentrate|isolate)$/;
  const RICH = /oil (5 20|20|> ?5|5 to 20)|full fat|expeller|extruded/;
  const pen = function (r) { const n = refNorm_(r.name); if (words.indexOf('full') >= 0 || words.indexOf('fat') >= 0) return 0;
    return (RICH.test(n) ? 2 : 0) + n.split(' ').filter(function (w) { return words.indexOf(w) < 0 && ODD.test(w); }).length; };
  return all.sort(function (p, q) { return pen(p) - pen(q) || p.name.length - q.name.length; })[0] || null;
}
/** Member or team: p = {names: [...], basis: 'total'|'sid'} → {items: [{name, found, refName, src, nut, missing, mineral}], note} */
function psRefDefaults(sess, p) {
  p = p || {};
  const names = (Array.isArray(p.names) ? p.names : []).slice(0, 20).map(function (x) { return upLine_(x, 80); }).filter(Boolean);
  const admin = !!who_(sess).admin, lab = refLab_(), ft = refFeedtables_(), ftRows = ft.rows || [];
  const KEYS = ['ME', 'CP', 'CF', 'EE', 'Ca', 'AvP', 'Na', 'Met', 'MC', 'Lys', 'Thr', 'Val', 'Trp', 'Arg', 'Ile'];
  const items = names.map(function (name) {
    const n = refNorm_(name), al = refAlias_(name), nut = {}, src = [];
    const lk = LAB_ALIAS[al] ? refNorm_(LAB_ALIAS[al]) : null, labRow = lk ? lab[lk] : lab[n];
    if (labRow) { ['CP', 'EE', 'CF', 'Ca'].forEach(function (k) { if (labRow[k] != null) nut[k] = labRow[k]; }); src.push('Company lab average (' + labRow.name + ')'); }
    const fk = ft.map && (ft.map[n] || ft.map[al]);
    const fr = ftRows.length ? (fk ? refFind_(ftRows, fk) : null) || refFind_(ftRows, al) : null;
    if (fr) { const aa = p.basis === 'sid' ? fr.sid : fr.nut; let used = false;
      KEYS.forEach(function (k) { if (nut[k] != null) return; const x = ['Met', 'MC', 'Lys', 'Thr', 'Val', 'Trp', 'Arg', 'Ile'].indexOf(k) >= 0 ? (aa[k] != null ? aa[k] : null) : fr.nut[k]; if (x != null) { nut[k] = x; used = true; } });
      if (fr.nut.K != null) nut.K = fr.nut.K; if (fr.nut.Cl != null) nut.Cl = fr.nut.Cl;
      if (used) src.push('Feedtables (INRAE-CIRAD-AFZ): ' + fr.name); }
    const ch = REF_CHEM[al];   // V4.48.1: a pure chemical (soda, salt): its composition when the tables give nothing
    if (ch && !src.length) { Object.keys(ch).forEach(function (k) { nut[k] = ch[k]; }); src.push('Chemical composition (' + al + ')'); }
    const mineral = REF_MINERAL.test(al);
    const need = mineral ? ['Ca', 'AvP', 'Na'] : ['ME', 'CP', 'Lys', 'Met'];
    // members see only "Internal data – recommended default values"; the team sees the actual source
    return { name: name, found: src.length > 0, refName: admin ? (fr ? fr.name : labRow ? labRow.name : '') : '', src: admin ? src.join('; ') : (src.length ? 'Internal data – recommended default values' : ''), nut: nut, mineral: mineral,
      missing: need.filter(function (k) { return nut[k] == null; }) };
  });
  return { items: items, note: ft.error && admin ? 'Feedtables reference not found: ' + ft.error : '' };
}

/* ---------------- V4.45: 90-day archive and daily jobs ----------------
 * Once a day (psDailyJobs, a time trigger made by psInstallDailyTrigger, or set up by itself the first time the
 * administrator opens the request list): requests answered more than ARCH_DAYS days ago move from the sheet "Uploads" to
 * "Uploads_archive" (same book, same columns), and their Drive files (result formulas, review package, uploaded copy)
 * move to the folder "archive" in PathwaySolution_V4_members. Nothing is deleted. Requests still Received or in
 * Needs review stay where they are, however old. Members and the team still see archived requests (marked archived). */
const ARCH_DAYS = 90, ARCH_SHEET = 'Uploads_archive', ARCH_MAX_PER_RUN = 300;
function upArchSheet_() {
  const b = upBook_(); let sh = b.getSheetByName(ARCH_SHEET);
  if (!sh) { sh = b.insertSheet(ARCH_SHEET); sh.getRange(1, 1, 1, UP_HEAD.length).setValues([UP_HEAD]).setFontWeight('bold').setBackground('#e3f1e7'); sh.setFrozenRows(1); }
  else ensureHead_(sh, UP_HEAD);
  return sh;
}
function upArchRows_() {
  try { const sh = upBook_().getSheetByName(ARCH_SHEET); return sh ? rows_(sh) : []; } catch (e) { return []; }
}
function upCountByMember_() {
  const n = {}; rows_(upSheet_()).concat(upArchRows_()).forEach(function (r) { const k = upStr_(r[2]); if (k) n[k] = (n[k] || 0) + 1; });
  return n;
}
function archFolder_() { const r = root_(), it = r.getFoldersByName('archive'); return it.hasNext() ? it.next() : r.createFolder('archive'); }
/** Moves the finished requests older than ARCH_DAYS. Returns {moved, files}. */
function archiveUploads_(now) {
  now = now || Date.now();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { moved: 0, files: 0, busy: true };
  try {
    const sh = upSheet_(), v = rows_(sh), cut = now - ARCH_DAYS * 864e5, pick = [];
    v.forEach(function (r, i) { if (pick.length < ARCH_MAX_PER_RUN && upStr_(r[1]) && ms_(r[0]) && ms_(r[0]) < cut && /^answered/i.test(upStr_(r[9]))) pick.push({ i: i + 2, r: r }); });
    if (!pick.length) return { moved: 0, files: 0 };
    const ash = upArchSheet_(), W = UP_HEAD.length;
    // text cells keep their leading apostrophe, so member numbers such as 0012 stay text
    const out = pick.map(function (x) { const a = x.r.slice(0, W); while (a.length < W) a.push(''); return a.map(function (c) { return typeof c === 'string' && c !== '' ? "'" + c : c; }); });
    ash.getRange(ash.getLastRow() + 1, 1, out.length, W).setValues(out);
    let files = 0, af = null;
    pick.forEach(function (x) { [12, 22, 26].forEach(function (c) { const id = upStr_(x.r[c]); if (!id) return;
      try { af = af || archFolder_(); DriveApp.getFileById(id).moveTo(af); files++; } catch (e) { Logger.log('Archive file ' + id + ': ' + e); } }); });
    for (let k = pick.length - 1; k >= 0; k--) sh.deleteRow(pick[k].i);
    return { moved: pick.length, files: files };
  } finally { lock.releaseLock(); }
}
/** Trials that ended more than TRIAL_KEEP_DAYS days ago are paused and archived (all data kept, never deleted). */
function trialSweep_(now) {
  now = now || Date.now(); let n = 0;
  allMembers_().forEach(function (m) {
    const t = trialInfo_(m, now);
    if (!t || !t.ended || m.archived || now - t.ends < TRIAL_KEEP_DAYS * 864e5) return;
    m.active = false; m.archived = now; m.trial.autoArchived = true; putMember_(m); n++;
  });
  return n;
}
/** The daily job. */
function psDailyJobs() {
  const a = archiveUploads_(), t = trialSweep_();
  Logger.log('Daily: ' + a.moved + ' requests archived (' + a.files + ' files), ' + t + ' ended trials archived');
  return { archived: a, trials: t };
}
/** Run once in the editor (Run → psInstallDailyTrigger), or let the request list set it up by itself. */
function psInstallDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'psDailyJobs') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('psDailyJobs').timeBased().everyDays(1).atHour(3).create();
  PropertiesService.getScriptProperties().setProperty('PS_DAILY_TRIGGER', String(Date.now()));
  return 'psDailyJobs will run every day at about 3 am (' + Session.getScriptTimeZone() + ')';
}
function psEnsureDaily_() {
  try { if (PropertiesService.getScriptProperties().getProperty('PS_DAILY_TRIGGER')) return; psInstallDailyTrigger(); } catch (e) { Logger.log('Daily trigger not set up: ' + e); }
}
