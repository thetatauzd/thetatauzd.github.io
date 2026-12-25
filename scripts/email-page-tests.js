/**
 * Email the chapter: the pure part (portal/js/message-core.js) and the page run for real (email.html + js/email.js) on the
 * small test DOM, with a pretended regent@ script. What the script itself does is in regent-gateway-tests.js. Above all:
 * the right people are counted, nothing goes out without a yes, and an email's id is made of its words, so no other text is taken for it.
 * Invented names. Never touches the live database. Usage: node scripts/email-page-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), vm = require('vm'), makeDb = require('./lib/memory-db.js'), open = require('./lib/open-page.js').open, settle = require('./lib/open-page.js').settle, bench = require('./lib/regent-bench.js');
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function has(name, text, re) { if (re.test(text)) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + text + '\n  want ' + re); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
var box = {}; box.window = box; vm.createContext(box);
['ops-core', 'minutes-core', 'message-core'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', f + '.js'), 'utf8'), box, { filename: f + '.js' }); });
var X = box.MessageCore;

var USERS = {
  a: { name: 'Ann Example', email: 'ann@example.com', status: 'active', role: 'admin', positions: { scribe: true, social_chair: true } },
  b: { name: 'Ben Example', email: 'ben@example.com', status: 'active', role: 'brother', positions: { social_chair: true } },
  c: { name: 'Cora Coop', email: 'cora@example.com', status: 'coop', role: 'brother' },
  d: { name: 'Dan Abroad', email: 'dan@example.com', status: 'abroad', role: 'brother', positions: { regent: false } },
  e: { name: 'Same Inbox', email: ' BEN@example.com ', status: 'active', role: 'brother' },
  l: { name: 'Al Alum', email: 'al@example.com', status: 'alumnus', role: 'brother', positions: { treasurer: true } },
  n: { name: 'No Address', status: 'active', role: 'brother' },
  o: { name: 'Odd Address', email: 'x@example.com, y@example.com', status: 'active', role: 'brother' },
  p: { name: 'Pat Pledge', email: 'pat@example.com', status: 'pnm', role: 'pnm' },
  q: { name: 'Quin Pending', email: 'quin@example.com', status: 'active', role: 'pending' },
  r: { name: 'Old Role', email: 'old@example.com', status: 'active', role: 'pnm' }
};

// ── Who ──
var who = {}; X.GROUPS.forEach(function (g) { who[g.key] = X.recipients(USERS, g.key, {}).map(function (p) { return p.uid; }).join(''); });
eq('each group: no alumni, pending sign-ups or bad addresses, one inbox once', who, { brothers: 'abcd', active: 'ab', away: 'cd', everyone: 'abcdpr', pledges: 'pr', officers: 'ab', exec: 'a' });
eq('a group that does not exist is nobody', [X.recipients(USERS, 'all', {}), X.recipients(USERS, '', {}), X.recipients(null, 'active', {})], [[], [], []]);
eq('a position made exec in Chapter Settings counts', X.recipients(USERS, 'exec', { positions: { social_chair: { label: 'Social Chair', group: 'officer', order: 31 } } }).map(function (p) { return p.uid; }), ['a', 'b']);

// ── What is written ──
eq('a good one has no problems', X.problems({ group: 'active', subject: 'Hi', text: 'There' }), []);
eq('everything missing is named', X.problems({}).length, 3);
eq('spaces are not a message', X.problems({ group: 'active', subject: ' \n ', text: ' \n\t ' }).length, 2);
eq('too long: the subject, the message, and one full of emoji', [X.problems({ group: 'active', subject: new Array(122).join('x'), text: 'x' }).length, X.problems({ group: 'active', subject: 'x', text: new Array(5002).join('x') }).length, X.problems({ group: 'active', subject: 'x', text: new Array(2200).join('\ud83d\ude00') }).length, X.problems({ group: 'active', subject: 'x', text: new Array(5001).join('x') }).length], [1, 1, 1, 0]);
eq('half an emoji does not break it', X.problems({ group: 'active', subject: 'x', text: 'a\ud83d' }), []);
eq('a subject is one line', X.clean({ subject: ' Dues\r\nBcc: x@example.com ' }).subject, 'Dues Bcc: x@example.com');
eq('the sender: the first position in order, or the name alone', [X.sender(USERS.a, {}), X.sender(USERS.c, {}), X.sender(null, {})], ['Ann Example, Scribe', 'Cora Coop', 'An officer']);
var mail = X.email({ group: 'active', subject: 'Dues', text: 'Hi <b>all</b>,\n\nPay here: https://example.com/a?b=1&c=2.\n- one\n- two\n\nThanks,\nAnn' }, 'Ann Example, Scribe');
eq('markup stays text, a link is a link, bullets are a list', [mail.html.indexOf('&lt;b&gt;all') > 0, /<a style="[^"]+" href="https:\/\/example\.com\/a\?b=1&amp;c=2"/.test(mail.html), (mail.html.match(/<li /g) || []).length, /<b>|<script/.test(mail.html)], [true, true, 2, false]);
has('it says who sent it, to whom, and where answers go', mail.text, /Thanks,\nAnn\n\nSent by Ann Example, Scribe, to every Active brother\. Replies go to regent@thetatauzd\.org\.$/);
eq('no style sheet and no class: mail programs drop them', /<style|class=/.test(mail.html), false);

eq('a phone number, a password: pointed at', [X.warnings({ subject: 'Hi', text: 'Text me at 803-555-0142' }), X.warnings({ subject: 'The password', text: 'x' }), X.warnings({ subject: 'Hi', text: 'At 7, mail regent@thetatauzd.org' })], [['a phone number'], ['ritual or a password'], []]);

// ── The page ──
function world() { return { settings: { currentTerm: 'S27' }, users: JSON.parse(JSON.stringify(USERS)), directory: {} }; }
/** answers: what the script says to each real send, in order; a text is an error code, and { lost: {...} } an answer that never arrives.
 *  Like the real one it keeps a list of what reached somebody (pg.script.list). Everything asked of it is in pg.sent. The real script is further down. */
function page(o) {
  o = o || {};
  var asked = [], answers = (o.answers || []).slice(), store = o.store || {}, script = { list: o.list || [], quota: 'quota' in o ? o.quota : 1500, old: !!o.old, down: !!o.down, at: o.at };
  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }
  var fake = { isConfigured: function () { return true; }, messages: function () { script.read = (script.read || 0) + 1; return script.old ? Promise.reject(err('bad-request', 'Unknown action.')) : script.down ? Promise.reject(err('network', 'No connection.')) : Promise.resolve(JSON.parse(JSON.stringify({ quota: script.quota, messages: script.list }))); },
    sendMessage: function (m, test) { asked.push(Object.assign({ test: test }, m)); if (test) return Promise.resolve({ sent: 1 }); var a = answers.shift() || { sent: 2, left: 0, failed: 0 }, r; if (typeof a === 'string') return Promise.reject(err(a, 'Code ' + a + '.')); r = keep(m, a.lost || a); return a.lost ? Promise.reject(err('network', 'No connection.')) : Promise.resolve(Object.assign({ reached: r.sent, waiting: r.left }, a)); } };
  function keep(m, a) {
    var r = script.list.filter(function (x) { return x.id === m.id; })[0];
    if (!r) { r = { id: m.id, group: m.group, subject: m.subject, name: 'Ann Example, Scribe', at: '2027-02-20T02:00:00Z', sent: 0 }; if (a.sent) script.list = [r].concat(script.list); }
    r.sent += a.sent; r.left = a.left + a.failed; r.failed = a.failed; return r;
  }
  var ls = { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { store[k] = v; }, removeItem: function (k) { delete store[k]; } };
  var db = makeDb(world());
  return open('email', db, 'a', { instead: { 'regent-mail': { RegentMail: fake, localStorage: ls } } }).then(function (p) {
    p.sent = asked; p.store = store; p.script = script;
    p.write = function (g, s, t) { p.$('em-group').value = g; p.$('em-subject').value = s; p.$('em-text').value = t; p.$('em-form').fire('input', { target: p.$('em-text') }); };
    return p;
  });
}

(async function () {
  var p = await page(), first, again, g, s, q;
  eq('every group with its count', p.$('em-group').innerHTML.match(/: \d+/g).join(''), ': 4: 2: 2: 6: 2: 2: 1');
  has('what regent@ has left', p.text('em-quota'), /1500 more emails today/);
  await p.click('btn-look'); eq('nothing filled in: it says what is missing and stays', [p.all('#em-bad li').length, p.hidden('review')], [3, true]);
  p.write('exec', 'Exec Sunday', 'At 6.'); await p.click('btn-look');
  has('the last look says who and how many', p.text('rv-to'), /To exec: 1 person, one email each/); eq('and shows the email', [p.text('rv-subject'), /At 6\./.test(p.$('rv-mail').innerHTML), p.hidden('em-form'), p.text('btn-send')], ['Exec Sunday', true, true, 'Send to 1 person']);
  await p.click('btn-back'); p.write('active', 'Chapter Sunday', 'At 7.'); await p.click('btn-look');
  eq('looking sends nothing', p.sent.length, 0);
  await p.click('btn-test'); eq('a test is a test', p.sent.map(function (m) { return m.test; }), [true]); has('and says so', p.text('em-status'), /only/);
  p.answer = function () { return false; }; await p.click('btn-send'); eq('no to the question: nothing goes out', [p.sent.length, p.asked.length], [1, 1]); has('the question says how many and that it is final', p.asked[0], /2 people.*every Active brother.*cannot be taken back/);
  p.answer = null; await p.click('btn-send');
  eq('yes: once, with what was written', p.sent.slice(1).map(function (m) { return [m.test, m.group, m.subject, m.text, /^[a-z0-9]{26}$/.test(m.id)]; }), [[false, 'active', 'Chapter Sunday', 'At 7.', true]]);
  has('it says so', p.text('em-status'), /^Sent to 2 people\.$/); eq('and the form is empty for the next one, with another id', [p.$('em-subject').value, p.hidden('review'), Object.keys(p.store).length], ['', true, 0]);
  has('who sent what to how many is in the change log', JSON.stringify(p.db.get('changeLog/S27')), /Emailed \\"Chapter Sunday\\" to every Active brother: 2 of 2/);

  // ── When it does not go in one piece ──
  p = await page({ answers: [{ sent: 1, left: 1, failed: 0 }, { sent: 1, left: 0, failed: 0 }] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send');
  eq('the script stopped halfway: asked again with the same id', [p.sent.length, p.sent[0].id === p.sent[1].id, p.text('em-status')], [2, true, 'Sent to 2 people.']);
  p = await page({ answers: [{ sent: 1, left: 1, failed: 0 }, { sent: 0, left: 1, failed: 0 }] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send');
  has('no emails left halfway: how the rest get it', p.text('em-status'), /^1 of 2 people have it\. For the rest, press Send to the other 1 under Sent, tomorrow if/); eq('the script keeps it from here, so the draft is gone', p.$('em-text').value, '');
  p = await page({ answers: ['network'] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send');
  has('no answer is not a no', p.text('em-status'), /not known yet.*nobody gets it twice/); eq('the text stays', p.$('em-text').value, 'T'); await p.click('btn-send');
  eq('and pressing again is the same email', [p.sent[0].id === p.sent[1].id, p.text('em-status')], [true, 'Sent to 2 people.']);
  p = await page({ answers: ['changed', { sent: 2, left: 0, failed: 0 }] }); p.write('active', 'S', 'T2'); await p.click('btn-look'); await p.click('btn-send');
  has('changed after part of it went out: what the two ways are', p.text('em-status'), /list under Sent.*as a new email/); await p.click('btn-send'); eq('then it is a new one', p.sent[0].id === p.sent[1].id, false);
  p = await page({ answers: [{ sent: 1, left: 1, failed: 0 }, 'not-allowed'] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('a plain no halfway: how far it got', p.text('em-status'), /^1 of 2 people have it\. Then it stopped: Code not-allowed\./); has('and the log has no "maybe"', JSON.stringify(p.db.get('changeLog/S27')), /: 1 of 2"/);
  p = await page({ answers: ['not-allowed'] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('a plain no', p.text('em-status'), /^It did not go out: Code not-allowed\./); eq('and it can be tried again', [p.$('btn-send').disabled, p.$('em-form').disabled], [false, false]);
  p = await page({ answers: [{ sent: 1, left: 0, failed: 1 }] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('an address that does not work can be tried again', p.text('em-status') + p.$('em-sent').innerHTML, /^1 of 2 people have it\. Google refused 1 address\. For the rest, press Send to the other 1 under Sent\. If Google keeps refusing.*1 address did not work.*Send to the other 1</);

  // ── What the reviewers broke (December 2026) ──
  p = await page({ answers: ['refused', 'quota'] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('Google refused: a plain no', p.text('em-status'), /^It did not go out/); eq('it reached nobody: the text and its id stay, nothing is in the change log', [p.$('em-text').value, Object.keys(p.store).length, p.db.get('changeLog/S27') || null], ['T', 1, null]);
  await p.click('btn-send'); eq('and a plain no says so', [p.text('em-status'), p.$('em-text').value, p.sent[0].id === p.sent[1].id], ['It did not go out: Code quota.', 'T', true]);
  p = await page({ answers: [{ lost: { sent: 1, left: 1, failed: 0 } }, { sent: 0, left: 1, failed: 0 }] }); p.script.down = true; p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('the answer and the list are lost: not known', p.text('em-status'), /^It is not known yet whether it went out/);
  p.script.down = false; p.script.quota = 0; await p.click('btn-send'); has('pressed again with none left: never that it did not go out', p.text('em-status'), /^1 of 2 people have it/); has('and it is in the change log', JSON.stringify(p.db.get('changeLog/S27')), /: 1 of 2/);
  p = await page({ answers: [{ lost: { sent: 2, left: 0, failed: 0 } }] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); eq('the answer is lost but the list has it: it went out, said once and logged once', [p.text('em-status'), p.sent.length, p.$('em-text').value, Object.keys(p.db.get('changeLog/S27')).length], ['Sent to 2 people.', 1, '', 1]);
  p = await page({ quota: 0 }); p.write('active', 'S', 'T'); await p.click('btn-look'); again = p.$('btn-send').disabled; p.script.quota = 100; await p.click('btn-back'); await p.click('btn-look'); eq('a page left open since yesterday asks again', [again, p.$('btn-send').disabled, p.hidden('rv-warn')], [true, false, true]);
  p = await page({ old: true }); p.write('active', 'S', 'T'); await p.click('btn-look'); eq('the old script: both buttons are off', [p.$('btn-send').disabled, p.$('btn-test').disabled], [true, true]); has('and it says why', p.text('rv-warn'), /cannot send yet.*Tell whoever looks after the website/);
  p = await page(); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('an evening email has the day it was here, not in London', p.$('em-sent').innerHTML, /Feb 19/);

  // ── The daily limit, and what may not belong in it ──
  p = await page(); p.write('active', 'S', 'Call 803-555-0142'); await p.click('btn-look'); eq('a phone number: asked about, not stopped', [p.text('rv-warn'), p.$('btn-send').disabled], ['It has a phone number in it. Is that meant?', false]);
  p = await page({ quota: 1 }); p.write('active', 'S', 'T'); await p.click('btn-look'); has('fewer left than people: said before sending', p.text('rv-warn'), /only send 1 more email today/); eq('it can still start', p.$('btn-send').disabled, false);
  p = await page({ quota: 0 }); p.write('active', 'S', 'T'); await p.click('btn-look'); eq('none left: no sending', [p.$('btn-send').disabled, p.hidden('rv-warn')], [true, false]);
  p = await page({ old: true }); has('a script that does not know this page yet', p.text('em-quota'), /has to be updated/); eq('and the page still opens', p.hidden('page-body'), false);

  // ── What was sent ──
  p = await page({ answers: [{ sent: 27, left: 0, failed: 0 }], list: [{ id: 'abcdefghij1', group: 'active', subject: '<i>Dues</i>', name: 'Ann Example, Scribe', at: '2027-02-19T10:00:00Z', sent: 60, failed: 1, left: 27 }, { id: 'abcdefghij2', group: 'exec', subject: 'Old', name: 'Ann Example', at: '2027-02-10T10:00:00Z', sent: 7, failed: 0, left: 0 }] });
  eq('one unfinished, one done; a subject is text', [p.all('.em-rest').length, /60 of 87/.test(p.$('em-sent').innerHTML), /Sent to 7/.test(p.$('em-sent').innerHTML), /<i>/.test(p.$('em-sent').innerHTML)], [1, true, true, false]);
  await p.click(p.all('.em-rest')[0]); eq('the rest: only its id is sent, after a yes', [p.sent[0].id, p.sent[0].text, p.asked.length], ['abcdefghij1', undefined, 1]); has('and it says so', p.text('em-status'), /^Sent to 87 people\.$/); has('and logs how many have it now', JSON.stringify(p.db.get('changeLog/S27')), /: 87 of 87/); eq('its button is gone', p.all('.em-rest').length, 0);
  p = await page({ answers: [{ sent: 0, left: 0, failed: 2 }, 'server-error'], list: [{ id: 'abcdefghij1', group: 'active', subject: 'Dues', name: 'Ann Example', at: '2027-02-19T10:00:00Z', sent: 2, failed: 0, left: 2 }] });
  await p.click(p.all('.em-rest')[0]); eq('Google refused the last two: the button stays, nothing is logged', [p.all('.em-rest').length, p.db.get('changeLog/S27') || null], [1, null]); await p.click(p.all('.em-rest')[0]); has('an error there: not known', p.text('em-status'), /^It is not known yet how many more got it/); eq('and it can be pressed again', p.all('.em-rest')[0].disabled, false);

  // ── The draft ──
  first = {}; p = await page({ store: first }); p.write('active', 'Half', 'written'); again = await page({ store: first });
  eq('a reload keeps what was written, and its id', [again.$('em-subject').value, again.$('em-text').value, JSON.parse(first['tt-email:a']).id.length], ['Half', 'written', 26]);
  s = JSON.parse(first['tt-email:a']).id; again.write('active', 'Half', 'written!'); q = JSON.parse(first['tt-email:a']).id; again.write('pledges', 'Half', 'written'); g = JSON.parse(first['tt-email:a']).id; again.write('active', 'Half', 'written  '); eq('one letter or another group is another email; the same words again are the same one', [new Set([s, q, g]).size, JSON.parse(first['tt-email:a']).id === s], [3, true]);
  await again.click('btn-clear'); eq('Clear asks, then empties it', [again.asked.length, again.$('em-text').value, Object.keys(first).length], [1, '', 0]);
  p = await page({ store: { 'tt-email:a': '{broken' } }); eq('a broken copy is no draft', p.$('em-text').value, '');

  // ── The real page, the real connection (regent-mail.js) and the real script together ──
  /** A small chapter: four Active brothers, two of them exec (EX and AD). */
  function chapter(o) {
    var g = bench.gateway(o); g.net = {}; g.log = makeDb(JSON.parse(JSON.stringify(g.db)));
    g.db.users.EX = { name: 'Eve Exec', email: 'eve@example.com', status: 'active', role: 'brother', positions: { treasurer: true }, perms: { members: true, attendance: true } }; return g;
  }
  /** net[action]: 'down' the script never hears it, 'lost' its answer never comes back, 'late' it comes when the test calls g.late(); for one call, or with '!' until changed. */
  function client(g, uid) {
    var b = { firebase: { auth: function () { return { currentUser: { getIdToken: function () { return Promise.resolve('tok-' + uid); } } }; } },
      fetch: function (url, q) { var body = JSON.parse(q.body), how = g.net[body.action] || '', r; if (how && !/!/.test(how)) g.net[body.action] = ''; if (/down/.test(how)) return Promise.reject(new Error('offline')); r = g.post(body); if (/late/.test(how)) return new Promise(function (go) { g.late = function () { go({ json: function () { return Promise.resolve(r); } }); }; }); return /lost/.test(how) ? Promise.reject(new Error('offline')) : Promise.resolve({ json: function () { return Promise.resolve(r); } }); } };
    b.window = b; vm.createContext(b); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', 'regent-mail.js'), 'utf8'), b); return b.RegentMail;
  }
  function visit(g, uid, store) {
    var ls = { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { store[k] = v; }, removeItem: function (k) { delete store[k]; } };
    g.log.put('users', g.db.users);
    return open('email', g.log, uid, { instead: { 'regent-mail': { RegentMail: client(g, uid), localStorage: ls } } }).then(function (p) {
      p.write = function (gr, s, t) { p.$('em-group').value = gr; p.$('em-subject').value = s; p.$('em-text').value = t; p.$('em-form').fire('input', { target: p.$('em-text') }); };
      p.go = async function () { p.write('active', 'Dues', 'Pay by Friday.'); await p.click('btn-look'); await p.click('btn-send'); return p.text('em-status'); };
      p.rest = async function () { await p.click(p.all('.em-rest')[0]); return p.text('em-status'); };
      return p;
    });
  }
  function logged(g) { var l = g.log.get('changeLog/S27') || {}; return Object.keys(l).map(function (k) { return /(\d+ of \d+)/.exec(JSON.stringify(l[k]))[1]; }); }
  function twice(g) { return g.to().length - new Set(g.to()).size; }
  g = chapter(); p = await visit(g, 'EX', {}); s = await p.go(); eq('all of it in one go', [s, g.to().sort(), logged(g), p.$('em-text').value], ['Sent to 4 people.', ['ada@example.com', 'ben@example.com', 'eve@example.com', 'sam@example.com'], ['4 of 4'], '']);

  g = chapter({ quota: 3 }); p = await visit(g, 'EX', {}); s = await p.go(); has('the day runs out halfway: how many have it and what to do', s, /^3 of 4 people have it\. For the rest, press Send to the other 1 under Sent, tomorrow if regent@ has no emails left today\.$/);
  has('pressed again the same day: the same', await p.rest(), /^3 of 4 people have it\./); eq('and it is logged once', logged(g), ['3 of 4']);
  g.quota = 100; q = await visit(g, 'AD', {}); s = await q.rest(); eq('the next day another officer sends the rest', [s, twice(g), g.mail.length, logged(g)], ['Sent to 4 people.', 0, 4, ['3 of 4', '4 of 4']]);
  s = await p.rest(); eq('the first one presses in his old tab: nothing goes out, and the log does not say he sent it', [s, g.mail.length, logged(g).length], ['Sent to 4 people.', 4, 2]);

  var kept = {}; g = chapter({ quota: 4 }); g.net = { sendMessage: 'lost', messages: '' }; p = await visit(g, 'EX', kept); g.net.messages = 'down!'; s = await p.go(); has('it all went out, but no answer and no list: not known', s, /^It is not known yet whether it went out/);
  g.net.messages = ''; p = await visit(g, 'EX', kept); await p.click('btn-look'); has('after a reload, with none left today: it says that it went out', p.text('rv-warn'), /^This email already went out: 4 of 4 people have it\./); eq('and not to send it tomorrow', [/tomorrow/.test(p.text('rv-warn')), p.$('btn-send').disabled], [false, false]);
  await p.click('btn-send'); eq('Send puts it away: nobody gets it twice, and now it is logged', [p.text('em-status'), g.mail.length, logged(g), Object.keys(kept).length], ['Sent to 4 people.', 4, ['4 of 4'], 0]);

  kept = {}; g = chapter({ quota: 3 }); g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); s = await p.go(); has('the answer is lost, the list knows how far: it may still be going out', s, /^3 of 4 people have it\. It may still be going out: .*nobody gets it twice\.$/); eq('logged', logged(g), ['3 of 4']);

  g = chapter({ refuse: function (to) { return to === 'ben@example.com' ? 'Invalid email' : ''; } }); p = await visit(g, 'EX', {}); g.net.messages = 'down!'; s = await p.go();
  has('the list cannot be read: what the script answered still counts', s, /^3 of 4 people have it\. Google refused 1 address\. For the rest, reload this page, then press Send to the other 1 under Sent\. If Google keeps refusing/); eq('also in the log', logged(g), ['3 of 4']);
  g.net.messages = ''; p = await visit(g, 'EX', {}); await p.rest(); s = await p.rest(); eq('refused every time: nobody else gets it again, and it is not logged again', [/^3 of 4 people have it\. Google refused 1 address/.test(s), twice(g), logged(g).length], [true, 0, 1]);
  g.net.messages = 'down!'; g.refuse = null; s = await p.rest(); eq('then it works, without a list', [s, twice(g), logged(g)], ['Sent to 4 people.', 0, ['3 of 4', '4 of 4']]);

  kept = {}; g = chapter(); p = await visit(g, 'EX', kept); g.db.users.EX.perms = {}; s = await p.go(); has('taken off exec with the page open: a plain no, not "not known"', s, /^Nothing went out this time: /); eq('and the text is still there', [g.mail.length, p.$('em-text').value, logged(g)], [0, 'Pay by Friday.', []]);

  g = chapter({ quota: 3 }); p = await visit(g, 'EX', {}); await p.go(); p.write('active', 'Dues', 'Pay by Friday.'); s = await p.go(); has('the same words written again: refused, with where to look', s, /^It did not go out: This same email already went out.*under Sent/);

  // Something else written over an email whose sending nobody saw end: a new email, never taken for the old one.
  kept = {}; g = chapter(); g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); g.net.messages = 'down!'; await p.go(); g.net.messages = ''; p = await visit(g, 'EX', kept);
  p.write('pledges', 'Exam', 'Study.'); await p.click('btn-look'); eq('the old one is in the log once it is left behind', logged(g), ['4 of 4']);
  has('the last look tells the two apart', p.text('rv-warn'), /^The email you had here before already went out: 4 of 4 people have it\. This one is a new email\.$/); eq('and offers to send it to the group', p.text('btn-send'), 'Send to 1 person');
  g.locked = true; await p.click('btn-send'); has('regent@ is busy: not taken for sent', p.text('em-status'), /^It is not known yet whether it went out: regent@ is still sending/); eq('the text stays, nothing is logged for it', [p.$('em-text').value, logged(g).length], ['Study.', 1]);
  g.locked = false; await p.click('btn-send'); eq('then the pledge gets it', [p.text('em-status'), g.to()[4], g.mail.length, logged(g)], ['Sent to 1 person.', 'pat@example.com', 5, ['4 of 4', '1 of 1']]);

  kept = {}; g = chapter({ quota: 3 }); g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); g.net.messages = 'down!'; await p.go(); await p.click('btn-back'); p.write('active', 'Dues', 'Pay by Monday.'); await p.click('btn-look'); has('no list to look in: it says that it does not know', p.text('rv-warn'), /^It is not known whether the email you had here before went out\./);
  g.net.messages = ''; g.quota = 100; await p.click('btn-send'); eq('the corrected text goes to everyone, and the first one can still be finished', [p.text('em-status'), g.mail.length, p.all('.em-rest').length, logged(g).sort()], ['Sent to 4 people.', 7, 1, ['3 of 4', '4 of 4']]);
  await p.rest(); eq('finished', [g.mail.length, new Set(g.mail.map(function (x) { return x.to + x.body; })).size], [8, 8]);

  kept = {}; g = chapter({ quota: 3 }); g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); g.net.messages = 'down!'; await p.go(); g.net.messages = ''; g.quota = 100; p = await visit(g, 'EX', kept); await p.click('btn-look');
  has('a reload after part of it went out', p.text('rv-warn'), /^Part of it already went out: 3 of 4 people have it\. Press Send to finish it/); eq('the button says for how many', p.text('btn-send'), 'Send to the other 1'); await p.click('btn-send'); eq('it asks the right question and finishes it', [p.asked[0], p.text('em-status'), g.mail.length, twice(g)], ['Send this to everyone who does not have it yet?', 'Sent to 4 people.', 4, 0]);
  kept = {}; g = chapter(); g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); g.net.messages = 'down!'; await p.go(); g.net.messages = ''; p = await visit(g, 'EX', kept); await p.click('btn-clear'); eq('Clear on one that went out: in the log too', [logged(g), Object.keys(kept).length], [['4 of 4'], 0]);
  kept = {}; g = chapter({ quota: 0 }); p = await visit(g, 'EX', kept); g.quota = 100; p.write('active', 'Dues', 'x'); g.refuse = function () { return 'Backend is down'; }; await p.click('btn-look'); await p.click('btn-send'); await p.click('btn-back'); p.write('active', 'Dues', 'xy'); g.net.messages = 'down!'; await p.click('btn-look'); eq('a plain no is over: changing the text after it says nothing about an earlier email', [JSON.parse(kept['tt-email:EX']).text, p.hidden('rv-warn')], ['xy', true]);

  // The same draft in two tabs, and answers that come late: found by the last reviewer.
  function lines(g) { var l = g.log.get('changeLog/S27') || {}; return Object.keys(l).map(function (k) { return /to every[^"]*/.exec(JSON.stringify(l[k]))[0]; }); }
  kept = {}; g = chapter(); p = await visit(g, 'EX', kept); p.write('active', 'Dues', 'Pay by Friday.'); q = await visit(g, 'EX', kept); await p.click('btn-look'); await p.click('btn-send'); q.write('pledges', 'Exam', 'Study.'); await q.click('btn-look');
  eq('sent in the first tab, written over in the second: a new email', [q.text('rv-warn'), q.text('btn-send')], ['The email you had here before already went out: 4 of 4 people have it. This one is a new email.', 'Send to 1 person']); g.locked = true; await q.click('btn-send'); g.locked = false;
  has('and never taken for sent', q.text('em-status'), /^It is not known yet/); eq('its text stays', [q.$('em-text').value, JSON.parse(kept['tt-email:EX']).text, lines(g)], ['Study.', 'Study.', ['to every Active brother: 4 of 4']]);
  kept = {}; g = chapter(); p = await visit(g, 'EX', kept); p.write('active', 'Dues', 'Pay by Friday.'); q = await visit(g, 'EX', kept); await p.click('btn-look'); q.write('pledges', 'Exam', 'Study.'); await p.click('btn-send'); eq('the first tab sends: what the second one has kept stays', [p.text('em-status'), (JSON.parse(kept['tt-email:EX'] || '{}')).text], ['Sent to 4 people.', 'Study.']);
  kept = {}; g = chapter(); p = await visit(g, 'EX', kept); p.write('active', 'Dues', 'Pay by Friday.'); q = await visit(g, 'EX', kept); await p.click('btn-look'); await p.click('btn-send'); await q.click('btn-look'); has('the same words in the second tab: it already went out', q.text('rv-warn'), /^This email already went out: 4 of 4/); await q.click('btn-send'); eq('Send there puts it away: nobody twice, one line', [q.text('em-status'), g.mail.length, lines(g).length], ['Sent to 4 people.', 4, 1]);

  kept = {}; g = chapter(); g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); g.net.messages = 'down!'; await p.go(); g.db.users.EX.perms = {}; await p.click('btn-send'); has('lost, then a plain no', p.text('em-status'), /^Nothing went out this time/); g.db.users.EX.perms = { members: true, attendance: true };
  p = await visit(g, 'EX', kept); p.write('pledges', 'Exam', 'Study.'); await p.click('btn-look'); has('the first press is still open: other words ask about it', p.text('rv-warn'), /^It is not known whether the email you had here before went out/); await p.click('btn-send'); eq('and are not taken for it', [p.text('em-status'), g.mail.length], ['Sent to 1 person.', 5]);

  async function lost(o) { kept = {}; g = chapter(o); g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); g.net.messages = 'down!'; await p.go(); }
  await lost(); g.net.messages = ''; p = await visit(g, 'EX', kept); 'Study.'.split('').forEach(function (c, i, all) { p.write('pledges', 'Exam', all.slice(0, i + 1).join('')); }); p = await visit(g, 'EX', kept); await p.click('btn-look');
  has('written over letter by letter, then a reload: it still knows about the one before', p.text('rv-warn'), /^The email you had here before already went out: 4 of 4/); eq('which has one line in the log', lines(g), ['to every Active brother: 4 of 4']); await p.click('btn-send'); p.write('active', 'Next', 'Hi.'); await p.click('btn-look'); eq('the next email has no such note', p.hidden('rv-warn'), true);
  await lost(); g.net.messages = ''; await visit(g, 'EX', kept); await visit(g, 'EX', kept); eq('opened twice after it: one line', lines(g).length, 1);
  await lost(); g.net.messages = ''; await p.click('btn-test'); await p.click('btn-send'); eq('a test, then Send again: one line too', [p.text('em-status'), lines(g).length], ['Sent to 4 people.', 1]);
  await lost(); await p.click('btn-back'); p.write('pledges', 'Exam', 'Study.'); g.net.messages = ''; await p.click('btn-look'); eq('the list was down when it was written over: in the log once the list is back', lines(g), ['to every Active brother: 4 of 4']);
  await lost(); g.net.messages = ''; await p.click('btn-clear'); await p.click('btn-look'); eq('the same with Clear', [lines(g), Object.keys(kept).length], [['to every Active brother: 4 of 4'], 0]);
  await lost({ quota: 2 }); g.net.messages = ''; p = await visit(g, 'EX', kept); eq('halfway: the log says that it may go on', lines(g), ['to every Active brother: 2 of 4, maybe still going out']); g.quota = 100; await p.click('btn-look'); await p.click('btn-send'); eq('finished: without it', lines(g)[1], 'to every Active brother: 4 of 4');
  g = chapter({ quota: 3 }); p = await visit(g, 'EX', {}); await p.go(); eq('the day ran out: that is known, so not "maybe"', lines(g), ['to every Active brother: 3 of 4']);

  g = chapter(); p = await visit(g, 'EX', {}); p.write('pledges', 'Exam', 'Study.'); g.net.messages = 'late'; p.$('btn-look').fire('click'); await p.click('btn-send'); g.late(); await p.click('btn-look'); has('a list that comes late does not replace a newer one', p.$('em-sent').innerHTML, /Sent to 1</);

  // What the next reviewer broke: a line in the log for every email that went out, once, whatever is lost on the way; and no draft written over.
  var FOUR = 'to every Active brother: 4 of 4', NOT_KNOWN = /^It is not known whether this email already went out\. Press Send to go on: nobody gets it twice\.$/;
  kept = {}; g = chapter({ refuse: function () { return 'Backend is down'; } }); p = await visit(g, 'EX', kept); p.write('active', 'Dues', 'Pay by Friday.'); q = await visit(g, 'EX', kept); await p.click('btn-look'); g.net.sendMessage = 'late'; await p.click('btn-send'); q.write('pledges', 'Exam', 'Study.'); g.late(); await settle();
  has('a slow no', p.text('em-status'), /^It did not go out/); eq('what the other tab wrote meanwhile stays', JSON.parse(kept['tt-email:EX']).text, 'Study.');
  await lost(); await p.click('btn-back'); await p.click('btn-clear'); g.net.messages = ''; p.write('pledges', 'Exam', 'Study.'); await p.click('btn-look'); eq('cleared while nobody knew: in the log once the list is back', lines(g), [FOUR]);
  await lost(); await p.click('btn-back'); p.write('pledges', 'Exam', 'Study.'); g.quota = 0; await p.click('btn-look'); await p.click('btn-send'); has('the next one is refused, still no list', p.text('em-status'), /^Nothing went out this time/); has('the first one is not forgotten', p.text('rv-warn'), /^It is not known whether the email you had here before went out/); g.net.messages = ''; await p.click('btn-back'); await p.click('btn-look'); eq('and gets its line', lines(g), [FOUR]);
  await lost(); await p.click('btn-back'); p.write('pledges', 'Exam', 'Study.'); await p.click('btn-look'); g.locked = true; await p.click('btn-send'); g.locked = false; await p.click('btn-back'); p.write('active', 'Dues', 'Pay by Friday.'); await p.click('btn-look'); has('typed back to the first words: this very email, not a new one', p.text('rv-warn'), NOT_KNOWN);
  g.net.messages = ''; await p.click('btn-send'); eq('Send puts it away: nobody twice, one line', [p.text('em-status'), g.mail.length, lines(g)], ['Sent to 4 people.', 4, [FOUR]]);
  await lost(); p = await visit(g, 'EX', kept); await p.click('btn-look'); has('a reload and still no list: it says so', p.text('rv-warn'), NOT_KNOWN); await p.click('btn-send'); eq('and asks the right question', p.asked[0], 'Send this to everyone who does not have it yet?');
  kept = {}; g = chapter(); p = await visit(g, 'EX', kept); p.write('active', 'Dues', 'Pay by Friday.'); await p.click('btn-look'); g.net.sendMessage = 'late'; await p.click('btn-send'); q = await visit(g, 'EX', kept); g.late(); await settle(); await q.click('btn-look'); eq('a second tab opened before the answer: one line', [p.text('em-status'), lines(g)], ['Sent to 4 people.', [FOUR]]);
  kept = {}; g = chapter(); p = await visit(g, 'EX', kept); p.write('active', 'Dues', 'Pay by Friday.'); q = await visit(g, 'EX', kept); g.net = { sendMessage: 'lost' }; await p.click('btn-look'); g.net.messages = 'down!'; await p.click('btn-send'); await q.click('btn-clear'); eq('sent and lost in the first tab, cleared in the second', lines(g), []); g.net.messages = ''; await visit(g, 'EX', kept); eq('still in the log at the next visit', [lines(g), Object.keys(kept).length], [[FOUR], 0]);
  await lost({ quota: 2 }); g.net.messages = ''; p = await visit(g, 'EX', kept); g.quota = 100; await p.click('btn-look'); g.net = { sendMessage: 'lost', messages: 'down!' }; await p.click('btn-send'); g.net = {}; await visit(g, 'EX', kept); eq('the second press is lost too: how far that one got', lines(g), ['to every Active brother: 2 of 4, maybe still going out', FOUR]);
  g = chapter({ quota: 2 }); kept = {}; g.net = { sendMessage: 'lost' }; p = await visit(g, 'EX', kept); await p.go(); g.quota = 100; q = await visit(g, 'AD', {}); await q.rest(); await visit(g, 'EX', kept); s = g.log.get('changeLog/S27'); eq('another officer finishes it: one line, under his name', Object.keys(s).map(function (k) { return s[k].by; }), ['EX', 'AD']);
  function onlyScript(g) { g.quota = 100; g.post({ action: 'sendMessage', idToken: 'tok-EX', id: g.box.messages().messages[0].id }); }   // no page hears of it
  await lost({ quota: 2 }); g.net.messages = ''; await visit(g, 'EX', kept); onlyScript(g); await visit(g, 'EX', kept); eq('it was indeed still going out: how it ended', lines(g), ['to every Active brother: 2 of 4, maybe still going out', FOUR]);
  kept = {}; g = chapter({ quota: 2 }); p = await visit(g, 'EX', kept); p.write('active', 'Dues', 'Pay by Friday.'); q = await visit(g, 'EX', kept); await p.click('btn-look'); await p.click('btn-send'); onlyScript(g); await q.click('btn-look'); await q.click('btn-send'); eq('Send when somebody else finished it: no line that he did', [q.text('em-status'), lines(g)], ['Sent to 4 people.', ['to every Active brother: 2 of 4']]);
  p = await page(); p.write('active', 'Room', 'In room 1a.'); await p.click('btn-look'); await p.click('btn-send'); p.write('active', 'Room', 'In room 1a.'); s = {}; '1a 2B 2b 3C 0p 22 a1 b2'.split(' ').forEach(function (x) { p.write('active', 'Room', 'In room ' + x + '.'); s[JSON.parse(p.store['tt-email:a']).id] = 1; }); eq('small corrections are other emails', Object.keys(s).length, 8);

  g = chapter({ quota: 6 }); p = await visit(g, 'EX', {}); await p.go(); g.quota = 100; p.write('active', 'Next', 'Hi.'); await p.click('btn-look'); eq('the next day in the same tab: today\'s number, no warning', [p.hidden('rv-warn'), /100 more/.test(p.text('em-quota'))], [true, true]);
  g = chapter({ quota: 2 }); p = await visit(g, 'EX', {}); await p.go(); g.quota = 1; q = await visit(g, 'AD', {}); g.post({ action: 'sendMessage', idToken: 'tok-EX', id: g.box.messages().messages[0].id }); g.locked = true; await q.rest(); eq('somebody else\'s press got it further: not in the log under his name', logged(g), ['2 of 4']); g.locked = false;

  g = chapter(); g.locked = true; p = await visit(g, 'EX', {}); s = await p.go(); has('another email is going out: wait, and nothing untrue', s, /regent@ is still sending emails, these or others.*Press Send again in a few minutes/); g.locked = false; await p.click('btn-send'); eq('then it goes', [p.text('em-status'), g.mail.length], ['Sent to 4 people.', 4]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
