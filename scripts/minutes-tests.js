/** Chapter minutes, the pure part (portal/js/minutes-core.js). Invented text only. Usage: node scripts/minutes-tests.js */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var box = { console: console }; box.window = box; vm.createContext(box);
['ops-core.js', 'minutes-core.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', f), 'utf8'), box, { filename: f }); });
var M = box.MinutesCore, S = {}, pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
var FULL = { title: ' Chapter 2 ', date: '2027-01-24', place: 'Room 101', start: '19:00', end: '20:15', present: '72', active: '88', slidesUrl: 'https://docs.example.com/s?a=1&b=2',
  links: [{ label: 'Shirt order', url: 'https://forms.example.com/a', due: '2027-01-31' }, { label: '', url: '' }],
  business: [{ what: 'Buy a tent', result: 'passed', yes: '60', no: '5', abstain: '' }, { what: ' ', note: '' }], sections: { service: '- River cleanup Saturday\r\n- Bring gloves', regent: '  ', madeup: 'x' } };

var c = M.clean(FULL);
eq('clean: trims, keeps numbers, drops empty rows, empty headings and unknown ones', [c.title, c.present, c.active, c.links.length, c.business.length, Object.keys(c.sections)], ['Chapter 2', 72, 88, 1, 1, ['service']]);
eq('clean: an empty field is left out, not stored as an empty string', Object.keys(M.clean({ title: 'x' })), ['title', 'links', 'business', 'sections']);
eq('clean: twice is the same as once', M.clean(c), c);
eq('clean: lists come back from the database as objects', M.clean({ links: { 0: { label: 'a', url: 'https://a.example.com' }, 2: { label: 'b', url: 'https://b.example.com' } } }).links.length, 2);
eq('clean: a count of 0 stays, junk does not', [M.clean({ present: '0' }).present, M.clean({ present: '-3' }).present, M.clean({ present: '7.5' }).present, M.clean({ present: 'x' }).present], [0, null, null, null].map(function (v) { return v === null ? undefined : v; }));

eq('problems: a full one can go out', M.problems(FULL, '2027-01-25'), []);
eq('problems: an empty one says what is missing', M.problems({}, '2027-01-25').length, 3);
eq('problems: a future or impossible date', [/future/.test(M.problems(FULL, '2027-01-23')[0]), M.problems(Object.assign({}, FULL, { date: '2027-02-30' }), '2027-03-01').length], [true, 1]);
eq('problems: more present than active', M.problems(Object.assign({}, FULL, { present: 90 }), '2027-01-25').length, 1);
eq('problems: an address must be http(s)', ['javascript:alert(1)', 'forms.example.com', 'https://a b', 'data:text/html,x', 'https://a.example.com/"onclick='].map(function (u) { return M.problems(Object.assign({}, FULL, { links: [{ label: 'x', url: u }] }), '2027-01-25').length; }), [1, 1, 1, 1, 1]);

function warn(t) { return M.warnings({ sections: { treasurer: t } }).map(function (w) { return w.what; }); }
eq('warnings: phone numbers', ['Call (803) 555-0142', '803-555-0142', '803.555.0142', '8035550142'].map(function (t) { return warn(t).length; }), [1, 1, 1, 1]);
eq('warnings: email, payment address, student ID, ritual', [warn('a@example.com'), warn('Venmo the chair'), warn('A12345678'), warn('Ritual at 6')], [['an email address'], ['a payment address'], ['a student ID'], ['ritual or a password']]);
eq('warnings: a chapter address, dates, money and times are fine', [warn('regent@thetatauzd.org'), warn('2027-01-24 at 7:00, $250 dues, room 1C01, 100 to 150 people')], [[], []]);
eq('warnings: names the heading', M.warnings({ business: [{ what: 'Call 803-555-0142' }] })[0].where, 'New business');

eq('presentText: both quorums, one, none', [72, 50, 30].map(function (n) { return M.presentText({ present: n, active: 88 }, S); }),
  ['72 of 88 active brothers present. Quorum for business and for membership votes.', '50 of 88 active brothers present. Quorum for business, not for membership votes.', '30 of 88 active brothers present. No quorum.']);
eq('presentText: no count says nothing', [M.presentText({}, S), M.presentText({ present: 40 }, S)], ['', '40 present']);
eq('voteText', [M.voteText({ result: 'passed', yes: 60, no: 5 }), M.voteText({ result: 'failed', yes: 0, no: 9, abstain: 2 }), M.voteText({ result: 'junk' })], ['Passed, 60 for, 5 against', 'Did not pass, 0 for, 9 against, 2 abstained', 'Discussed, no vote']);
eq('timesText', [M.timesText({ start: '19:00', end: '20:15' }), M.timesText({ start: '00:05' }), M.timesText({ end: '12:00' }), M.timesText({})], ['7:00 PM to 8:15 PM', 'Started 12:05 AM', 'Ended 12:00 PM', '']);

var ALL = { a: { date: '2027-01-17', links: [{ label: 'Old', url: 'https://x.example.com/old', due: '2027-01-20' }, { label: 'Shirts', url: 'https://x.example.com/s', due: '2027-02-01' }] },
  b: { date: '2027-01-24', links: [{ label: 'Shirts, last call', url: 'https://x.example.com/s', due: '2027-02-01' }, { label: 'Today', url: 'https://x.example.com/t', due: '2027-01-25' }, { label: 'No date', url: 'https://x.example.com/n' }, { label: 'Bad', url: 'javascript:1', due: '2027-02-02' }] } };
eq('dueSoon: today counts, past and undated do not, one address once with its newest name', M.dueSoon(ALL, '2027-01-25').map(function (l) { return l.label; }), ['Today', 'Shirts, last call']);
eq('sorted: newest first', M.sorted(ALL).map(function (m) { return m.key; }), ['b', 'a']);
eq('nothing yet', [M.dueSoon(null, '2027-01-25'), M.sorted(null)], [[], []]);

eq('textHtml: bullets, paragraphs, links', M.textHtml('Hi\n- one\n\u2022 two\n\nSee https://a.example.com/x?a=1&b=2.'), '<p>Hi</p><ul><li>one</li><li>two</li></ul><p>See <a href="https://a.example.com/x?a=1&amp;b=2" target="_blank" rel="noopener">https://a.example.com/x?a=1&amp;b=2</a>.</p>');
eq('textHtml: markup stays text', /<(?!\/?(?:p|ul|li|a)\b)/.test(M.textHtml('<img src=x onerror=alert(1)>\n- <b>x</b>\nhttps://a.example.com/"><script>1</script>')), false);
eq('textHtml: a quote ends an address', M.textHtml('https://a.example.com/"onmouseover="x').indexOf('<p><a href="https://a.example.com/" target='), 0);

var mail = M.emailText(FULL, S, 'https://thetatauzd.org/portal/minutes');
eq('emailText: every part, in order', ['Chapter 2', 'Jan 24, 2027, Room 101, 7:00 PM to 8:15 PM', '72 of 88', 'LINKS AND FORMS', '- Shirt order (due Jan 31, 2027): https://forms.example.com/a', 'NEW BUSINESS', '- Buy a tent. Passed, 60 for, 5 against.', 'SERVICE', '- River cleanup Saturday', 'All minutes and forms: '].map(function (t) { return mail.indexOf(t); }).every(function (n, i, a) { return n >= 0 && (i === 0 || n > a[i - 1]); }), true);

console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
