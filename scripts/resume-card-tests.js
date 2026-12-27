#!/usr/bin/env node
/**
 * The resume card (portal/js/resume-card.js), on the two real pages that have it (resume-bank.html, update.html) with their
 * real scripts: regent-mail.js and members-db.js too. The database is in memory; the regent@ script and the phone's file
 * reader are pretended, and either can be held to look at the card while it waits. Checks:
 *   - a first upload, a replacement and Remove, each with what goes to the script and to the database, and in what order;
 *   - "Saved" and "In the resume bank" never before both have answered; one thing at a time;
 *   - every way it can go wrong: not a PDF, too large, a file the phone cannot read, a script that refuses, does not answer
 *     or does not have these actions yet, a database that does not save, a file the script cannot delete;
 *   - a closed file picker, the same file twice, a PDF without a type, a link pasted long ago, a link that is no web address;
 *   - an officer who does it for someone; names and links go in as text.
 * Every name is invented. Never touches the live database or a live script.
 * Usage: node scripts/resume-card-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), makeDb = require('./lib/memory-db.js'), P = require('./lib/open-page.js'), settle = P.settle;
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK: ' + name); }
  else { fail++; console.log('FAIL: ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

var MB = 1024 * 1024, OLD = 'https://drive.google.com/file/d/pasted-long-ago/view', NEW = 'https://drive.google.com/file/d/kept-by-the-script/view';
var PDF = file('resume.pdf', 'application/pdf', '%PDF-1.7 a resume');
/** size: what the phone says it is, when the test wants no real 5 MB. */
function file(name, type, content, size) { return { name: name, type: type, size: size === undefined ? content.length : size, content: content }; }
function b64(f) { return Buffer.from(f.content, 'latin1').toString('base64'); }

function world(profile) {
  var w = {
    users: { uB: { name: 'Bo Brother', role: 'member', status: 'active' }, uP: { name: 'Parker Pledge', role: 'member', status: 'pnm' }, uE: { name: 'Eli Exec', role: 'member', status: 'active', perms: { members: true } } },
    directory: { uB: { name: 'Bo Brother', status: 'active' }, uP: { name: 'Parker Pledge', status: 'pnm' }, uR: { name: 'Riley Sample', status: 'active' }, uX: { name: '<b>Ex</b> Ample', status: 'active' } },
    memberProfiles: { uR: { major: 'Civil Engineering', resumeBankOk: true, resumeUrl: 'https://drive.google.com/file/d/riley/view' } }
  };
  if (profile) w.memberProfiles.uB = profile;
  return makeDb(w);
}

/**
 * Opens a page on that database. The card: p.state(), p.said() [text, 'error' or 'success'], p.buttons(), p.pick(file) (no
 * file: the picker closed), p.remove(). script.answer(body) is what the regent@ script answers (an object, or an Error for no
 * answer at all); script.hold keeps it waiting until script.go(). p.asks: what it was asked; p.did: writes and calls in order.
 */
function open(db, uid, o) {
  o = o || {};
  var waiting = [], script = { hold: false, answer: function (b) { return b.action === 'saveResume' ? { ok: true, url: NEW } : { ok: true, removed: 1 }; }, go: function () { script.hold = false; waiting.splice(0).forEach(function (f) { f(); }); return settle(); } };
  var asks = [], did = [], reads = [], ref = db.ref;
  db.ref = function (p) { var r = ref(p), update = r.update; r.update = function (u) { did.push(u['memberProfiles/' + (o.whose || uid) + '/resumeUrl'] === null ? 'link off' : 'link on'); return update(u); }; return r; };
  return P.open(o.page || 'resume-bank', db, uid, {
    search: o.search,
    auth: { hasPerm: function (p, perm) { return !!(p.perms && p.perms[perm]); }, openUpdate: function () { return Promise.resolve(o.open || { term: null, windowRec: null, nowMs: 2 }); }, letThroughUpdate: function () {} },
    before: function (box) {
      box.firebase.auth = function () { return { currentUser: { uid: uid, getIdToken: function () { return Promise.resolve('sign-in of ' + uid); } } }; };
      box.fetch = function (url, q) {
        var body = JSON.parse(q.body); asks.push(body); did.push(body.action);
        return new Promise(function (ok) { if (script.hold) waiting.push(ok); else ok(); }).then(function () {
          var a = script.answer(body);
          if (a instanceof Error) throw a;
          return { json: function () { return typeof a === 'string' ? Promise.reject(new SyntaxError('not JSON')) : Promise.resolve(a); } };
        });
      };
      box.FileReader = function () {
        var r = this;
        r.readAsDataURL = function (f) {
          reads.push(f.name);
          setImmediate(function () { if (f.broken) return r.onerror(); r.result = 'data:' + (f.type || 'application/octet-stream') + ';base64,' + b64(f); r.onload(); });
        };
      };
    }
  }).then(function (p) {
    var host = p.$('resume-card'), row = host.querySelector('.req-actions'), input = host.querySelector('input'), take = host.querySelector('button'), link = host.querySelector('a');
    function hidden(e) { return !!e.closest('.hidden'); }
    p.host = host; p.input = input; p.take = take; p.link = link; p.script = script; p.asks = asks; p.did = did; p.fileReads = reads;
    p.state = function () { return host.children[1].textContent; };
    p.said = function () { var l = host.querySelector('.status-line'); return [l.textContent, l.classList.contains('error') ? 'error' : l.classList.contains('success') ? 'success' : '']; };
    p.buttons = function () { return [link, host.querySelector('label'), take].filter(function (e) { return !hidden(e) && !hidden(row); }).map(function (e) { return e.textContent; }); };
    p.pick = function (f) { input.files = f ? [f] : []; input.value = f ? 'C:\\fakepath\\' + f.name : ''; input.fire('change'); return settle(); };
    p.remove = function () { take.fire('click'); return settle(); };
    p.mine = function (who) { var v = db.get('memberProfiles/' + (who || uid)) || {}; return [v.resumeUrl === undefined ? null : v.resumeUrl, v.resumeBankOk === undefined ? null : v.resumeBankOk]; };
    p.listed = function () { return p.hidden('rb-card') ? [] : p.all('#rb-list .stack-row-title').map(function (e) { return e.textContent; }); };
    return p;
  });
}
var KEPT = { major: 'Mechanical Engineering', resumeBankOk: true, resumeUrl: OLD };
var IN = 'In the resume bank.', OUT = 'Not in the resume bank.', UP = 'Upload a PDF';
var NOTE = 'PDF, 5 MB at most. Every member, pledges included, can open it, and so can anyone who has the link.';

(async function () {
  var p, db;

  /** Whether leaving the page asks first. */
  function leave(q) { var e = { stopped: false, preventDefault: function () { e.stopped = true; } }; q.keys.beforeunload(e); return e.stopped; }

  // ── Nothing stored ──
  p = await open(world(), 'uB');
  eq('nothing stored: says so, with the one button', [p.host.querySelector('h2').textContent, p.state(), p.buttons(), p.said()], ['Your resume', OUT, [UP], ['', '']]);
  eq('the note about who can open it is there before a file is picked', p.host.textContent.indexOf(NOTE) > 0, true);
  eq('the section is named by the card, the note and the message line belong to the file box, and the message is read out',
    [p.host.closest('section').getAttribute('aria-labelledby'), p.host.querySelector('h2').id, p.input.getAttribute('aria-describedby').split(' ').map(function (id) { return !!p.$(id); }), p.host.querySelector('.status-line').getAttribute('role')], ['resume-h', 'resume-h', [true, true], 'status']);
  eq('the file box is inside its button, hidden from sight only, and asks for a PDF', [p.input.getAttribute('type'), p.input.accept, !!p.input.closest('label.photo-add'), p.input.className, p.input.closest('.hidden')], ['file', 'application/pdf,.pdf', true, 'visually-hidden', null]);

  // ── A first upload, step by step ──
  p.script.hold = true;
  await p.pick(PDF);
  eq('uploading: says so, and is not saved yet', [p.said(), p.state(), p.did], [['Uploading. This takes a few seconds. Stay on this page…', ''], OUT, ['saveResume']]);
  eq('uploading: nothing can be pressed', [p.input.disabled, p.take.disabled], [true, true]);
  await p.pick(PDF); await p.remove();
  eq('a second press does nothing', [p.asks.length, p.asked], [1, []]);
  p.db.stalled = function (kind) { return kind === 'update'; };
  await p.script.go();
  eq('the script has it, the database has not answered: still not saved', [p.said(), p.state(), p.buttons(), p.mine()], [['Saving it to the resume bank…', ''], OUT, [UP], [null, null]]);
  p.db.resume(); await settle();
  eq('both have answered: saved', [p.said(), p.state(), p.buttons(), p.input.disabled], [['Saved.', 'success'], IN, ['Open', 'Replace', 'Remove'], false]);
  eq('the script got the file as it is and the sign-in, and no uid for the own resume', p.asks, [{ action: 'saveResume', idToken: 'sign-in of uB', data: b64(PDF) }]);
  eq('the profile holds the link of the script and the OK', p.mine(), [NEW, true]);
  eq('Open goes to that link, in a new tab, telling it nothing', [p.link.href, p.link.target, p.link.rel], [NEW, '_blank', 'noopener noreferrer']);
  eq('the list below is read again and has the member', p.listed(), ['Bo Brother', 'Riley Sample']);

  // ── The file picker ──
  await p.pick(null);
  eq('the picker closed without a file: nothing happens', [p.asks.length, p.said(), p.state()], [1, ['Saved.', 'success'], IN]);
  await p.pick(PDF);
  eq('the same file again is uploaded again, because the box was emptied (or the phone would see no change)', [p.asks.length, p.input.value, p.said()], [2, '', ['Saved.', 'success']]);
  await p.pick(file('resume.pdf', '', '%PDF-1.4 from a phone'));
  eq('a PDF without a type is taken', [p.asks.length, p.said()[1]], [3, 'success']);
  await p.pick(file('Download', 'application/octet-stream', '%PDF-1.4 without a name'));
  eq('and one with neither a name nor a type of its own', [p.asks.length, p.said()[1]], [4, 'success']);
  await p.pick(file('resume.pdf', 'application/pdf', '%PDF-1.7', 5 * MB));
  eq('exactly 5 MB is taken', [p.asks.length, p.said()[1]], [5, 'success']);

  // ── Refused on the page, before anything is sent ──
  p = await open(world(KEPT), 'uB');
  await p.pick(file('resume.pdf', 'application/pdf', '%PDF-1.7', 5 * MB + 1));
  eq('over 5 MB: refused without reading it', [p.said(), p.fileReads, p.asks], [['That file is larger than 5 MB. Save a smaller PDF and pick it again.', 'error'], [], []]);
  var NOT = ['That file is not a PDF. Save the resume as a PDF and pick it again.', 'error'];
  await p.pick(file('resume.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'PK\u0003\u0004 a Word file'));
  eq('a Word file is refused', [p.said(), p.asks], [NOT, []]);
  await p.pick(file('resume.pdf', 'application/pdf', '\u00ff\u00d8\u00ff\u00e0 a picture with the wrong name'));
  eq('a picture that calls itself a PDF is refused', [p.said(), p.asks], [NOT, []]);
  await p.pick(file('resume.pdf', 'application/pdf', ''));
  eq('an empty file is refused', [p.said(), p.asks], [NOT, []]);
  var broken = file('cloud.pdf', 'application/pdf', '%PDF-1.7'); broken.broken = true;
  await p.pick(broken);
  eq('a file the phone cannot read: said', [p.said(), p.asks], [['That file could not be read. Pick it again.', 'error'], []]);
  eq('after all of that the stored one is as it was, and can be pressed', [p.state(), p.mine(), p.buttons(), p.input.disabled], [IN, [OLD, true], ['Open', 'Replace', 'Remove'], false]);

  // ── The script refuses, does not answer, or is an old one ──
  async function refused(name, answer, want) {
    var q = await open(world(), 'uB'), good = q.script.answer;
    q.script.answer = function () { return answer; };
    await q.pick(PDF);
    eq(name + ': said, and nothing is saved', [q.said(), q.state(), q.mine(), q.did], [[want, 'error'], OUT, [null, null], ['saveResume']]);
    q.script.answer = good; await q.pick(PDF);
    eq(name + ': pressing again works', [q.said(), q.state(), q.mine()], [['Saved.', 'success'], IN, [NEW, true]]);
  }
  await refused('the script refuses', { ok: false, code: 'busy', error: 'Other resumes are being saved right now. Try again in a minute.' }, 'Other resumes are being saved right now. Try again in a minute.');
  await refused('no connection', new TypeError('Failed to fetch'), 'Google did not answer. Check your connection and try again.');
  await refused('an answer that is no JSON', '<html>', 'Google sent an answer this page cannot read. Try again in a minute.');
  await refused('an old script', { ok: false, code: 'bad-request', error: 'Unknown action.' }, 'Resume uploads are not set up yet.');
  await refused('an old script and a real file (it looks at the size first)', { ok: false, code: 'bad-request', error: 'Request too large.' }, 'Resume uploads are not set up yet.');
  await refused('a script whose setup is not finished', { ok: false, code: 'not-set-up', error: 'The script may not save resumes yet.' }, 'The script may not save resumes yet.');

  // ── The script has the file, the database does not save the link ──
  var LOST = 'The file is uploaded, but it is not in the resume bank yet: the database did not save it. Press Upload a PDF again.';
  p = await open(world(), 'uB'); p.db.fails = function (kind) { return kind === 'update'; };
  await p.pick(PDF);
  eq('uploaded, not saved: said, never "Saved", and it can be pressed again or taken away', [p.said(), p.state(), p.buttons(), p.input.disabled, p.listed()], [[LOST, 'error'], OUT, [UP, 'Remove'], false, ['Riley Sample']]);
  p.db.fails = false; await p.pick(PDF);
  eq('pressing again works', [p.said(), p.state(), p.buttons(), p.mine()], [['Saved.', 'success'], IN, ['Open', 'Replace', 'Remove'], [NEW, true]]);
  p = await open(world(KEPT), 'uB'); p.db.fails = function (kind) { return kind === 'update'; };
  await p.pick(PDF);
  eq('the same for a replacement: the old link still counts', [p.said()[0], p.state(), p.link.href], ['The file is uploaded, but the resume bank may still show the old one: the database did not save it. Press Replace again.', IN, OLD]);
  p = await open(world(), 'uB'); p.script.answer = function () { return { ok: true, url: 'javascript:alert(1)' }; };
  await p.pick(PDF);
  eq('an answer with no web address is never stored', [p.said()[1], p.state(), p.mine()], ['error', OUT, [null, null]]);

  // ── A stored one: a link pasted long ago ──
  p = await open(world(KEPT), 'uB');
  eq('a pasted link opens as before', [p.state(), p.buttons(), p.link.href], [IN, ['Open', 'Replace', 'Remove'], OLD]);
  await p.pick(PDF);
  eq('and a PDF takes its place', [p.said()[0], p.mine(), p.link.href, p.db.get('memberProfiles/uB/major')], ['Saved.', [NEW, true], NEW, 'Mechanical Engineering']);
  p = await open(world({ resumeBankOk: true, resumeUrl: 'javascript:alert(1)' }), 'uB');
  eq('a stored link that is no web address is never opened, and can be replaced or removed', [p.state(), p.buttons(), p.link.href], ['The stored link cannot be opened, so the resume bank does not show it.', ['Replace', 'Remove'], '']);
  p = await open(world({ major: 'Math', resumeBankOk: true }), 'uB');
  eq('the old OK without a link is no resume', [p.state(), p.buttons()], [OUT, [UP]]);
  p = await open(world({ resumeBankOk: false, resumeUrl: OLD }), 'uB');
  eq('nor is a link without the OK', [p.state(), p.buttons()], [OUT, [UP]]);

  // ── Remove ──
  p = await open(world(KEPT), 'uB'); p.answer = function () { return false; };
  await p.remove();
  eq('Remove asks first, and No leaves everything', [p.asked, p.did, p.state(), p.said()], [['Take your resume off the resume bank? A PDF uploaded here is deleted too.'], [], IN, ['', '']]);
  p.answer = null; p.script.hold = true;
  await p.remove();
  eq('off the bank first, whatever the script does next', [p.did, p.mine(), p.state(), p.said(), p.listed(), p.input.disabled], [['link off', 'removeResume'], [null, false], OUT, ['Off the resume bank. Deleting the file. Stay on this page…', ''], ['Riley Sample'], true]);
  await p.script.go();
  eq('then the file: removed', [p.said(), p.buttons(), p.asks], [['Removed. The file is no longer shared, and Google deletes it after 30 days.', 'success'], [UP], [{ action: 'removeResume', idToken: 'sign-in of uB' }]]);
  eq('the rest of the profile stays', p.db.get('memberProfiles/uB/major'), 'Mechanical Engineering');
  p = await open(world(KEPT), 'uB'); p.script.answer = function () { return { ok: true, removed: 0 }; };
  await p.remove();
  eq('a pasted link or a file from the old form: off the bank, and it says that the file still opens', [p.said(), p.buttons()], [['Off the resume bank. There was no PDF uploaded here to delete. An older file (from the old Google Form or a pasted link) stays where it is and still opens for whoever has its link.', 'success'], [UP]]);

  p = await open(world(KEPT), 'uB'); p.db.fails = function (kind) { return kind === 'update'; };
  await p.remove();
  eq('Remove when the database does not save: nothing is removed, and the script is not asked', [p.said(), p.state(), p.mine(), p.asks, p.buttons()], [['The database did not save this, so nothing was removed. Press Remove again.', 'error'], IN, [OLD, true], [], ['Open', 'Replace', 'Remove']]);

  p = await open(world(KEPT), 'uB'); p.script.answer = function () { return { ok: false, code: 'server-error', error: 'Google Drive did not answer. Try again in a few minutes.' }; };
  eq('before that, leaving does not ask', leave(p), false);
  await p.remove();
  eq('Remove when the script fails: off the bank, says that the file may still be there, and Remove stays', [p.said(), p.state(), p.mine(), p.listed(), p.buttons(), p.take.disabled],
    [['Off the resume bank, but the file may still be in the chapter Drive. Google Drive did not answer. Try again in a few minutes. Press Remove again before you leave this page. If that does not work, tell exec.', 'error'], OUT, [null, false], ['Riley Sample'], [UP, 'Remove'], false]);
  eq('a reload would forget that file, so leaving asks first', leave(p), true);
  p.script.answer = function () { return { ok: true, removed: 1 }; }; await p.remove();
  eq('and pressing it again deletes the file', [p.asked[1], p.said()[1], p.buttons(), p.asks.length, leave(p)], ['Delete the uploaded file?', 'success', [UP], 2, false]);
  p = await open(world(KEPT), 'uB'); p.script.answer = function () { return { ok: false, code: 'not-signed-in', error: 'Your sign-in has expired. Reload the page and try again.' }; };
  await p.remove();
  eq('an error that says to reload: that advice is left out here', [p.said(), p.buttons()], [['Off the resume bank, but the file may still be in the chapter Drive. Press Remove again before you leave this page. If that does not work, tell exec.', 'error'], [UP, 'Remove']]);
  p = await open(world(KEPT), 'uB'); p.script.answer = function (b) { return b.action === 'saveResume' ? { ok: true, url: NEW } : new TypeError('Failed to fetch'); };
  await p.remove(); await p.pick(PDF);
  eq('or a new upload takes its place', [p.said()[0], p.state(), p.mine(), p.buttons()], ['Saved.', IN, [NEW, true], ['Open', 'Replace', 'Remove']]);

  // ── The rest of the page ──
  db = world(); db.put('memberProfiles', null);
  p = await open(db, 'uP');
  eq('a pledge with an empty bank has the card', [p.state(), p.buttons(), p.text('page-status')], [OUT, [UP], 'No member has shared a resume yet.']);
  await p.pick(PDF);
  eq('and is the first in it, with no profile before', [p.mine(), p.listed(), p.text('page-status')], [[NEW, true], ['Parker Pledge'], '']);
  db = world(KEPT); db.fails = function (kind, at) { return kind === 'once' && at === 'memberProfiles/uB'; };
  p = await open(db, 'uB');
  eq('the own resume cannot be read: said, with no buttons that would guess, and the list is there', [p.state(), p.buttons(), p.listed()], ['The stored resume could not be read. Reload the page to try again.', [], ['Bo Brother', 'Riley Sample']]);
  db = world(KEPT); db.stalled = true;
  p = await open(db, 'uB');
  eq('not read yet: no buttons', [p.state(), p.buttons()], ['Loading…', []]);

  // Leaving while something is on its way asks first; otherwise it does not.
  p = await open(world(), 'uB'); p.script.hold = true;
  var before = leave(p); await p.pick(PDF); var during = leave(p); await p.script.go();
  eq('leaving the page asks only while something is being saved', [before, during, leave(p)], [false, true, false]);

  // ── On the semester update ──
  p = await open(world(), 'uB', { page: 'update' });
  eq('update page with no update open: the card works all the same', [p.hidden('page-body'), p.state(), p.buttons()], [false, OUT, [UP]]);
  await p.pick(PDF);
  eq('and saves by itself: the link and nothing else', [p.said()[0], p.mine(), p.did, p.db.get('updates')], ['Saved.', [NEW, true], ['saveResume', 'link on'], null]);
  p = await open(world(), 'uB', { page: 'update', open: { term: 'S27', windowRec: { opensAtMs: 1 }, nowMs: 2 } });
  await p.pick(PDF);
  eq('with an update open: saved without Send', [p.mine(), p.did, p.text('up-status-line')], [[NEW, true], ['saveResume', 'link on'], '']);
  p.all('input[name="up-status"]')[0].checked = true;
  await p.click('btn-send');
  eq('and Send sends the update and leaves the resume alone', [p.db.get('updates/S27/uB/status'), p.mine(), p.db.get('memberProfiles/uB/source'), p.asks.length], ['active', [NEW, true], 'resume', 1]);

  p = await open(world(), 'uB', { page: 'update', search: '?return=/portal/tracker', open: { term: 'S27', windowRec: { opensAtMs: 1 }, nowMs: 2 } });
  p.all('input[name="up-status"]')[0].checked = true; p.script.answer = function () { return new TypeError('Failed to fetch'); };
  await p.pick(PDF); await p.click('btn-send');
  eq('an upload that failed, then Send: the update is sent, and the page stays and says so', [p.db.get('updates/S27/uB/status'), p.went, p.text('up-status-line')], ['active', [], 'Sent. There is a problem with the resume. See its card above, then go on.']);
  p.script.answer = function () { return { ok: true, url: NEW }; };
  await p.pick(PDF); await p.click('btn-send');
  eq('once the resume is saved, Send goes on', [p.said()[0], p.went], ['Saved.', ['/portal/tracker']]);

  // ── An officer, for someone else ──
  p = await open(world(), 'uE', { page: 'update', search: '?uid=uR', whose: 'uR' });
  eq('an officer sees whose resume it is', [p.host.querySelector('h2').textContent, p.state(), p.link.href], ['Resume of Riley Sample', IN, 'https://drive.google.com/file/d/riley/view']);
  await p.pick(PDF);
  eq('it goes to the script with that uid, and into that profile, marked as the officer\'s', [p.asks[0].uid, p.asks[0].idToken, p.mine('uR'), p.db.get('memberProfiles/uR/updatedBy'), p.db.get('memberProfiles/uE')], ['uR', 'sign-in of uE', [NEW, true], 'uE', null]);
  await p.remove();
  eq('Remove names the person, and the script gets the uid', [p.asked, p.asks[1].uid, p.mine('uR')], [['Take the resume of Riley Sample off the resume bank? A PDF uploaded here is deleted too.'], 'uR', [null, false]]);
  p = await open(world(), 'uE', { page: 'update', search: '?uid=uX', whose: 'uX' });
  eq('a name goes in as text, never as markup', [p.host.querySelector('h2').textContent, p.host.querySelectorAll('b').length], ['Resume of <b>Ex</b> Ample', 0]);

  // ── The file itself ──
  var code = fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', 'resume-card.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  eq('plain ES5, and no markup from data', [/=>|\blet\s|\bconst\s|\bclass\s|`/.test(code), /innerHTML|insertAdjacentHTML/.test(code)], [false, false]);
})().catch(function (e) { fail++; console.log('FAIL: it threw: ' + (e && e.stack || e)); }).then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
});
