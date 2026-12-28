/**
 * The regent@ script (portal/apps-script/RegentGateway.gs) exactly as scripts/regent-script.js prints it to be pasted, in a
 * sandbox with pretended Google services and a pretended database: nothing touches Google, Firebase or a real inbox.
 * Above all: only the Scribe and exec get in, closed slides never come out, and nobody gets the same minutes twice.
 * Every name, address and slide is invented. Usage: node scripts/regent-gateway-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), R = require('./regent-script.js');
var root = path.join(__dirname, '..'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
var DECK = 'https://docs.google.com/presentation/d/deckdeckdeckdeckdeckdeck01/edit';

var bench = require('./lib/regent-bench.js'), minutes = bench.minutes, gateway = bench.gateway;
var g, r, i;

// ── Who gets in ──
g = gateway(); eq('ping: the version, without a sign-in', [JSON.parse(g.box.doGet({}).text), g.post({ action: 'ping' })], [{ ok: true, version: 5 }, { ok: true, version: 5 }]);
eq('only the Scribe and exec send', ['B1', 'CO', 'PN', 'AL', 'PD', 'OD', 'XX'].map(function (who) { return gateway().send(who).code; }), ['not-allowed', 'not-allowed', 'not-allowed', 'not-allowed', 'not-allowed', 'not-allowed', 'not-allowed']);
eq('and read slides', ['B1', 'PN', 'PD'].map(function (who) { g = gateway({ deck: {} }); r = g.read(who).code; return [r, g.fetched.some(function (u) { return /slides\.googleapis/.test(u); })]; }), [['not-allowed', false], ['not-allowed', false], ['not-allowed', false]]);
eq('no sign-in, an old one, a made-up one', [{}, { idToken: '' }, { idToken: 'bad' }, { idToken: 5 }, { idToken: new Array(4500).join('x') }].map(function (x) { return gateway().post(Object.assign({ action: 'sendMinutes', term: 'S27', id: 'm1' }, x)).code; }), ['not-signed-in', 'not-signed-in', 'not-signed-in', 'not-signed-in', 'not-signed-in']);
eq('requests that make no sense', ['', '[]', 'x', '{"action":"rowsFor","idToken":"tok-SC"}', JSON.stringify({ action: 'ping', x: new Array(21000).join('x') })].map(function (b) { return gateway().post(b).code; }), ['bad-request', 'bad-request', 'bad-request', 'bad-request', 'bad-request']);
eq('a term or id that is really a path', [{ term: '../users' }, { term: 'S27/x' }, { id: 'm1/title' }, { id: '..' }, { id: '' }, { id: null }, { term: null }].map(function (x) { g = gateway(); r = g.send('SC', x).code; return [r, g.mail.length]; }), [1, 1, 1, 1, 1, 1, 1].map(function () { return ['bad-request', 0]; }));

// ── Sending ──
g = gateway(); r = g.send('SC');
eq('to every Active, Co-op and Abroad brother, one inbox once', [r, g.to()], [{ ok: true, sent: 5, left: 0, failed: 0, total: 5 }, ['abe@example.com', 'ada@example.com', 'ben@example.com', 'cora@example.com', 'sam@example.com']]);
eq('one message each, from the chapter, answers to regent@', g.mail.map(function (x) { return [x.name, x.replyTo, /,|;/.test(x.to), 'cc' in x || 'bcc' in x]; }).filter(function (x) { return x[0] !== 'Theta Tau Zeta Delta' || x[1] !== 'regent@thetatauzd.org' || x[2] || x[3]; }), []);
eq('it says what the page says, markup as text', [g.mail[0].subject, /3 of 4 active brothers present\. Quorum/.test(g.mail[0].body), g.mail[0].htmlBody.indexOf('Hello &lt;b&gt;all') > 0, g.mail[0].body.indexOf('https://www.thetatauzd.org/portal/minutes?term=S27#m-m1') > 0], ['Chapter minutes, Jan 24', true, true, true]);
eq('a second press sends nothing', [g.send('AD'), g.mail.length], [{ ok: true, sent: 0, left: 0, failed: 0, total: 5 }, 5]);
g.db.users.N1 = { email: 'new@example.com', status: 'active', role: 'brother' }; r = g.send('SC'); eq('but someone new gets it', [r.sent, g.to()[5]], [1, 'new@example.com']);
g.db.minutes.S27.m1.correctedAt = '2027-01-26T10:00:00Z'; eq('a correction is a new version for everyone, once', [g.send('SC').sent, g.send('SC').sent], [6, 0]);
eq('the log of who got it holds no address and no name', /@|Example|Scribe/.test(JSON.stringify(g.props)), false);
function crowd(g, from, to) { for (var i = from; i < to; i++) g.db.users[String(1000 + i * 7919).slice(-4) + 'uid' + String(i).padStart(21, '0')] = { email: 'p' + i + '@example.com', status: 'active' }; }
function presses(g) { var n = 0, all = 0, x; do { x = g.send('SC'); all += x.sent; n++; } while (x.left && x.sent && n < 6); return [all, new Set(g.to()).size, n]; }
g = gateway(); crowd(g, 0, 200); eq('205 people: a page asks five times at most, that is enough, and nobody gets it twice', [presses(g), g.send('SC').sent, g.mail.length], [[205, 205, 5], 0, 205]);
crowd(g, 200, 300); r = g.send('SC'); eq('300 people is a mistake: nothing goes out', [r.code, g.mail.length], ['too-many', 205]);
g = gateway({ slow: 30000 }); r = g.send('SC'); eq('it stops before Google stops it', [r.sent, r.left], [2, 3]); eq('and goes on where it was', [g.send('SC').sent, g.send('SC').left, g.to().length], [2, 0, 5]);
g = gateway({ quota: 2 }); r = g.send('SC'); eq('no emails left halfway', [r.sent, r.left, r.failed], [2, 3, 0]); eq('or before the first', [g.send('SC').code, g.locked], ['quota', false]); g.quota = 100; eq('the next day the rest get it', [g.send('SC').sent, new Set(g.to()).size], [3, 5]);
g = gateway({ refuse: function (to) { return to === 'ben@example.com' ? 'Invalid email: ben@example.com' : ''; } }); r = g.send('SC'); eq('one address that does not work does not stop the others', r, { ok: true, sent: 4, left: 0, failed: 1, total: 5 }); eq('and is not in the log', /ben@/.test(g.logs.join()), false);
g = gateway({ refuse: function () { return 'Backend is down'; } }); r = g.send('SC'); eq('Google refuses everything: it says so', [r.code, g.props], ['refused', {}]);
g = gateway({ locked: true }); eq('two presses at once: the second waits its turn', [g.send('SC').code, g.mail.length], ['busy', 0]);
eq('drafts, and minutes that are gone, never go to everyone', [{ id: 'd1' }, { id: 'zz' }].map(function (x) { g = gateway(); r = g.send('SC', x).code; return [r, g.mail.length]; }), [['not-found', 0], ['not-found', 0]]);
g = gateway({ dbDown: true }); eq('the database is down', [g.send('SC').code, g.mail.length], ['server-error', 0]);
g = gateway(); r = g.send('SC', { id: 'd1', test: true }); eq('a test: the draft, to the officer alone, and it does not count', [r.sent, g.to(), g.mail[0].subject, g.props], [1, ['sam@example.com'], 'Test: Chapter minutes', {}]);
g = gateway(); g.db.minutesDrafts.S27.m1 = { title: 'Chapter 2', correctedNote: 'Wrong room', sections: { regent: 'My correction' } }; g.send('SC', { test: true }); eq('a test of a correction: the changed text, and what changed', [/My correction/.test(g.mail[0].body), /Hello/.test(g.mail[0].body), /Corrected: Wrong room/.test(g.mail[0].body)], [true, false, true]);
g = gateway(); g.send('SC', { test: 'yes' }); eq('test has to be true, nothing like it', g.mail.length, 5);

// ── Emails exec writes ──
var ID = 'abcdefghij0123456789';
function mails(o) {
  var g = gateway(o); Object.assign(g.db.users, { EX: { name: 'Eve Exec', email: 'eve@example.com', status: 'active', role: 'brother', positions: { treasurer: true }, perms: { members: true, attendance: true } } });
  g.mailTo = function (who, more) { return g.post(Object.assign({ action: 'sendMessage', idToken: 'tok-' + who, id: ID, group: 'active', subject: 'Dues', text: 'Pay by Friday.' }, more)); };
  g.sentList = function (who) { return g.post({ action: 'messages', idToken: 'tok-' + (who || 'EX') }); };
  return g;
}
g = mails(); eq('only exec writes emails: not a Scribe without the members capability, not a brother, not a pledge', ['SC', 'B1', 'PN', 'AL', 'PD', 'XX'].map(function (who) { return [g.mailTo(who).code, g.sentList(who).code]; }).filter(function (x) { return x[0] !== 'not-allowed' || x[1] !== 'not-allowed'; }).length + g.mail.length, 0);
r = g.mailTo('EX'); eq('to the group, one inbox once, and how many have it now', [r, g.to().sort()], [{ ok: true, sent: 4, left: 0, failed: 0, total: 4, reached: 4, waiting: 0 }, ['ada@example.com', 'ben@example.com', 'eve@example.com', 'sam@example.com']]);
eq('from the chapter, answers to regent@, one address each', g.mail.filter(function (x) { return x.name !== 'Theta Tau Zeta Delta' || x.replyTo !== 'regent@thetatauzd.org' || /,/.test(x.to) || 'cc' in x || 'bcc' in x; }).length, 0);
eq('the name under it comes from the account, not from the page', [/Sent by Eve Exec, Treasurer, to every Active brother/.test(g.mail[0].body), g.mail[0].subject], [true, 'Dues']);
eq('a second press sends nothing', [g.mailTo('EX').sent, g.mail.length], [0, 4]);
eq('the same words again under another id: refused', [g.mailTo('AD', { id: 'zzzzzzzzzz1' }).code, g.mail.length], ['already-sent', 4]);
eq('other words under the same id: refused', [g.mailTo('EX', { text: 'Pay by Monday.' }).code, g.mail.length], ['changed', 4]);
eq('another email goes out', [g.mailTo('EX', { id: 'zzzzzzzzzz2', group: 'pledges', subject: 'Exam' }).sent, g.to()[4]], [1, 'pat@example.com']);
r = g.sentList(); eq('the list: newest first, no text and no addresses', [r.messages.map(function (m) { return [m.subject, m.sent, m.left, m.name]; }).sort(), /@|Pay by/.test(JSON.stringify(r.messages))], [[['Dues', 4, 0, 'Eve Exec, Treasurer'], ['Exam', 1, 0, 'Eve Exec, Treasurer']], false]);
eq('no address is kept or logged', /@example/.test(JSON.stringify(g.props) + g.logs.join()), false);
g = mails(); eq('what the page may not decide: addresses, a made-up group, an id that is a path, no text', [g.mailTo('EX', { to: 'x@example.com', group: 'x@example.com' }), g.mailTo('EX', { group: 'constructor' }), g.mailTo('EX', { id: '../users' }), g.mailTo('EX', { text: '' }), g.mailTo('EX', { text: { a: 1 } })].map(function (x) { return x.code; }).concat(g.mail.length), ['bad-request', 'bad-request', 'bad-request', 'bad-request', 'bad-request', 0]);
eq('an unfinished email that does not exist', g.mailTo('EX', { subject: undefined, text: undefined, group: undefined }).code, 'not-found');
r = g.mailTo('EX', { test: true }); eq('a test: to the officer alone, and nothing is kept', [r.sent, g.to(), g.mail[0].subject, g.props], [1, ['eve@example.com'], 'Test: Dues', {}]);
g = mails({ quota: 3 }); r = g.mailTo('EX'); eq('no emails left halfway', [r.sent, r.left, g.sentList().messages[0].left], [3, 1, 1]); r = g.mailTo('EX'); eq('the same day nothing more, and it says how far it is', [r.ok, r.sent, r.reached, r.waiting, g.mail.length], [true, 0, 3, 1, 3]);
g.quota = 100; r = g.post({ action: 'sendMessage', idToken: 'tok-AD', id: ID }); eq('the next day another officer sends the rest, by its id alone, with the first name under it', [r.sent, r.left, new Set(g.to()).size, /Eve Exec/.test(g.mail[3].body), g.sentList().messages[0].left], [1, 0, 4, true, 0]);
g = mails({ quota: 0 }); eq('none left before the first: nothing is kept', [g.mailTo('EX').code, g.props, g.locked], ['quota', {}, false]);
g = mails({ slow: 30000 }); r = g.mailTo('EX'); eq('it stops before Google stops it, and goes on', [r.sent, r.left, g.mailTo('EX').sent, new Set(g.to()).size], [2, 2, 2, 4]);
g = mails({ refuse: function () { return 'Backend is down'; } }); r = g.mailTo('EX'); eq('refused every time, however small the group: an error, so the page keeps the text', [r.ok, r.code, g.sentList().messages, g.props, g.locked], [false, 'refused', [], {}, false]);
g = mails({ refuse: function () { return 'User-rate limit exceeded.  Retry after 2027-01-26T10:00:00.000Z (Mail sending)'; } }); r = g.mailTo('EX'); eq('the limit on the very first one is an error too', [r.code, g.props], ['quota', {}]);
g = mails({ refuse: function (to) { return to === 'ben@example.com' ? 'Invalid email' : ''; } }); r = g.mailTo('EX'); eq('one address that does not work', [r.sent, r.failed, g.sentList().messages[0].failed, g.sentList().messages[0].left], [3, 1, 1, 1]);
g.refuse = null; r = g.mailTo('EX'); eq('it may have been Google: the next press gets it to him, and only to him', [r.sent, g.sentList().messages[0].left, g.to().length, new Set(g.to()).size], [1, 0, 4, 4]);
g = mails({ quota: 3 }); g.mailTo('EX'); g.quota = 100; Object.keys(g.db.users).forEach(function (u) { if (g.to().indexOf(g.db.users[u].email) === -1) g.db.users[u].status = 'alumnus'; }); r = g.mailTo('EX'); eq('the last one left the group: the email is finished', [r.sent, r.total, g.sentList().messages[0].left, g.to().length], [0, 3, 0, 3]);
g = mails({ storeFails: [4] }); r = g.mailTo('EX'); eq('a hiccup of the store: written the second time, nobody gets it twice', [r.sent, g.mailTo('EX').sent, new Set(g.to()).size, g.to().length], [4, 0, 4, 4]);
g = mails({ storeFails: [2] }); r = g.mailTo('EX'); eq('a store with no room for who got it: nothing goes out', [r.code, g.mail.length], ['server-error', 0]); g.mailTo('EX', { id: 'zzzzzzzzzz3', subject: 'Next' }); eq('and what it left behind is cleared by the next email', Object.keys(g.props).sort(), ['mail:zzzzzzzzzz3', 'mailed:zzzzzzzzzz3']);
g = mails({ locked: true }); eq('while minutes are going out: wait', [g.mailTo('EX').code, g.mail.length], ['busy', 0]);
g = mails(); for (i = 0; i < 300; i++) g.db.users['uid' + String(i).padStart(25, '0')] = { email: 'p' + i + '@example.com', status: 'active' }; eq('300 people is a mistake', [g.mailTo('EX').code, g.mail.length, g.props], ['too-many', 0, {}]);
g = mails(); g.db.users = { EX: g.db.users.EX }; eq('an empty group', g.mailTo('EX', { group: 'pledges' }).code, 'nobody');
g = mails({ quota: 1 }); g.db.users.P2 = { name: 'Pip Pledge', email: 'pip@example.com', status: 'pnm', role: 'pnm' }; g.mailTo('EX', { group: 'pledges' }); g.db.users.PN.status = g.db.users.P2.status = 'active'; g.db.users.PN.role = g.db.users.P2.role = 'brother'; g.quota = 9; r = g.mailTo('EX', { group: 'pledges' }); eq('the group is empty now, after part of it went out: finished', [r.ok, r.reached, r.waiting, g.sentList().messages[0].left], [true, 1, 0, 0]);
g = mails({ quota: 0 }); for (i = 0; i < 12; i++) g.db.users['A' + (10 + i)] = { email: 'p' + (10 + i) + '@example.com', status: 'active' }; g.refuse = function (to) { return /^p1[0-4]@/.test(to) ? 'Invalid email' : ''; }; g.quota = 3; for (i = 0; i < 6; i++) { g.mailTo('EX'); g.quota = 100; } eq('five that are always refused do not keep the others waiting', [g.to().length, new Set(g.to()).size, g.sentList().messages[0].left], [11, 11, 5]);
g = mails(); g.send('SC'); var n = g.mail.length; for (i = 0; i < 20; i++) g.mailTo('EX', { id: 'message' + (100 + i), subject: 'No ' + i, group: 'exec' }); eq('only the newest are kept', [g.sentList().messages.length, Object.keys(g.props).length, g.mail.length - n], [15, 31, 20]); eq('and who got the minutes stays', [Object.keys(g.props).filter(function (k) { return k === 'sent:S27/m1'; }).length, g.send('SC').sent], [1, 0]);
g = mails({ quota: 1 }); g.mailTo('EX', { id: 'oldest12345' }); g.quota = 100; for (i = 0; i < 14; i++) g.mailTo('EX', { id: 'message' + (100 + i), subject: 'No ' + i, group: 'exec' }); g.props['mail:oldest12345'] = g.props['mail:oldest12345'].replace(/"at":"\d{4}/, '"at":"2020'); g.props['mail:zzzzzzzzzz9'] = JSON.stringify({ group: 'exec', subject: 'x', text: 'x', at: '2099-01-01T00:00:00Z', total: 2, failed: 0 }); g.props['mailed:zzzzzzzzzz9'] = '["q"]'; g.quota = 1; g.mailTo('EX', { id: 'oldest12345' }); g.quota = 9; r = g.mailTo('EX', { id: 'oldest12345' }); eq('the email that is being sent is never cleared: nobody gets it twice', [r.reached, r.waiting, g.mail.filter(function (x) { return x.subject === 'Dues'; }).length], [4, 0, 4]);
g = mails(); r = g.mailTo('EX', { text: new Array(5001).join('\u00e9').slice(0, 3990), subject: 'Long' }); eq('the longest one fits in a property', [r.ok, r.sent], [true, 4]);
g = mails(); eq('five thousand quotation marks do not fit: said before, not a crash', g.mailTo('EX', { text: new Array(5001).join('"') }).code, 'bad-request');

// ── Through Gmail ── (readMail in lib/regent-bench.js takes every email of these tests apart, and stops at anything odd in it)
function sent(subject, text) { var g = mails(); g.box.send('sam@example.com', { subject: subject, text: text || 'x', html: '<p>' + (text || 'x') + '</p>' }); return g.mail[0]; }
['Dues', '', 'Déjà vu: 50% off "a" <b>, (c); d', 'Party 🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉 tonight', new Array(127).join('é'), new Array(127).join('日'), new Array(127).join('x'), '=?UTF-8?B?ZXZpbA==?=', 'Dues\r\nBcc: x@example.com', 'a\nb', 'tab\there', ' two  spaces '].forEach(function (s) { r = sent(s); eq('a subject arrives as it is, and as nothing else: ' + JSON.stringify(s).slice(0, 40), [r.subject, r.to, 'bcc' in r], [s, 'sam@example.com', false]); });
['Pay by Friday.', '--part--\r\n\r\n--part\r\nContent-Type: text/html\r\n\r\n<b>x', 'é 日 🎉\n.\n\n.', '\none\r\ntwo\rthree\n\n\n', new Array(5000).join('long '), '', new Array(58).join('x'), new Array(115).join('x')].forEach(function (t) { r = sent('S', t); t = (t || 'x').replace(/\r\n?/g, '\n'); eq('a text too: ' + JSON.stringify(t).slice(0, 40), [r.body, r.htmlBody], [t, '<p>' + t + '</p>']); });
eq('it is from regent@, with the name of the chapter', [r.from, r.name, r.replyTo], ['regent@thetatauzd.org', 'Theta Tau Zeta Delta', 'regent@thetatauzd.org']);
['a@example.com, b@example.com', 'a@example.com\r\nBcc: b@example.com', 'Sam <a@example.com>', '', undefined].forEach(function (to) { g = gateway(); try { g.box.send(to, { subject: 'S', text: 'x', html: 'x' }); r = 'went out'; } catch (e) { r = e.message; } eq('one plain address or nothing: ' + JSON.stringify(to), [r, g.mail.length, g.fetched.length], ['Invalid email', 0, 0]); });
g = gateway(); g.db.users.SC.email = 'odd one@example.com'; eq('a test to a sign-in with an odd address says so', [g.send('SC', { test: true }).code, g.mail.length], ['bad-request', 0]);
g = gateway(); g.send('SC'); eq('never faster than Gmail takes them: a pause before every one but the first', [g.slept, g.clock > 4000 && g.clock <= 4400], [4, true]);
g = gateway({ slow: 1000 }); crowd(g, 0, 200); var at = g.clock; r = g.send('SC'); eq('it answers within 50 seconds, so the page can say how far it is', [r.sent > 38, r.left > 0, g.clock - at < 50000], [true, true, true]);
g = gateway({ slow: 1500 }); g.send('SC'); eq('no pause when Google itself is slower than that', g.slept, undefined);
g = mails(); eq('400 in 24 hours, tests and refused ones too', [g.sentList().quota, (g.mailTo('EX', { test: true }), g.sentList().quota), (g.mailTo('EX'), g.sentList().quota), (g.refuse = function () { return 'Backend is down'; }, g.mailTo('EX', { id: 'zzzzzzzzzz4', subject: 'Other' }), g.sentList().quota)], [400, 399, 395, 391]);
g.clock = 23.9 * 36e5; r = g.sentList().quota; g.clock = 25.1 * 36e5; eq('they count for a whole day, then not any more', [r, g.sentList().quota], [391, 400]); g.refuse = null; g.mailTo('EX', { id: 'zzzzzzzzzz5', subject: 'Third' }); eq('and what is over is forgotten', Object.keys(JSON.parse(g.counted)).length, 1);
g = gateway({ quota: 0 }); eq('none left: a test is not sent either', [g.send('SC', { test: true }).code, g.mail.length], ['quota', 0]);
g = gateway({ countFails: true }); eq('the count cannot be written: the emails go out all the same, once', [g.send('SC').sent, g.send('SC').sent, g.mail.length], [5, 0, 5]);
var tries = 0; g = gateway({ refuse: function () { return ++tries > 2 ? 'User-rate limit exceeded.  Retry after 2027-01-26T10:00:00.000Z (Mail sending)' : ''; } }); r = g.send('SC'); eq('Gmail says that it is enough: it stops at once, and nobody counts as refused', [r.sent, r.left, r.failed, tries], [2, 3, 0, 3]); g.refuse = null; eq('later the rest', [g.send('SC').sent, g.to().length, new Set(g.to()).size], [3, 5, 5]);
tries = 0; g = gateway({ refuse: function () { tries++; return 'Too many concurrent requests for user'; } }); g.send('SC'); eq('every 429 is one, whatever it says', tries, 1);
g = mails({ quota: -5 }); eq('more than 400, after the number was lowered: none left, not less than none', g.sentList().quota, 0);
eq('what Gmail says for a limit, and what is only a refusal', ['Gmail 429: x', 'Gmail 403: Rate Limit Exceeded', "Gmail 403: Quota exceeded for quota metric 'Queries'", 'Service invoked too many times for one day: urlfetch.', 'Gmail 400: Invalid To header', 'Gmail 500: Backend Error', 'Gmail 400: quota@example.com'].map(function (t) { return g.box.isQuotaError(new Error(t)); }), [true, true, true, true, false, false, false]);
eq('nothing goes out past Gmail', /MailApp|GmailApp/.test(R.script(true).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), false);

// ── Slides ──
function shape(type, t) { return { shape: { placeholder: { type: type }, text: { textElements: [{ paragraphMarker: {} }, { textRun: { content: t + '\n', style: {} } }] } } }; }
function slide(id, title, body, pic) { return { objectId: id, pageElements: [shape('TITLE', title), shape('BODY', body)].concat(pic ? [{ image: {} }] : []) }; }
var deck = { title: 'Chapter Slides - 01/24/2027', slides: [slide('a', 'Service', 'Cleanup 1/30', true), slide('b', 'The Oath', 'zanzibar', true), slide('c', 'Marshal', 'our motto zanzibar', true), { objectId: 'd', pageElements: [shape('CENTERED_TITLE', 'DECODING')] }, slide('e', 'Key', 'zanzibar', true)] };
g = gateway({ deck: deck }); r = g.read('SC');
eq('open slides come back sorted by heading, with the day', [r.ok, r.day, r.slides.map(function (s) { return s.heading; }), r.leftOut.map(function (s) { return s.n; })], [true, '2027-01-24', ['Service'], [2, 3, 4, 5]]);
eq('nothing closed comes out, nor is it in the log', /zanzibar/.test(JSON.stringify(r) + g.logs.join()), false);
eq('pictures only of open slides', [r.pictures, g.fetched.filter(function (u) { return /thumbnail/.test(u); }).length], [[{ page: 'a', url: 'https://pictures.example.com/a' }], 1]);
r = gateway({ deck: deck, noPictures: true }).read('SC'); eq('no pictures: the text still comes', [r.ok, r.pictures, r.noPicture], [true, [], 1]);
r = gateway({ deck: { title: 'Chapter', slides: Array.apply(null, new Array(45)).map(function (x, i) { return { objectId: 'p' + i, pageElements: [{ shape: { placeholder: { type: 'TITLE' }, text: { textElements: [{ textRun: { content: 'Service\n' } }] } } }, { image: {} }] }; }) } }).read('SC'); eq('more pictures than Google gives at once: the rest is counted', [r.pictures.length, r.noPicture], [40, 5]);
g = gateway({ deck: 403 }); r = g.read('SC'); eq('a private deck: how to share it', [r.code, /Share.*regent@thetatauzd\.org/.test(r.error)], ['no-access', true]);
eq('other answers of Google', [gateway({ deck: 404 }).read('SC').code, gateway({ deck: 429 }).read('SC').code, gateway({ deck: 500 }).read('SC').code, gateway({ deck: 403, deckBody: 'Google Slides API has not been used in project 1 before or it is disabled' }).read('SC').code], ['no-access', 'busy', 'server-error', 'not-set-up']);
g = gateway({ deck: deck }); eq('only the address of a presentation', ['https://docs.google.com/document/d/deckdeckdeckdeckdeckdeck01/edit', 'https://evil.example.com/', '', null, 5].map(function (a) { return g.post({ action: 'readSlides', idToken: 'tok-SC', slides: a }).code; }), ['bad-request', 'bad-request', 'bad-request', 'bad-request', 'bad-request']);
eq('the sign-in and the key of regent@ never reach the log', /tok-|ya29/.test([gateway({ deck: 500 }), gateway({ dbDown: true })].map(function (x) { x.read('SC'); x.send('SC'); return x.logs.join(); }).join()), false);

// ── The calendar ──
var ICS = ['BEGIN:VCALENDAR', 'X-WR-CALNAME:Example', 'BEGIN:VEVENT', 'DTSTART:20270118T010000Z', 'UID:a@google.com', 'ATTENDEE;CN=Ann:mailto:ann@example.com', 'DESCRIPTION:The door code is 1234\\n', ' and more of it', 'LOCATION:Somewhere 12', 'SUMMARY:Chapter #1 with a title that is so long that Google folds', '  it', 'RRULE:FREQ=WEEKLY', 'EXDATE:20270125T013000Z', 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
function cal(g, who, id) { return g.post({ action: 'readCalendar', idToken: 'tok-' + who, calendar: id === undefined ? 'c_abc@group.calendar.google.com' : id }); }
g = gateway({ ics: ICS }); r = cal(g, 'SC');
eq('the calendar: titles, days and repeats, and nothing about places, guests or descriptions', [r.ok, r.ics.split('\n')], [true, ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20270118T010000Z', 'UID:a@google.com', 'SUMMARY:Chapter #1 with a title that is so long that Google folds it', 'RRULE:FREQ=WEEKLY', 'EXDATE:20270125T013000Z', 'STATUS:CONFIRMED', 'END:VEVENT', 'END:VCALENDAR']]);
eq('only the Scribe and exec', ['AD', 'B1', 'PN', 'AL', 'PD', 'XX'].map(function (who) { g = gateway({ ics: ICS }); r = cal(g, who); return r.ok || [r.code, g.fetched.some(function (u) { return /calendar/.test(u); })]; }), [true, ['not-allowed', false], ['not-allowed', false], ['not-allowed', false], ['not-allowed', false], ['not-allowed', false]]);
eq('standards or pledges alone may too, as on their pages; another capability may not', ['standards', 'pledges', 'finance'].map(function (perm) { g = gateway({ ics: ICS }); g.db.users.B1.perms = {}; g.db.users.B1.perms[perm] = true; r = cal(g, 'B1'); return r.ok || r.code; }), [true, true, 'not-allowed']);
eq('only the id of a calendar, never an address', ['https://evil.example.com/', 'a@b.com/../../x', 'a@b.com?x', 'a b@c.com', 'a@b.com\n', '', null, 5, ['a@b.com'], 'en.usa#holiday@group.v.calendar.google.com'].map(function (id) { g = gateway({ ics: ICS }); return [cal(g, 'SC', id).code, g.fetched.some(function (u) { return /calendar|evil/.test(u); })].join(); }).filter(function (x) { return x !== 'bad-request,false'; }), []);
eq('not public, Google down, a page instead of a calendar, half a file', [gateway({ ics: 404 }), gateway({ ics: 503 }), gateway({ ics: '<html>Sign in</html>' }), gateway({ ics: ICS.slice(0, 200) })].map(function (g) { return cal(g, 'SC').code; }), ['no-access', 'server-error', 'server-error', 'server-error']);

// ── The page and the script agree; house rules ──
var client = fs.readFileSync(path.join(root, 'portal/js/regent-mail.js'), 'utf8'), gs = fs.readFileSync(path.join(root, 'portal/apps-script/RegentGateway.gs'), 'utf8'), conf = fs.readFileSync(path.join(root, 'portal/js/firebase-config.js'), 'utf8');
eq('the page calls what the script answers', ['readSlides', 'readCalendar', 'sendMinutes', 'sendMessage', 'messages'].filter(function (a) { return !new RegExp("(?:call|newer)\\('" + a + "'").test(client) || gs.indexOf(a + ': \'') === -1; }), []);
eq('the same database and key as the site', [/FIREBASE_API_KEY = '([^']+)'/.exec(gs)[1], /FIREBASE_DB_URL = '([^']+)'/.exec(gs)[1]].filter(function (v) { return conf.indexOf(v) === -1; }), []);
eq('the address in the page is empty or a web app of Google', /REGENT_GATEWAY_URL = '(?:|https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec)';/.test(client), true);
eq('ES5 like the rest: no arrow, let, const or template string', /=>|\b(?:let|const)\s|`/.test(gs.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), false);
eq('it may read slides, send mail and keep files of its own, nothing more', R.MANIFEST.oauthScopes.map(function (s) { return s.split('/').pop(); }), ['script.external_request', 'presentations.readonly', 'gmail.send', 'userinfo.email', 'drive.file']);
eq('the README names this version', new RegExp('"ok":true,"version":' + /REGENT_GATEWAY_VERSION = (\d+)/.exec(gs)[1] + '\\}').test(fs.readFileSync(path.join(root, 'portal/apps-script/README.md'), 'utf8').split('# Regent gateway')[1] || ''), true);
g = gateway({ deck: deck }); g.box.CHECK_DECK = DECK; g.box.setup(); eq('setup says that everything is there, asks for every permission, and sends nothing', [/complete/.test(g.logs[0]), /regent@/.test(g.logs[1]), /^Resumes: can be saved/.test(g.logs[2]), /read 1 slides, left out 4/.test(g.logs[3]), g.mail.length, g.asked], [true, true, true, true, 0, 'FULL']);
g = gateway(); delete g.box.Gmail; g.box.setup(); eq('and it says when only the script was pasted, not its permissions', g.logs.filter(function (l) { return /NOT COMPLETE.*--manifest/.test(l); }).length, 1);

console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
