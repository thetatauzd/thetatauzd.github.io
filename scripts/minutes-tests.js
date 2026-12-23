/** Chapter minutes, the pure part (portal/js/minutes-core.js). Invented text only. Usage: node scripts/minutes-tests.js */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var box = { console: console }; box.window = box; vm.createContext(box);
['ops-core.js', 'minutes-core.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', f), 'utf8'), box, { filename: f }); });
var M = box.MinutesCore, S = {}, pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
var FULL = { title: ' Chapter 2 ', date: '2027-01-24', place: 'Room 101', start: '19:00', end: '20:15', present: '72', active: '88', slidesUrl: 'https://docs.example.com/s?a=1&b=2', shareSlides: true,
  links: [{ label: 'Shirt order', url: 'https://forms.example.com/a', due: '2027-01-31' }, { label: '', url: '' }],
  business: [{ what: 'Buy a tent', result: 'passed', yes: '60', no: '5', abstain: '' }, { what: ' ', note: '' }], sections: { service: '- River cleanup Saturday\r\n- Bring gloves', regent: '  ', madeup: 'x' } };

var c = M.clean(FULL);
eq('clean: trims, keeps numbers, drops empty rows, empty headings and unknown ones', [c.title, c.present, c.active, c.links.length, c.business.length, Object.keys(c.sections)], ['Chapter 2', 72, 88, 1, 1, ['service']]);
eq('clean: an empty field is left out, not stored as an empty string', Object.keys(M.clean({ title: 'x' })), ['title', 'dates', 'links', 'business', 'sections']);
eq('clean: twice is the same as once', M.clean(c), c);
eq('clean: lists come back from the database as objects', M.clean({ links: { 0: { label: 'a', url: 'https://a.example.com' }, 2: { label: 'b', url: 'https://b.example.com' } } }).links.length, 2);
eq('clean: a count of 0 stays, junk does not', [M.clean({ present: '0' }).present, M.clean({ present: '-3' }).present, M.clean({ present: '7.5' }).present, M.clean({ present: 'x' }).present], [0, null, null, null].map(function (v) { return v === null ? undefined : v; }));

eq('problems: a full one can go out', M.problems(FULL, '2027-01-25'), []);
eq('problems: an empty one says what is missing', M.problems({}, '2027-01-25').length, 3);
eq('problems: a future or impossible date', [/future/.test(M.problems(FULL, '2027-01-23')[0]), M.problems(Object.assign({}, FULL, { date: '2027-02-30' }), '2027-03-01').length], [true, 1]);
eq('problems: more present than active', M.problems(Object.assign({}, FULL, { present: 90 }), '2027-01-25').length, 1);
eq('problems: an address must be http(s)', ['javascript:alert(1)', 'forms.example.com', 'https://a b', 'data:text/html,x', 'https://a.example.com/"onclick='].map(function (u) { return M.problems(Object.assign({}, FULL, { links: [{ label: 'x', url: u }] }), '2027-01-25').length; }), [1, 1, 1, 1, 1]);

var LONG = 'https://a.example.com/' + new Array(700).join('x'), HUGE = 'https://a.example.com/' + new Array(2000).join('x');
eq('an address of 700 characters is kept whole, one over 2,000 is refused and never cut', [M.clean({ links: [{ label: 'x', url: LONG }], slidesUrl: LONG }).links[0].url === LONG, M.problems(Object.assign({}, FULL, { slidesUrl: LONG }), '2027-01-25').length, M.clean({ slidesUrl: HUGE }).slidesUrl === HUGE, /shorter address/.test(M.problems(Object.assign({}, FULL, { slidesUrl: HUGE }), '2027-01-25')[0])], [true, 0, true, true]);
eq('a report that is too long is named, never cut', [M.problems(Object.assign({}, FULL, { sections: { regent: new Array(8002).join('x') } }), '2027-01-25'), M.clean({ sections: { regent: new Array(9001).join('x') } }).sections.regent.length], [['Regent is too long: 8,001 characters, and 8,000 is the most.'], 9000]);

function warn(t) { return M.warnings({ sections: { treasurer: t } }).map(function (w) { return w.what; }); }
eq('warnings: phone numbers', ['Call (803) 555-0142', '803-555-0142', '803.555.0142', '8035550142'].map(function (t) { return warn(t).length; }), [1, 1, 1, 1]);
eq('warnings: email, payment address, student ID, ritual', [warn('a@example.com'), warn('Venmo the chair'), warn('A12345678'), warn('Ritual at 6')], [['an email address'], ['a payment address'], ['a student ID'], ['ritual or a password']]);
eq('warnings: a chapter address, dates, money and times are fine', [warn('regent@thetatauzd.org'), warn('2027-01-24 at 7:00, $250 dues, room 1C01, 100 to 150 people')], [[], []]);
eq('warnings: what changed is emailed too', M.warnings({ correctedNote: 'Call 803-555-0142' }), [{ where: 'What changed', what: 'a phone number' }]);
eq('warnings: names the heading', M.warnings({ business: [{ what: 'Call 803-555-0142' }] })[0].where, 'Votes');

eq('presentText: both quorums, one, none', [72, 50, 30].map(function (n) { return M.presentText({ present: n, active: 88 }, S); }),
  ['72 of 88 active brothers present. Quorum for business and for membership votes.', '50 of 88 active brothers present. Quorum for business, not for membership votes.', '30 of 88 active brothers present. No quorum.']);
eq('presentText: two thirds of 90 is 60, of 88 is 59', [[60, 90], [59, 90], [59, 88], [58, 88]].map(function (n) { return /membership votes\.$/.test(M.presentText({ present: n[0], active: n[1] }, S)) && !/not for/.test(M.presentText({ present: n[0], active: n[1] }, S)); }), [true, false, true, false]);
eq('presentText: no count says nothing', [M.presentText({}, S), M.presentText({ present: 40 }, S)], ['', '40 present']);
eq('voteText', [M.voteText({ result: 'passed', yes: 60, no: 5 }), M.voteText({ result: 'failed', yes: 0, no: 9, abstain: 2 }), M.voteText({ result: 'junk' })], ['Passed, 60 for, 5 against', 'Did not pass, 0 for, 9 against, 2 abstained', 'Discussed, no vote']);
eq('timesText', [M.timesText({ start: '19:00', end: '20:15' }), M.timesText({ start: '00:05' }), M.timesText({ end: '12:00' }), M.timesText({})], ['7:00 PM to 8:15 PM', 'Started 12:05 AM', 'Ended 12:00 PM', '']);

var ALL = { a: { date: '2027-01-17', links: [{ label: 'Old', url: 'https://x.example.com/old', due: '2027-01-20' }, { label: 'Shirts', url: 'https://x.example.com/s', due: '2027-02-01' }] },
  b: { date: '2027-01-24', links: [{ label: 'Shirts, last call', url: 'https://x.example.com/s', due: '2027-02-01' }, { label: 'Today', url: 'https://x.example.com/t', due: '2027-01-25' }, { label: 'No date', url: 'https://x.example.com/n' }, { label: 'Bad', url: 'javascript:1', due: '2027-02-02' }] } };
eq('dueSoon: today counts, past and undated do not, one address once with its newest name', M.dueSoon(ALL, '2027-01-25').map(function (l) { return l.label; }), ['Today', 'Shirts, last call']);
eq('dueSoon: the newest meeting\'s date counts, also once it has passed', M.dueSoon({ a: { date: '2027-01-17', links: [{ label: 'Form', url: 'https://x.example.com/f', due: '2027-02-01' }] }, b: { date: '2027-01-24', links: [{ label: 'Form, sooner', url: 'https://x.example.com/f', due: '2027-01-26' }] } }, '2027-01-27'), []);
eq('dueSoon: named again without a date, the date given before still counts', M.dueSoon({ a: { date: '2027-01-17', links: [{ label: 'Form', url: 'https://x.example.com/f', due: '2027-02-01' }] }, b: { date: '2027-01-24', links: [{ label: 'Form', url: 'https://x.example.com/f' }] } }, '2027-01-27').length, 1);
eq('sorted: newest first', M.sorted(ALL).map(function (m) { return m.key; }), ['b', 'a']);
eq('nothing yet', [M.dueSoon(null, '2027-01-25'), M.sorted(null)], [[], []]);

eq('textHtml: bullets, paragraphs, links', M.textHtml('Hi\n- one\n\u2022 two\n\nSee https://a.example.com/x?a=1&b=2.'), '<p>Hi</p><ul><li>one</li><li>two</li></ul><p>See <a href="https://a.example.com/x?a=1&amp;b=2" target="_blank" rel="noopener">https://a.example.com/x?a=1&amp;b=2</a>.</p>');
eq('textHtml: minus five is not a bullet, nor is a rule or bold', ['-5 points for no name tag', '-$20 a week', '---', '**Note**'].map(function (t) { return M.textHtml(t); }), ['<p>-5 points for no name tag</p>', '<p>-$20 a week</p>', '<p>---</p>', '<p>**Note**</p>']);
eq('textHtml: these are', ['- 5 points', '-Bring cash', '* one', '\u2022one', '\u25CF one', '\uF0B7\tone', '\u2013 one'].map(function (t) { return M.textHtml(t).replace(/<\/?ul>/g, ''); }), ['<li>5 points</li>', '<li>Bring cash</li>', '<li>one</li>', '<li>one</li>', '<li>one</li>', '<li>one</li>', '<li>one</li>']);
eq('textHtml: markup stays text', /<(?!\/?(?:p|ul|li|a)\b)/.test(M.textHtml('<img src=x onerror=alert(1)>\n- <b>x</b>\nhttps://a.example.com/"><script>1</script>')), false);
eq('textHtml: a quote ends an address', M.textHtml('https://a.example.com/"onmouseover="x').indexOf('<p><a href="https://a.example.com/" target='), 0);

// ── Coming up ──
eq('dates: rows are trimmed, empty ones dropped, half ones kept for the draft', M.clean({ dates: [{ day: '2027-02-01', text: ' Bowling ' }, { day: '', text: ' ' }, { day: '2027-02-02' }] }).dates, [{ day: '2027-02-01', text: 'Bowling' }, { day: '2027-02-02', text: '' }]);
eq('dates: Publish asks for the half that is missing', M.problems(Object.assign({}, FULL, { dates: [{ day: '2027-02-02' }, { text: 'Bowling' }, { day: '2027-02-31', text: 'Golf' }] }), '2027-01-25'), ['A date under Coming up does not say what happens.', '"Bowling" under Coming up needs a date.', '"Golf" under Coming up needs a date.']);
eq('dates alone are something to publish', M.problems({ title: 'x', date: '2027-01-24', dates: [{ day: '2027-02-01', text: 'Bowling' }] }, '2027-01-25'), []);
eq('dayLabel is the same on every device', [M.dayLabel('2027-01-31'), M.dayLabel('2027-02-01'), M.dayLabel('soon')], ['Sun Jan 31', 'Mon Feb 1', 'soon']);
eq('view: by date, and lines of one day keep their order', M.view({ dates: [{ day: '2027-02-05', text: 'c' }, { day: '2027-02-01', text: 'a' }, { day: '2027-02-01', text: 'b' }] }, S).dates.map(function (d) { return d.text; }), ['a', 'b', 'c']);
var UP = { a: { date: '2027-01-17', dates: [{ day: '2027-03-01', text: 'Old plan' }] }, b: { date: '2027-01-24', dates: [{ day: '2027-01-25', text: 'Today' }, { day: '2027-01-24', text: 'Over' }, { day: '2027-02-01', text: 'Next' }] }, c: { date: '2027-01-31' } };
eq('comingUp: from the newest minutes with dates, today counts, what is over does not', M.comingUp(UP, '2027-01-25').map(function (d) { return d.text; }), ['Today', 'Next']);
eq('comingUp: nothing yet', M.comingUp(null, '2027-01-25'), []);

// ── One order for the page and the email ──
var WHOLE = Object.assign({}, FULL, { dates: [{ day: '2027-01-31', text: 'Bowling <b>7 PM</b>' }, { day: '2027-01-31', text: 'Retreat' }], sections: { service: '- River cleanup Saturday\n- Bring gloves', regent: 'Read https://a.example.com/x', cotw: 'Service Chair' } });
var mail = M.email(WHOLE, S, 'https://www.thetatauzd.org/portal/minutes?term=S27#m-a'), page = M.pageHtml(WHOLE, S);
function inOrder(text, parts) { var at = -1; return parts.filter(function (t) { var i = text.indexOf(t, at + 1); if (i < 0) return true; at = i; return false; }); }
eq('email subject', [mail.subject, M.email({ title: 'x' }, S).subject], ['Chapter minutes, Jan 24', 'Chapter minutes']);
eq('email text: every part, in order', inOrder(mail.text, ['Chapter 2', 'Sun Jan 24, 2027', 'Room 101, 7:00 PM to 8:15 PM', '72 of 88', 'COMING UP', '- Sun Jan 31: Bowling', 'FORMS AND LINKS', '- Shirt order (due Sun Jan 31): https://forms.example.com/a', 'VOTES', '- Buy a tent. Passed, 60 for, 5 against.', 'REPORTS', 'Service', '- River cleanup Saturday', 'Regent', 'Chair of the Week', 'Service Chair', 'All minutes and forms: ']), []);
eq('email html: the same order', inOrder(mail.html, ['Chapter 2', '72 of 88', 'Coming up', 'Sun Jan 31', 'Retreat', 'Forms and links', 'Shirt order', 'due Sun Jan 31', 'Votes', 'Buy a tent', 'Reports', 'Service', 'River cleanup', 'Regent', 'Chair of the Week', 'All minutes and forms']), []);
eq('the page: the same order', inOrder(page, ['72 of 88', 'Coming up', 'Sun Jan 31', 'Retreat', 'Forms and links', 'Shirt order', 'Votes', 'Buy a tent', 'Reports', 'Service', 'Regent', 'Chair of the Week', 'Open the slides']), []);
eq('the slides: on the page only when the Scribe ticked it, in the email never', [/docs\.example/.test(M.pageHtml(Object.assign({}, WHOLE, { shareSlides: false }), S)), /docs\.example/.test(mail.html + mail.text), M.clean({ shareSlides: false }).shareSlides, M.clean({ shareSlides: true }).shareSlides], [false, false, undefined, true]);
var fixed = M.email(Object.assign({}, WHOLE, { correctedNote: 'Shirt form was <wrong>' }), S);
eq('a correction says so, and what changed', [fixed.subject, inOrder(fixed.text, ['Chapter 2', 'Corrected: Shirt form was <wrong>', 'COMING UP']), /Corrected: Shirt form was &lt;wrong&gt;/.test(fixed.html), M.email(Object.assign({}, WHOLE, { correctedAt: 'x' }), S).subject, /Corrected/.test(mail.html)], ['Corrected chapter minutes, Jan 24', [], true, 'Corrected chapter minutes, Jan 24', false]);
eq('every text in the email may break: an address is wider than a phone', (mail.html.match(/font-family/g) || []).length, (mail.html.match(/overflow-wrap:anywhere/g) || []).length);
eq('typed markup stays text in both', [/<b>/.test(mail.html), /<b>/.test(page), mail.html.indexOf('&lt;b&gt;7 PM') > 0], [false, false, true]);
eq('email html: every address is http(s), and no style sheet or class is needed', [(mail.html.match(/href="[^"]*"/g) || []).every(function (h) { return /^href="https:\/\//.test(h); }), /<style|class=/.test(mail.html)], [true, false]);
eq('a bad address never becomes a link', [M.email({ links: [{ label: 'x', url: 'javascript:alert(1)' }], slidesUrl: 'javascript:1' }, S, 'javascript:2').html, M.pageHtml({ links: [{ label: 'x', url: 'javascript:alert(1)' }], slidesUrl: 'javascript:1' }, S)].some(function (h) { return /javascript|href/.test(h); }), false);
eq('an empty part has no heading: no votes typed is not the same as no votes', [/Votes|Reports|Coming up|Forms/i.test(M.pageHtml({ title: 'x' }, S)), /votes|reports|coming up|forms and links/i.test(M.email({ title: 'x' }, S).text)], [false, false]);
eq('minutes written before Coming up existed still show', /River cleanup/.test(M.pageHtml(FULL, S)), true);
eq('who gets the email: never a pledge, an alumnus or a pending sign-up', Object.keys(M.MAIL_TO), ['active', 'coop', 'abroad']);
eq('text under the Calendar heading of the first minutes page is kept', M.clean({ sections: { calendar: 'Old dates', other: 'x' } }).sections, { other: 'Old dates\nx' });
eq('warnings: a payment address behind a link or in a report', [M.warnings({ links: [{ label: 'Shirts', url: 'https://venmo.com/u/invented' }] }).length, M.warnings({ links: [{ label: 'Shirts', url: 'https://forms.example.com' }] }).length, warn('pay https://cash.app/invented').length], [1, 0, 1]);
eq('warnings: a wall of shame, a motto', [warn('RMP wall of shame'), warn('our motto is')], [['names of people who have not done something'], ['ritual or a password']]);

console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
