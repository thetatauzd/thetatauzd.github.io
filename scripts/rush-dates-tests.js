/**
 * The semester of the next rush (js/rush-config.js) and every place that names it: the line on the home page, the Rush page
 * and the Website page in the portal. The real pages run on the small test DOM with the day and the saved values given, so
 * this says what a visitor reads on that day. Also: the gray examples in the officer forms name no old semester.
 * Never touches the network or the live database. Usage: node scripts/rush-dates-tests.js [--show]   (--show prints the lines)
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./lib/tiny-dom.js'), makeDb = require('./lib/memory-db.js'), P = require('./lib/open-page.js');
var ROOT = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

var PAGES = ['index', 'rush', 'profession', 'brotherhood', 'service', 'sponsors', 'newsletter', '404'];
/** A Date for a page that thinks it is this day, at noon where the visitor is. */
function clock(day) { return 'Date=(function(R){var T=new R(' + JSON.stringify(day + 'T12:00:00') + ').getTime();function D(a,b,c){return arguments.length?arguments.length>1?new R(a,b,c):new R(a):new R(T)}D.prototype=R.prototype;D.parse=R.parse;D.now=function(){return T};return D})(Date);'; }

/** One public page on a day. rush: what the Website page saved (site/rush), 'offline' when it cannot be read; pics: site/rushPictures. */
function visit(page, day, rush, pics) {
  var html = read(page + '.html'), doc = { readyState: 'complete', addEventListener: function () {} }, root = new DOM.El(doc, 'html', {}), asked = [];
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.documentElement = root;
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.querySelectorAll = function (s) { return DOM.queryAll(root, s); }; doc.querySelector = function (s) { return DOM.queryAll(root, s)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  function answer(v) { return Promise.resolve({ ok: true, json: function () { return Promise.resolve(makeDb.copy(v)); } }); }
  var box = { console: console, document: doc, setTimeout: function () {}, fetch: function (url) {
    asked.push(url.replace(/^.*\/site\//, ''));
    if (rush === 'offline') return Promise.reject(new Error('offline'));
    return answer(/rush\.json$/.test(url) ? rush : /rushPictures\.json$/.test(url) ? pics : null);
  } };
  box.window = box; vm.createContext(box); vm.runInContext(clock(day), box);
  // The page's own scripts, in its own order: only the ones that write a semester, a year or a number.
  html.replace(/<script([^>]*)>([\s\S]*?)<\/script>/g, function (all, attrs, code) {
    var file = /src="\/(js\/(?:rush-config|rush-strip|site-stats)\.js)/.exec(attrs);
    if (file) vm.runInContext(read(file[1]), box, { filename: file[1] });
    else if (page === 'rush' && !/src=|type=/.test(attrs)) vm.runInContext(code, box, { filename: 'rush.html' });
    return all;
  });
  return P.settle().then(function () { return { doc: doc, asked: asked, text: visible(root).replace(/\s+/g, ' ').trim() }; });
}
/** The words a visitor sees: what the state of rush hides (the style block in rush.html) is left out. */
function visible(root) {
  function on(c) { return root.classList.contains(c); }
  var hidden = on('rush-open') ? ['#rush-closed-banner'].concat(on('rush-has-link') ? [] : ['#rush-link-wrapper']) : ['#rush-graphics', '#rush-signup-section', '#rush-link-wrapper', '.rush-open-only'];
  if (on('rush-pending')) hidden.push('#rush-closed-banner', '#rush-graphics', '#rush-signup-section', '.rush-open-only');
  hidden = DOM.queryAll(root, hidden.join(','));
  return (function words(n) {
    if (n.nodeType === 3) return n.data;
    if (hidden.indexOf(n) !== -1 || n.style.display === 'none' || (n.style.display === undefined && /display:\s*none/.test(n.getAttribute('style') || ''))) return '';
    return n.childNodes.map(words).join(' ');
  })(root);
}
/** What a visitor reads about rush: [the line on the home page and its link, the Rush page while closed or open]. */
async function lines(day, rush, pics) {
  var home = await visit('index', day, rush), page = await visit('rush', day, rush, pics), open = page.doc.documentElement.classList.contains('rush-open');
  function t(id) { return page.doc.getElementById(id).textContent.replace(/\s+/g, ' ').trim(); }
  var sub = DOM.queryAll(page.doc.documentElement, '#rush-graphics h2, .rg-sub').map(function (e) { return e.textContent; });
  return [home.doc.getElementById('rush-strip').textContent, home.doc.getElementById('rush-strip-link').textContent,
    open ? 'OPEN: ' + sub.join(' / ') + ' / ' + t('rush-title') : DOM.queryAll(page.doc.documentElement, '.rush-next')[0].textContent];
}
function closed(sem) { return ['Next rush: ' + sem + '.', 'How to rush', 'Next rush: ' + sem]; }
var SOON = 'The full schedule is coming soon. Follow @thetatauzd on Instagram for dates.';
function open(title, sub) { return [title + ' is open now.', 'See the schedule', 'OPEN: ' + title + ' / ' + (sub || SOON) + ' / ' + title]; }
function saved(o) { return Object.assign({ isOpen: false, nextSemester: 'Spring 2027', rushTitle: 'Spring 2027 Rush', subtitle: 'Every event is open.', ctaLine: '', rushLinkUrl: '', interestFormUrl: '', updatedAt: '2026-12-01T12:00:00.000Z' }, o); }

(async function () {
  // ── The date rule ──
  var box = {}; box.window = box; vm.runInNewContext(read('js/rush-config.js'), box);
  var D = box.RUSH_DATES;
  function on(day) { return new Date(day + 'T12:00:00'); }
  eq('the next rush: spring until the end of January, fall until the end of September, then spring', ['2026-12-25', '2027-01-01', '2027-01-31', '2027-02-01', '2027-06-01', '2027-09-30', '2027-10-01', '2027-12-31', '2028-01-31', '2028-02-01'].map(function (d) { return D.next(on(d)); }),
    ['Spring 2027', 'Spring 2027', 'Spring 2027', 'Fall 2027', 'Fall 2027', 'Fall 2027', 'Spring 2028', 'Spring 2028', 'Spring 2028', 'Fall 2028']);
  eq('over: from the day after, however it is written, and never for words without a semester', [['Spring 2027', '2027-01-31'], ['Spring 2027', '2027-02-01'], ['Fall 2027', '2027-09-30'], ['fall  2027 rush', '2027-10-01'], ['Fall 2026', '2027-01-05'], ['Spring 2028', '2027-02-01'], ['January 2027', '2028-05-01'], ['', '2028-05-01'], [null, '2028-05-01']].map(function (c) { return D.over(c[0], on(c[1])); }),
    [false, true, false, true, true, false, false, false, false]);
  eq('a rush that is open now has one month more', [['Spring 2027 Rush', '2027-02-01'], ['Spring 2027 Rush', '2027-02-28'], ['Spring 2027 Rush', '2027-03-01'], ['Fall 2027 Rush', '2027-10-31'], ['Fall 2027 Rush', '2027-11-01']].map(function (c) { return D.over(c[0], on(c[1]), true); }), [false, false, true, false, true]);
  var was = saved({ nextSemester: 'Fall 2026' }), before = JSON.stringify(was); D.asOf(was, on('2027-03-01'));
  eq('what was saved is not changed', JSON.stringify(was), before);

  // ── Today ──
  var TODAY = '2026-12-25', S27 = closed('Spring 2027');
  eq('December 25, 2026: nothing saved', await lines(TODAY, null), S27);
  eq('December 25, 2026: Spring 2027 saved', await lines(TODAY, saved()), S27);
  eq('December 25, 2026: Fall 2027 saved', await lines(TODAY, saved({ nextSemester: 'Fall 2027' })), closed('Fall 2027'));
  eq('December 25, 2026: the database cannot be reached', await lines(TODAY, 'offline'), S27);
  eq('December 25, 2026: open for Spring 2027', await lines(TODAY, saved({ isOpen: true })), open('Spring 2027 Rush'));
  eq('December 25, 2026: the answer in the page before any script', [/id="rush-strip">Rush is held in the first month of every semester\.</.test(read('index.html')), /id="rush-next-semester">next semester</.test(read('rush.html'))], [true, true]);

  // ── The year after ── [day, nothing saved, Spring 2027 saved, Fall 2027 saved, open with "Spring 2027 Rush", open with "Fall 2027 Rush"]
  var F27 = closed('Fall 2027'), S28 = closed('Spring 2028'), O27 = open('Spring 2027 Rush'), OF = open('Fall 2027 Rush'), table = [
    ['2026-12-25', S27, S27, F27, O27, OF],
    ['2027-01-31', S27, S27, F27, O27, OF],
    ['2027-02-01', F27, F27, F27, O27, OF],
    ['2027-06-01', F27, F27, F27, F27, OF],
    ['2027-09-30', F27, F27, F27, F27, OF],
    ['2027-10-01', S28, S28, S28, S28, OF],
    ['2027-12-31', S28, S28, S28, S28, S28]];
  for (var row of table) {
    var got = [await lines(row[0], null), await lines(row[0], saved()), await lines(row[0], saved({ nextSemester: 'Fall 2027' })), await lines(row[0], saved({ isOpen: true })), await lines(row[0], saved({ isOpen: true, rushTitle: 'Fall 2027 Rush' }))];
    ['nothing saved', 'Spring 2027 saved', 'Fall 2027 saved', 'open: Spring 2027 Rush', 'open: Fall 2027 Rush'].forEach(function (what, i) {
      eq(row[0] + ', ' + what, got[i], row[i + 1]);
      if (process.argv.indexOf('--show') !== -1) console.log(row[0] + '  ' + (what + '                       ').slice(0, 24) + got[i].join(' | '));
    });
  }
  eq('own words in the box stay as they are', await lines('2027-06-01', saved({ nextSemester: 'late August' })), closed('late August'));
  eq('an open rush without a semester in its title stays open', (await lines('2027-06-01', saved({ isOpen: true, rushTitle: 'Rush Theta Tau' })))[0], 'Rush Theta Tau is open now.');
  eq('an empty box gives way to the date', await lines('2027-06-01', saved({ nextSemester: '' })), F27);
  var JPG = 'data:image/jpeg;base64,AAAA', cards = { isOpen: true, events: [{ title: 'Info Night', detail: 'January 19' }] };
  var v = await visit('rush', '2027-01-20', saved(cards), { hero: JPG });
  eq('open with cards: they show, and the pictures are asked for', [/Info Night January 19/.test(v.text), v.asked], [true, ['rush.json', 'rushPictures.json']]);
  v = await visit('rush', '2027-06-01', saved(cards), { hero: JPG });
  eq('an open rush that was forgotten: its cards are gone with it, and no picture is downloaded', [/Info Night January 19/.test(v.text), v.asked, /Next rush: Fall 2027/.test(v.text)], [false, ['rush.json'], true]);
  v = await visit('rush', '2027-01-20', saved({ isOpen: true }));
  eq('the Fall 2026 cards in the page stay hidden under another title', [/Amoco Hall/.test(v.text), v.text.indexOf(SOON) !== -1], [false, true]);

  // ── All eight pages ── nothing else on them moves with the semester, and nothing announces one
  for (var pg of PAGES) {
    var a = (await visit(pg, TODAY, null)).text, b = (await visit(pg, '2027-01-31', null)).text, c = (await visit(pg, '2027-06-01', null)).text;
    eq(pg + ': the same on January 31 as today', b, a);
    eq(pg + ': in June only the rush line has changed', c.replace(/Next rush: Fall 2027/g, 'Next rush: Spring 2027'), a);
    eq(pg + ': no semester to come is typed into the page', (read(pg + '.html').match(/\b(?:Spring|Fall) 20(?:2[7-9]|[3-9]\d)\b/gi) || []), []);
  }

  // ── The Website page in the portal ──
  function website(day, rush) {
    var db = makeDb({ users: { AD: { name: 'Ada Example', role: 'admin' } }, site: rush ? { rush: rush } : {} }), me = { uid: 'AD', name: 'Ada Example', role: 'admin' };
    return P.open('site-admin', db, 'AD', { now: day + 'T15:00:00Z', auth: { requireAdmin: function () { return Promise.resolve(me); } } });
  }
  function boxes(p) { return [p.$('f-open').checked, p.$('f-title').value, p.$('f-next').value]; }
  function gray(p) { return ['f-title', 'f-next', 'f-hero-alt'].map(function (id) { return p.$(id).getAttribute('placeholder'); }); }
  var w = await website('2027-06-10', null);
  eq('Website: nothing saved: the boxes hold the computed semester', [boxes(w), gray(w)], [[false, 'Fall 2027 Rush', 'Fall 2027'], ['Fall 2027 Rush', 'Fall 2027', 'Theta Tau Fall 2027 Rush poster']]);
  w = await website('2027-06-10', saved({ rushTitle: 'Spring 2027 Rush' }));
  eq('Website: a semester that is over has made way for the next one', boxes(w), [false, 'Fall 2027 Rush', 'Fall 2027']);
  await w.click('btn-save');
  eq('Website: and Save keeps that', [w.db.get('site/rush/nextSemester'), w.db.get('site/rush/rushTitle'), w.db.get('site/rush/isOpen')], ['Fall 2027', 'Fall 2027 Rush', false]);
  w = await website('2027-06-10', saved({ isOpen: true }));
  eq('Website: a forgotten open rush shows as closed, as on the public page, and says so', [boxes(w), /That rush is over, so the public pages show rush as closed\.$/.test(w.text('site-source'))], [[false, 'Fall 2027 Rush', 'Fall 2027'], true]);
  w = await website('2027-01-20', saved({ isOpen: true }));
  eq('Website: an open rush that is on stays as it was saved', [boxes(w), /over/.test(w.text('site-source'))], [[true, 'Spring 2027 Rush', 'Spring 2027'], false]);
  w = await website('2027-02-02', saved({ isOpen: true }));
  eq('Website: also on its last evening, February 2, with the next one ready in the box', boxes(w), [true, 'Spring 2027 Rush', 'Fall 2027']);
  // Rush ends in the month it is held in: closing it must not announce the same rush again until the month is over.
  async function closing(day, rush) { var p = await website(day, rush); p.$('f-open').checked = false; p.$('f-closed').checked = true; p.$('f-closed').fire('change'); await P.settle(); return p; }
  w = await closing('2027-09-16', saved({ isOpen: true, rushTitle: 'Fall 2027 Rush', nextSemester: 'Fall 2027' }));
  eq('Website: rush closed in September: the box moves on to the spring, and the page says so', [boxes(w)[2], w.text('site-status')], ['Spring 2028', 'Next semester is now Spring 2028, because the Fall 2027 rush was open. Is that rush still to come? Then change it back. Press Save changes when it is right.']);
  await w.click('btn-save');
  eq('Website: ... saved, and the public pages say it the same day', [w.db.get('site/rush/isOpen'), w.db.get('site/rush/nextSemester'), await lines('2027-09-16', w.db.get('site/rush'))], [false, 'Spring 2028', closed('Spring 2028')]);
  w = await closing('2028-01-27', saved({ isOpen: true, rushTitle: 'Spring 2028 Rush', nextSemester: 'Spring 2028' })); eq('Website: the same in January', boxes(w)[2], 'Fall 2028');
  w = await closing('2027-08-20', saved({ isOpen: true, rushTitle: 'Fall 2027 Rush', nextSemester: 'Fall 2027' })); eq('Website: opened by mistake in August and closed again: the fall rush is still to come', [boxes(w)[2], w.text('site-status')], ['Fall 2027', '']);
  w = await closing('2027-10-01', saved({ isOpen: true, rushTitle: 'Fall 2027 Rush', nextSemester: 'Fall 2027' })); eq('Website: closed in October: the box had moved on already', [boxes(w)[2], w.text('site-status')], ['Spring 2028', '']);
  w = await closing('2027-09-20', saved({ isOpen: true, rushTitle: 'Rush Theta Tau', nextSemester: 'Fall 2027' })); eq('Website: a title without a semester: the box decides', boxes(w)[2], 'Spring 2028');
  async function flip(p, open) { p.$('f-open').checked = open; p.$('f-closed').checked = !open; p.$(open ? 'f-open' : 'f-closed').fire('change'); await P.settle(); }
  w = await closing('2027-09-02', saved({ isOpen: true, rushTitle: 'Fall 2027 Rush', nextSemester: 'Fall 2027' })); await flip(w, true);
  eq('Website: closed and opened again before saving: the box goes back too', [boxes(w), w.text('site-status')], [[true, 'Fall 2027 Rush', 'Fall 2027'], '']);
  await w.click('btn-save'); await flip(w, false); eq('Website: ... and the next time it is closed it moves on and says so again', [boxes(w)[2], /^Next semester is now Spring 2028/.test(w.text('site-status'))], ['Spring 2028', true]);
  w.$('f-next').value = 'next spring'; await flip(w, true); eq('Website: ... what was typed in the meantime stays', boxes(w)[2], 'next spring');
  w = await closing('2027-09-16', saved({ nextSemester: 'Fall 2027' })); eq('Website: rush was not open: the box stays', boxes(w)[2], 'Fall 2027');
  w = await closing('2027-09-16', saved({ isOpen: true, rushTitle: 'Fall 2027 Rush', nextSemester: 'late January' })); eq('Website: own words in the box stay', boxes(w)[2], 'late January');
  w = await website('2027-06-10', saved({ nextSemester: '' }));
  eq('Website: a box saved empty shows what the pages work out', boxes(w)[2], 'Fall 2027');
  function refused(p) { return [p.text('site-status'), p.db.get('site/rush/updatedAt') === '2026-12-01T12:00:00.000Z']; }
  w = await website('2027-06-10', saved()); w.$('f-open').checked = true; w.$('f-title').value = 'Spring 2027 Rush'; await w.click('btn-save');
  eq('Website: opening a rush that is over is refused, since nobody would see it', refused(w), ['The rush in the title is over. Change the title (for example "Fall 2027 Rush").', true]);
  w = await website('2027-06-10', saved()); w.$('f-next').value = 'Spring 2027'; await w.click('btn-save');
  eq('Website: so is a next semester that is over', refused(w), ['The next semester you typed has had its rush already. Change it to Fall 2027, or leave it empty.', true]);
  w = await website('2027-06-10', saved()); w.$('f-next').value = ''; await w.click('btn-save');
  eq('Website: an empty one is fine: the pages work it out', [w.text('site-status').slice(0, 6), w.db.get('site/rush/nextSemester')], ['Saved.', '']);
  w = await website('2027-06-10', saved()); w.$('f-open').checked = true; w.$('f-title').value = ''; await w.click('btn-save');
  eq('Website: an open rush needs a title, with today\'s semester as the example', w.text('site-status'), 'Give the open rush a title (for example "Fall 2027 Rush").');
  eq('Website: the button for the Fall 2026 cards is gone', [w.$('btn-load-static'), /Fall 2026/.test(read('portal/site-admin.html') + read('portal/js/site-admin.js'))], [null, false]);

  // Saved before the saved content is in: empty boxes would go over the whole rush page, with no way back.
  async function late(how) {
    var full = saved({ isOpen: true, interestFormUrl: 'https://forms.gle/example', heroAlt: '', events: [{ title: 'Info Night', detail: 'January 19', inviteOnly: false }] });
    var db = makeDb({ users: { AD: { name: 'Ada Example', role: 'admin' } }, site: { rush: full, rushPictures: { hero: JPG, events: { 0: JPG } } } }), me = { uid: 'AD', name: 'Ada Example', role: 'admin' };
    db[how] = function (kind, path) { return kind === 'once' && path === 'site/rushPictures'; };
    return P.open('site-admin', db, 'AD', { now: '2027-01-20T15:00:00Z', auth: { requireAdmin: function () { return Promise.resolve(me); } } });
  }
  function off(p) { return ['btn-save', 'btn-clear', 'btn-add-event', 'f-title', 'f-hero'].map(function (id) { return p.$(id).disabled; }); }
  var OFF = [true, true, true, true, true], ON = [false, false, false, false, false];
  w = await late('stalled'); var site = w.db.get('site');
  eq('Website: a slow connection: nothing can be typed, saved, cleared or added yet, and it says that it is loading', [off(w), w.text('site-status')], [OFF, 'Loading…']);
  await w.click('btn-save');
  eq('Website: ... a press on Save that gets through writes nothing', [w.db.get('site'), w.text('site-status')], [site, 'Still loading what is saved. Wait a moment.']);
  w.db.resume(); await P.settle();
  eq('Website: ... then the saved content is there, and everything works', [off(w), w.text('site-status'), boxes(w), w.all('.site-event').length], [ON, '', [true, 'Spring 2027 Rush', 'Spring 2027'], 1]);
  await w.click('btn-save'); var kept = w.db.get('site'); delete site.rush.updatedAt; delete kept.rush.updatedAt;
  eq('Website: ... and Save keeps it all, the pictures too', [kept, w.text('site-status').slice(0, 6)], [site, 'Saved.']);
  w = await late('fails'); site = w.db.get('site');
  eq('Website: what is saved cannot be read: everything stays off, no box shows a default as if it were saved, and it says what to do', [off(w), w.$('f-title').value, w.text('site-status')], [OFF, '', 'Could not load what is saved. Reload the page to try again.']);
  await w.click('btn-save'); eq('Website: ... and nothing can be written', [w.db.get('site'), w.text('site-status')], [site, 'Could not load what is saved. Reload the page to try again.']);

  // ── Gray examples in the officer forms ──
  async function marshal(term) {
    var p = await P.open('marshal', makeDb({ users: { AD: { name: 'Ada Example', role: 'admin' } }, directory: { AD: { name: 'Ada Example', status: 'active' } }, settings: { currentTerm: term } }), 'AD');
    return p.$('pc-label').value;
  }
  eq('Pledge dashboard: a new class is named after the semester that is running', [await marshal('S27'), await marshal('F28')], ['Spring 2027 PC', 'Fall 2028 PC']);
  eq('no gray example names a year', ['marshal', 'update', 'newsletters-admin', 'site-admin'].map(function (p) { return (read('portal/' + p + '.html').match(/placeholder="[^"]*\b20\d\d\b[^"]*"/g) || []).join(); }), ['', '', '', '']);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
