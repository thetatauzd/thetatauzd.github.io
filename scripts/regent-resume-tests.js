/**
 * Resume uploads in the regent@ script (portal/apps-script/RegentResumes.gs), exactly as scripts/regent-script.js prints it, in a
 * sandbox with a pretended Drive and database (lib/regent-bench.js): nothing touches Google, Firebase or a real file.
 * Above all: nobody touches a resume that is not theirs, a link stays when a resume is replaced and is dead when it is
 * removed, and the script never asks for more of Drive than the files it made itself.
 * Every name is invented. Usage: node scripts/regent-resume-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), vm = require('vm'), R = require('./regent-script.js'), bench = require('./lib/regent-bench.js');
var root = path.join(__dirname, '..'), pass = 0, fail = 0, all = [];
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + String(a).slice(0, 900) + '\n  want ' + String(b).slice(0, 900)); } }
function file(p) { return fs.readFileSync(path.join(root, p), 'utf8'); }
/** The bench, with somebody who holds the members capability and no other. */
function gateway(o) {
  var g = bench.gateway(o); g.db.users.ME = { name: 'Mel Members', email: 'mel@example.com', status: 'active', role: 'brother', perms: { members: true } }; g.db.directory.ME = { name: 'Mel Members', status: 'active' };
  all.push(g); return g;
}
/** Drive says no to these: { share: { code: 403, reason: 'x' } }. */
function says(g, o) { g.driveSays = function (what) { return o[what] || o.all; }; return g; }
function pdfs(g) { return Object.keys(g.files).map(function (id) { return g.files[id]; }).filter(function (f) { return f.mimeType === 'application/pdf'; }); }
function kept(g) { return pdfs(g).filter(function (f) { return !f.trashed; }); }
function folders(g) { return Object.keys(g.files).filter(function (id) { return /folder$/.test(g.files[id].mimeType); }); }
var g, r, x, MB5 = 5 * 1024 * 1024, BROKEN = { code: 500, reason: 'backendError' };

// ── Upload and replace ──
g = gateway(); r = g.resume('B1', '%PDF-1.7 first \xe9\r\n--part--\r\n');
eq('the first one: a link that opens for anyone, with the file as it was', [Object.keys(r), r.ok, g.opens(r.url)], [['ok', 'url'], true, '%PDF-1.7 first \xe9\r\n--part--\r\n']);
x = pdfs(g)[0]; eq('named after the account, marked with its uid, in the folder', [x.name, x.appProperties, g.files[x.parents[0]].name, g.props], ['Ben Example resume.pdf', { uid: 'B1' }, 'Resume bank', { resumeFolder: folders(g)[0] }]);
eq('only that file is shared, to read and nothing else, not the folder', [x.permissions.slice(1), g.files[x.parents[0]].permissions.length], [[{ type: 'anyone', role: 'reader', id: 'anyoneWithLink' }], 1]);
g.db.users.B1.name = 'Ben  Newname\n'; x = g.resume('B1', '%PDF-1.7 second'); eq('the second one: the same link, the new content, one file, the name of today', [x, g.opens(r.url), pdfs(g).length, pdfs(g)[0].name], [r, '%PDF-1.7 second', 1, 'Ben Newname resume.pdf']);
x = g.resume('CO'); eq('somebody else: another file in the same folder', [x.ok, x.url !== r.url, g.opens(r.url), g.opens(x.url), folders(g).length, pdfs(g)[0].parents[0] === pdfs(g)[1].parents[0]], [true, true, '%PDF-1.7 second', '%PDF-1.7 of CO', 1, true]);
eq('the link is one the database takes', /^https:\/\/\S{1,490}$/.test(r.url), true);
['"; x="', "O'Hara \\ Zed", '--part\r\nContent-Type: text/html\r\n\r\nx', '日本 🎉', '', undefined, 5].forEach(function (n) { g = gateway(); g.db.users.B1.name = n; r = g.resume('B1'); eq('a name stays a name: ' + JSON.stringify(n), [r.ok, pdfs(g)[0].name, g.opens(r.url)], [true, (String(n || 'Member').replace(/\s+/g, ' ')) + ' resume.pdf', '%PDF-1.7 of B1']); });

// ── Who may ──
g = gateway(); eq('every approved member, pledges and alumni too', ['B1', 'CO', 'AB', 'PN', 'AL', 'SC', 'AD', 'ME'].filter(function (who) { return !g.resume(who).ok || !g.unresume(who).ok; }), []);
g = gateway(); eq('not a sign-up that waits for approval, nor a sign-in without an account', ['PD', 'OD', 'XX'].map(function (who) { return [g.resume(who).code, g.unresume(who).code]; }), [1, 1, 1].map(function () { return ['not-allowed', 'not-allowed']; }));
eq('not without a sign-in, whatever the file is', [{}, { idToken: 'bad' }, { idToken: 5 }].map(function (y) { return [g.resume('B1', undefined, Object.assign({ idToken: undefined }, y)).code, g.resume('B1', 'text', Object.assign({ idToken: undefined }, y)).code, g.unresume('B1', Object.assign({ idToken: undefined }, y)).code]; }), [1, 1, 1].map(function () { return ['not-signed-in', 'not-signed-in', 'not-signed-in']; }));
eq('and Drive never heard of them', g.drove, []);
g = gateway(); r = g.resume('B1').url; g.drove = [];
eq('the resume of someone else: not for a member, a pledge or the Scribe', ['CO', 'PN', 'SC'].map(function (who) { return [g.resume(who, undefined, { uid: 'B1' }).code, g.unresume(who, { uid: 'B1' }).code]; }), [1, 1, 1].map(function () { return ['not-allowed', 'not-allowed']; })); eq('nothing happened to it', [g.drove, g.opens(r)], [[], '%PDF-1.7 of B1']);
eq('for an admin and the members capability alone, which may not read users: the same file, that person\'s name', ['AD', 'ME'].map(function (who) { x = g.resume(who, '%PDF- by ' + who, { uid: 'B1' }); return [x.url === r, g.opens(r), pdfs(g).length, pdfs(g)[0].name]; }), [[true, '%PDF- by AD', 1, 'Ben Example resume.pdf'], [true, '%PDF- by ME', 1, 'Ben Example resume.pdf']]);
eq('their own uid is nothing special', [g.resume('B1', undefined, { uid: 'B1' }).url === r, g.unresume('B1', { uid: 'B1' }).removed], [true, 1]);
g = gateway(); eq('a uid that makes no sense never means the caller', ['', null, 5, {}, '../users', "B1' or name contains '", 'a b', new Array(130).join('x')].map(function (u) { return [g.resume('AD', undefined, { uid: u }).code, g.unresume('AD', { uid: u }).code].join(); }).filter(function (c) { return c !== 'bad-request,bad-request'; }), []);
eq('nobody by that uid, or a sign-up that waits', [g.resume('AD', undefined, { uid: 'ZZ' }).code, g.resume('AD', undefined, { uid: 'PD' }).code, g.drove], ['not-found', 'not-found', []]);

// ── What is taken ──
eq('not a PDF: it says what to do', ['just text', '', '<html>', 'PK\x03\x04 word', ' %PDF-1.7', '%PDF', '%pdf-1.7'].map(function (t) { g = gateway(); r = g.resume('B1', t); return r.code + g.drove.length + /Save the resume as a PDF first/.test(r.error); }).filter(function (c) { return c !== 'not-a-pdf0true'; }), []);
x = Buffer.from('%PDF-1.7 abc').toString('base64'); eq('nor anything that is not plain base64', [undefined, null, 5, {}, ['JVBERi0x'], x + '\r\n', x + '\r\n--part--', x.slice(0, -1), x.slice(0, -4) + 'ab-_', x + '====', x.slice(0, 8) + '=' + x.slice(9), 'data:application/pdf;base64,' + x].map(function (d) { g = gateway(); r = g.resume('B1', undefined, { data: d }); return r.code + g.drove.length; }).filter(function (c) { return c !== 'not-a-pdf0'; }), []);
eq('one, two or no signs at the end', ['%PDF-1.7 abc', '%PDF-1.7 abcd', '%PDF-1.7 abcde'].map(function (t) { g = gateway(); return g.opens(g.resume('B1', t).url); }), ['%PDF-1.7 abc', '%PDF-1.7 abcd', '%PDF-1.7 abcde']);
function big(n) { return '%PDF-1.7' + new Array(n - 8 + 1).join('x'); }
g = gateway(); r = g.resume('B1', big(MB5)); eq('5 MB exactly', [r.ok, (g.opens(r.url) || '').length], [true, MB5]);
g = gateway(); r = g.resume('B1', big(MB5 + 1)); eq('one byte more: said in words', [r.code, /larger than 5 MB/.test(r.error), g.drove], ['too-large', true, []]);
r = g.resume('B1', big(MB5 + 40000)); eq('far more is not even read', [r, g.fetched.length], [{ ok: false, code: 'bad-request', error: 'Request too large.' }, 2]);
x = new Array(21000).join('x'); eq('every other request keeps its small limit and its answer', [{ action: 'ping', x: x }, { action: 'removeResume', idToken: 'tok-B1', x: x }, { action: 'sendMessage', idToken: 'tok-AD', text: x }, { x: x }, x, '[' + x, JSON.stringify([x])].map(function (b) { return JSON.stringify(gateway().post(b)); }).filter(function (a) { return a !== '{"ok":false,"code":"bad-request","error":"Request too large."}'; }), []);

// ── Sharing ──
g = says(gateway(), { share: { code: 403, reason: 'publishOutNotPermitted' } }); r = g.resume('B1'); eq('it cannot be shared: an error of its own, and nothing stays behind', [r.ok, r.code, 'url' in r, kept(g).length, g.userLocked], [false, 'not-shared', false, 0, false]);
g.driveSays = null; r = g.resume('B1'); eq('the next try works', [r.ok, g.opens(r.url), kept(g).length], [true, '%PDF-1.7 of B1', 1]);
g = says(gateway(), { share: 'lost' }); r = g.resume('B1'); eq('shared, but the answer was lost: the file that is thrown away does not stay open', [r.code, pdfs(g)[0].trashed, pdfs(g)[0].permissions.length], ['not-shared', true, 1]);
g = says(gateway(), { share: BROKEN, trash: BROKEN }); r = g.resume('B1'); eq('nor can it be thrown away', [r.code, kept(g).length], ['not-shared', 1]); g.driveSays = null; r = g.resume('B1', '%PDF- again'); eq('then the next upload takes that file and shares it', [pdfs(g).length, g.opens(r.url)], [1, '%PDF- again']);
says(g, { share: BROKEN }); eq('a shared file is not shared again', [g.resume('B1').ok, g.drove.slice(-2)], [true, ['list', 'update']]);
pdfs(g)[0].permissions.pop(); x = g.resume('B1', '%PDF- third'); eq('one whose sharing was taken away by hand: an error, but it stays', [x.code, kept(g).length], ['not-shared', 1]); g.driveSays = null; eq('and has its old link again afterwards', [g.resume('B1', '%PDF- fourth').url === r.url, g.opens(r.url)], [true, '%PDF- fourth']);
pdfs(g)[0].permissions[1].role = 'writer'; g.resume('B1'); eq('nobody may change it by its link', pdfs(g)[0].permissions.slice(1).map(function (p) { return p.role; }), ['reader']);

// ── Two files of one person ──
/** B1 has two, as when Drive's list does not have the first one yet. CO has one. -> the links of B1, the older first. */
function twice(g) { var a = g.resume('B1', '%PDF- a').url, b; pdfs(g)[0].appProperties.uid = 'later'; b = g.resume('B1', '%PDF- b').url; pdfs(g)[0].appProperties.uid = 'B1'; g.resume('CO'); return [a, b]; }
g = gateway(); x = twice(g); r = g.resume('B1', '%PDF- c'); eq('the newest is kept with its link, the other one is closed and in the trash', [r.url === x[1], g.opens(x[1]), g.opens(x[0]), pdfs(g).map(function (f) { return f.trashed; })], [true, '%PDF- c', null, [true, false, false]]);
g = gateway(); x = twice(g); says(g, { unshare: BROKEN }); r = g.resume('B1', '%PDF- c'); eq('the other one cannot be closed now: the upload counts all the same, and it is not hidden in the trash', [r.ok, r.url === x[1], kept(g).length], [true, true, 3]); g.driveSays = null; g.resume('B1'); eq('the next upload does it', [g.opens(x[0]), kept(g).length], [null, 2]);
g = gateway(); x = twice(g); eq('Remove takes both, and nobody else\'s', [g.unresume('B1'), g.opens(x[0]), g.opens(x[1]), kept(g).length], [{ ok: true, removed: 2 }, null, null, 1]);

// ── Remove ──
g = gateway(); r = g.resume('B1').url; x = g.resume('CO').url; g.drove = [];
eq('off the bank: the link is dead, the file in the trash, the others stay', [g.unresume('B1'), g.opens(r), pdfs(g)[0].trashed, g.opens(x)], [{ ok: true, removed: 1 }, null, true, '%PDF-1.7 of CO']);
eq('the sharing ends before it goes to the trash', g.drove, ['list', 'permissions', 'unshare', 'trash']);
eq('nothing there: fine too', [g.unresume('B1'), gateway().unresume('PN')], [{ ok: true, removed: 0 }, { ok: true, removed: 0 }]);
x = g.resume('B1'); eq('a new one after that is a new file', [x.ok, x.url !== r, g.opens(r), g.opens(x.url)], [true, true, null, '%PDF-1.7 of B1']);
g = gateway(); r = g.resume('B1').url; says(g, { unshare: BROKEN }); eq('it cannot be closed: an error, and it is not hidden in the trash', [g.unresume('B1').code, kept(g).length, g.userLocked], ['server-error', 1, false]);
says(g, { trash: 'dead' }); eq('closed, then Drive is gone: an error, but the link is dead', [g.unresume('B1').code, g.opens(r)], ['server-error', null]); g.driveSays = null; eq('Remove again finishes it', [g.unresume('B1'), kept(g).length], [{ ok: true, removed: 1 }, 0]);
g = gateway(); r = g.resume('B1').url; pdfs(g)[0].trashed = true; x = g.resume('B1', '%PDF- new').url; g.drove = []; eq('one that went to the trash by hand still opens: Remove closes it too, and leaves it there', [g.opens(r), g.unresume('B1'), g.opens(r), g.opens(x), g.drove], ['%PDF-1.7 of B1', { ok: true, removed: 2 }, null, null, ['list', 'permissions', 'unshare', 'trash', 'permissions', 'unshare']]);
g.drove = []; eq('Remove again: nothing left to do', [g.unresume('B1'), g.drove], [{ ok: true, removed: 0 }, ['list', 'permissions', 'permissions']]);
g = gateway(); r = g.resume('B1').url; x = g.resume('CO').url; g.files[g.props.resumeFolder].trashed = true; eq('the same when it went there with the folder, and only for the one who asked', [g.unresume('B1'), g.opens(r), g.opens(x)], [{ ok: true, removed: 1 }, null, '%PDF-1.7 of CO']);
g = gateway(); r = g.resume('B1').url; pdfs(g)[0].trashed = true; says(g, { unshare: BROKEN }); eq('Drive does not close one in the trash: an error, never "nothing there"', g.unresume('B1').code, 'server-error');
g = gateway(); r = g.resume('B1').url; delete g.db.users.B1; delete g.db.directory.B1; eq('an account that is deleted already: exec can still remove its file, the person cannot', [g.unresume('B1').code, g.unresume('ME', { uid: 'B1' }), g.opens(r)], ['not-allowed', { ok: true, removed: 1 }, null]);

// ── The folder ──
g = gateway(); r = g.resume('B1').url; x = g.props.resumeFolder; g.files[x].trashed = true; r = g.resume('CO'); eq('the folder is in the trash: a new one', [r.ok, g.props.resumeFolder !== x, pdfs(g)[1].parents, folders(g).length], [true, true, [g.props.resumeFolder], 2]);
r = g.resume('B1'); eq('a file that went to the trash with it is not used again', [r.ok, kept(g).filter(function (f) { return f.parents[0] === g.props.resumeFolder; }).length], [true, 2]);
g = gateway(); g.props.resumeFolder = 'gone'; r = g.resume('B1'); eq('the folder is gone for good: a new one', [r.ok, g.props.resumeFolder === folders(g)[0]], [true, true]);
g = gateway(); g.resume('B1'); says(g, { get: BROKEN }); eq('Drive cannot say: no second folder, an error', [g.resume('CO').code, folders(g).length, pdfs(g).length], ['server-error', 1, 1]);
g = gateway(); g.resume('B1'); g.drove = []; g.resume('B1'); eq('a replacement needs no folder', g.drove, ['list', 'update']);

// ── Its lock, and the emails ──
g = gateway({ locked: true }); eq('emails are going out: an upload does not wait for them', [g.resume('B1').ok, g.unresume('B1').ok, g.locked], [true, true, true]);
g = gateway({ userLocked: true }); r = g.resume('B1'); eq('another upload: it waits a while, then says so', [r.code, g.unresume('B1').code, g.drove, g.waited >= 5000 && g.waited <= 60000], ['busy', 'busy', [], true]);
g = gateway(); g.resume('B1'); x = g.props.resumeFolder; for (var i = 0; i < 17; i++) g.post({ action: 'sendMessage', idToken: 'tok-AD', id: 'message' + (100 + i), group: 'active', subject: 'No ' + i, text: 'Hi' }); g.send('SC');
eq('the emails leave the folder\'s id alone, and do not take it for an email', [g.props.resumeFolder === x, g.post({ action: 'messages', idToken: 'tok-AD' }).messages.length, g.resume('CO').ok, folders(g).length], [true, 15, true, 1]);

// ── What Drive may answer ──
function said(no) { g = says(gateway(), { all: no }); r = g.resume('B1'); return [r.code, g.unresume('B1').code, g.userLocked]; }
eq('the service is off, or the permission was not given', [{ code: 403, reason: 'accessNotConfigured', message: 'Google Drive API has not been used in project 1 before or it is disabled.' }, { code: 403, reason: 'insufficientPermissions', message: 'Request had insufficient authentication scopes.' }].map(function (no) { return said(no).concat(/owner of regent@ has to finish its setup/.test(r.error)); }), [['not-set-up', 'not-set-up', false, true], ['not-set-up', 'not-set-up', false, true]]);
eq('too fast', [{ code: 429, reason: 'rateLimitExceeded' }, { code: 403, reason: 'userRateLimitExceeded' }].map(said), [['busy', 'busy', false], ['busy', 'busy', false]]);
eq('down, silent, or something new', [BROKEN, { code: 503, reason: 5 }, 'dead', { code: 403, reason: 'other' }].map(said), [1, 1, 1, 1].map(function () { return ['server-error', 'server-error', false]; }));
g = says(gateway(), { create: { code: 403, reason: 'storageQuotaExceeded' } }); r = g.resume('B1'); eq('no room left', [r.code, /is full/.test(r.error), pdfs(g).length], ['full', true, 0]);
g = gateway(); r = g.resume('B1').url; says(g, { update: { code: 403, reason: 'storageQuotaExceeded' } }); eq('no room for a new one: the old one stays', [g.resume('B1', '%PDF- new').code, g.opens(r)], ['full', '%PDF-1.7 of B1']);
g = gateway({ dbDown: true }); eq('the database is down', [g.resume('B1').code, g.drove], ['server-error', []]);

// ── Setup ──
g = gateway(); g.box.setup(); eq('setup makes the folder, says so, and uploads nothing', [g.logs.filter(function (l) { return /^Resumes: can be saved/.test(l); }).length, /NOT COMPLETE/.test(g.logs.join()), g.drove, folders(g).length], [1, false, ['folder'], 1]);
g.box.setup(); r = g.resume('B1'); eq('again: it finds it, and the first upload uses it', [folders(g).length, r.ok, pdfs(g)[0].parents], [1, true, [g.props.resumeFolder]]);
g = says(gateway(), { all: { code: 403, reason: 'x', message: 'Request had insufficient authentication scopes.' } }); g.box.setup(); eq('without the permission it says so', g.logs.filter(function (l) { return /NOT COMPLETE: resumes/.test(l); }).length, 1);
g = gateway(); delete g.box.Drive; g.box.setup(); eq('and when the permissions were not pasted', g.logs.filter(function (l) { return /NOT COMPLETE.*resumes.*--manifest/.test(l); }).length, 1);

// ── What it may see and tell ──
eq('drive.file with and without the weekly emails, never another permission for Drive', [false, true].map(function (w) { return R.manifest(w).oauthScopes.filter(function (s) { return /drive|documents|spreadsheets/.test(s); }); }), [['https://www.googleapis.com/auth/drive.file'], ['https://www.googleapis.com/auth/drive.file']]);
eq('the Drive service too', [false, true].map(function (w) { return R.manifest(w).dependencies.enabledAdvancedServices.filter(function (s) { return s.userSymbol === 'Drive'; }); }), [1, 1].map(function () { return [{ userSymbol: 'Drive', version: 'v3', serviceId: 'drive' }]; }));
eq('in both scripts, and nothing in them needs the whole Drive', [false, true].map(function (w) { var s = R.script(w); return [s.split('function saveResume(').length, /DriveApp|auth\/drive(?!\.file)/.test(s)]; }), [[2, false], [2, false]]);
eq('the log holds no name, link, file id or sign-in', all.map(function (w) { return w.logs.join('\n'); }).join('\n').match(/Example|Newname|Cora|Members|resume\.pdf|file\d+_|https?:|tok-|ya29|JVBER/g), null);
eq('the script asked Drive nothing odd', all.reduce(function (n, w) { return n.concat(w.broken); }, []), []);
x = file('portal/apps-script/RegentResumes.gs'); eq('ES5 like the rest: no arrow, let, const or template string', /=>|\b(?:let|const)\s+[\w$]+\s*[=;]|`/.test(x.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), false);
r = file('portal/apps-script/README.md').split('# Regent gateway')[1] || ''; eq('the README has both actions and the permission', [/`saveResume`/.test(r), /`removeResume`/.test(r), /drive\.file/.test(r)], [true, true, true]);

// ── The page's own calls (portal/js/regent-mail.js) reach these two actions ──
g = gateway(); x = { window: {}, firebase: { auth: function () { return { currentUser: { uid: 'AD', getIdToken: function () { return Promise.resolve('tok-AD'); } } }; } },
  fetch: function (url, q) { return Promise.resolve({ json: function () { return Promise.resolve(JSON.parse(g.box.doPost({ postData: { contents: q.body } }).text)); } }); } };
vm.runInNewContext(file('portal/js/regent-mail.js'), x); x = x.window.RegentMail; r = Buffer.from('%PDF-1.7 page').toString('base64');
x.saveResume(r, 'AD').then(function (mine) {
  return x.saveResume(r, 'B1').then(function (other) {
    eq('the page saves one for the member who asks and one for somebody else', [pdfs(g).map(function (f) { return f.appProperties.uid; }), g.opens(mine.url), g.opens(other.url)], [['AD', 'B1'], '%PDF-1.7 page', '%PDF-1.7 page']);
    return x.removeResume('B1');
  }).then(function (gone) { eq('and removes the right one', [gone.removed, kept(g).map(function (f) { return f.appProperties.uid; })], [1, ['AD']]); });
}).catch(function (e) { eq('the page and the script agree', e.message, ''); }).then(function () {
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
});
