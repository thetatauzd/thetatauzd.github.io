/**
 * Email the chapter: the pure part (portal/js/message-core.js) and the page run for real (email.html + js/email.js) on the
 * small test DOM, with a pretended regent@ script. What the script itself does is in regent-gateway-tests.js. Above all:
 * the right people are counted, nothing goes out without a yes, and an email keeps its id until the script has answered.
 * Invented names. Never touches the live database. Usage: node scripts/email-page-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), vm = require('vm'), makeDb = require('./lib/memory-db.js'), open = require('./lib/open-page.js').open;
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
 *  Like the real one it keeps a list of what reached somebody (pg.script.list). Everything asked of it is in pg.sent. */
function page(o) {
  o = o || {};
  var asked = [], answers = (o.answers || []).slice(), store = o.store || {}, script = { list: o.list || [], quota: 'quota' in o ? o.quota : 1500, old: !!o.old, down: !!o.down, at: o.at };
  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }
  var fake = { isConfigured: function () { return true; }, messages: function () { script.read = (script.read || 0) + 1; return script.old ? Promise.reject(err('bad-request', 'Unknown action.')) : script.down ? Promise.reject(err('network', 'No connection.')) : Promise.resolve(JSON.parse(JSON.stringify({ quota: script.quota, messages: script.list }))); },
    sendMessage: function (m, test) { asked.push(Object.assign({ test: test }, m)); if (test) return Promise.resolve({ sent: 1 }); var a = answers.shift() || { sent: 2, left: 0, failed: 0 }; if (typeof a === 'string') return Promise.reject(err(a, 'Code ' + a + '.')); keep(m, a.lost || a); return a.lost ? Promise.reject(err('network', 'No connection.')) : Promise.resolve(a); } };
  function keep(m, a) {
    var r = script.list.filter(function (x) { return x.id === m.id; })[0];
    if (!r) { if (!a.sent) return; r = { id: m.id, group: m.group, subject: m.subject, name: 'Ann Example, Scribe', at: '2027-02-20T02:00:00Z', sent: 0 }; script.list = [r].concat(script.list); }
    r.sent += a.sent; r.left = a.left + a.failed; r.failed = a.failed;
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
  var p = await page(), first, again;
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
  eq('yes: once, with what was written', p.sent.slice(1).map(function (m) { return [m.test, m.group, m.subject, m.text, /^[a-z0-9]{20}$/.test(m.id)]; }), [[false, 'active', 'Chapter Sunday', 'At 7.', true]]);
  has('it says so', p.text('em-status'), /^Sent to 2 people\.$/); eq('and the form is empty for the next one, with another id', [p.$('em-subject').value, p.hidden('review'), Object.keys(p.store).length], ['', true, 0]);
  has('who sent what to how many is in the change log', JSON.stringify(p.db.get('changeLog/S27')), /Emailed \\"Chapter Sunday\\" to every Active brother: 2 of 2/);

  // ── When it does not go in one piece ──
  p = await page({ answers: [{ sent: 1, left: 1, failed: 0 }, { sent: 1, left: 0, failed: 0 }] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send');
  eq('the script stopped halfway: asked again with the same id', [p.sent.length, p.sent[0].id === p.sent[1].id, p.text('em-status')], [2, true, 'Sent to 2 people.']);
  p = await page({ answers: [{ sent: 1, left: 1, failed: 0 }, 'quota'] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send');
  has('no emails left halfway: how the rest get it', p.text('em-status'), /^It has reached 1 of 2 people\. 1 did not get it yet: press Send to the other 1 in the list below, tomorrow/); eq('the script keeps it from here, so the draft is gone', p.$('em-text').value, '');
  p = await page({ answers: ['network', { sent: 0, left: 0, failed: 0 }] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send');
  has('no answer is not a no', p.text('em-status'), /not known yet.*nobody gets it twice/); eq('the text stays', p.$('em-text').value, 'T'); await p.click('btn-send');
  eq('and pressing again is the same email', [p.sent[0].id === p.sent[1].id, p.text('em-status')], [true, 'Everyone already has it.']);
  p = await page({ answers: ['changed', { sent: 2, left: 0, failed: 0 }] }); p.write('active', 'S', 'T2'); await p.click('btn-look'); await p.click('btn-send');
  has('changed after part of it went out: what the two ways are', p.text('em-status'), /list below.*as a new email/); await p.click('btn-send'); eq('then it is a new one', p.sent[0].id === p.sent[1].id, false);
  p = await page({ answers: ['not-allowed'] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('a plain no', p.text('em-status'), /^It did not go out: Code not-allowed\./); eq('and it can be tried again', [p.$('btn-send').disabled, p.$('em-form').disabled], [false, false]);
  p = await page({ answers: [{ sent: 1, left: 0, failed: 1 }] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('an address that does not work can be tried again', p.text('em-status') + p.$('em-sent').innerHTML, /1 of 2 people.*1 address did not work.*Send to the other 1</);

  // ── What the reviewers broke (December 2026) ──
  p = await page({ answers: ['refused', 'quota'] }); p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('Google refused: a plain no', p.text('em-status'), /^It did not go out/); eq('it reached nobody: the text and its id stay, nothing is in the change log', [p.$('em-text').value, Object.keys(p.store).length, p.db.get('changeLog/S27') || null], ['T', 1, null]);
  await p.click('btn-send'); eq('and a plain no says so', [p.text('em-status'), p.$('em-text').value, p.sent[0].id === p.sent[1].id], ['It did not go out: Code quota.', 'T', true]);
  p = await page({ answers: [{ lost: { sent: 1, left: 1, failed: 0 } }, 'quota'] }); p.script.down = true; p.write('active', 'S', 'T'); await p.click('btn-look'); await p.click('btn-send'); has('the answer and the list are lost: not known', p.text('em-status'), /^It is not known yet whether it went out/);
  p.script.down = false; p.script.quota = 0; await p.click('btn-send'); has('pressed again with none left: never that it did not go out', p.text('em-status'), /^It has reached 1 of 2 people/); has('and it is in the change log', JSON.stringify(p.db.get('changeLog/S27')), /: 1 of 2/);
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
  eq('a reload keeps what was written, and its id', [again.$('em-subject').value, again.$('em-text').value, JSON.parse(first['tt-email:a']).id.length], ['Half', 'written', 20]);
  await again.click('btn-clear'); eq('Clear asks, then empties it', [again.asked.length, again.$('em-text').value, Object.keys(first).length], [1, '', 0]);
  p = await page({ store: { 'tt-email:a': '{broken' } }); eq('a broken copy is no draft', p.$('em-text').value, '');

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
