/**
 * Two cards on every brother's Home, from the chapter minutes of this semester (minutes/{term}): Coming up (the next dates
 * and the forms due soon) and the Brother and Chair of the Week. Nobody types anything for them: the Scribe publishes the
 * minutes, and that is all. Not for pledges, who cannot read the minutes. A card with nothing to say stays hidden, also when
 * the minutes cannot be read, so the rest of Home never waits for them or depends on them.
 */
(function (global) {
  'use strict';
  var MEETINGS = 4, DATES = 6, FORMS = 4;   // the newest minutes read (their keys are in the order they were started), and the most lines shown
  var WEEK_DAYS = 13;   // a winner shows until the next one is named, and never longer than this

  /** { dates, forms, more } to show today, all: minutes by key. */
  function next(all, today) {
    var M = global.MinutesCore, dates = M.comingUp(all, today), forms = M.dueSoon(all, today);
    return { dates: dates.slice(0, DATES), more: Math.max(0, dates.length - DATES) + Math.max(0, forms.length - FORMS), forms: forms.slice(0, FORMS).map(function (l) { return { label: l.label || l.url, url: l.url, due: 'due ' + M.dayLabel(l.due) }; }) };
  }

  /** "Ann Example": one to four words that start with a capital. "Ran the cleanup" is not a name. */
  function isName(t) { return /^\S+(?: \S+){0,3}$/.test(t) && t.split(' ').every(function (w) { var c = w.replace(/^[^A-Za-z\u00C0-\u024F]+/, '').charAt(0); return c && c !== c.toLowerCase(); }); }
  /**
   * The winners at the newest chapter that named any: { day, list: [{ label, names, more, photo }] }, null when there are none
   * or that chapter was too long ago. Two brothers can win: "Ann Example and Ben Sample", or a line each. Other lines say why.
   * A chair is a job, so it is shown as it was written and has no photo.
   */
  function winners(all, today) {
    var M = global.MinutesCore, m = M.sorted(all).filter(function (x) { var s = x.sections || {}; return M.isDay(x.date) && x.date <= today && (M.str(s.botw) || M.str(s.cotw)); })[0];
    if (!m || Math.round((new Date(today + 'T12:00:00') - new Date(m.date + 'T12:00:00')) / 86400000) > WEEK_DAYS) return null;
    function lines(key) { return M.str((m.sections || {})[key]).split('\n').map(function (l) { return l.replace(/^\s*(?:[-*\u2013\u2022\u25CF]\s*)?/, '').replace(/\s+/g, ' ').trim(); }).filter(Boolean); }
    var b = lines('botw'), c = lines('cotw'), names = [], why = [], list = [];
    b.forEach(function (l, i) {
      var parts = l.split(/\s*[,&\/]\s*(?:and )?|\s+and\s+/).filter(Boolean);
      if (parts.every(isName)) names = names.concat(parts); else if (!i) names.push(l); else why.push(l);
    });
    if (names.length) list.push({ label: names.length > 1 ? 'Brothers of the Week' : 'Brother of the Week', names: names, more: why.join('\n'), photo: true });
    if (c.length) list.push({ label: 'Chair of the Week', names: [c[0]], more: c.slice(1).join('\n'), photo: false });
    return list.length ? { day: m.date, list: list } : null;
  }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function renderWinners(w) {
    if (!w) return;
    var box = document.getElementById('week-list'), rows = []; box.textContent = '';
    w.list.forEach(function (x) {
      var part = el('div', 'week-winner'); part.appendChild(el('h3', 'week-label', x.label));
      x.names.forEach(function (n) { var row = el('div', 'week-person'); row.appendChild(el('strong', 'week-name', n)); part.appendChild(row); if (x.photo) rows.push({ el: row, name: n }); });
      if (x.more) part.appendChild(el('p', 'week-why', x.more));
      box.appendChild(part);
    });
    document.getElementById('week-day').textContent = 'From chapter on ' + global.MinutesCore.dayLabel(w.day);
    document.getElementById('week-card').classList.remove('hidden');
    if (rows.length) addPhotos(rows);
  }
  /** The profile photo of each, when exactly one brother has that name and he has one. Without it the card is only words. */
  function addPhotos(rows) {
    var ops = global.PortalOps;
    function plain(n) { return String(n || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
    return ops.loadDirectory().then(function (dir) {
      return Promise.all(rows.map(function (r) {
        var who = Object.keys(dir).filter(function (u) { return dir[u] && plain(dir[u].name) === plain(r.name); });
        return who.length !== 1 ? null : ops.db.ref('memberPhotos/' + who[0]).once('value').then(function (s) {
          var v = s.val(); if (!v || !global.PortalPhotos.isPhotoData(v.data)) return;
          var img = el('img', 'week-photo'); img.alt = ''; img.src = v.data; r.el.appendChild(img);
        });
      }));
    }).catch(function (err) { console.error('Winner photo:', err); });
  }

  function render(profile) {
    if (!global.PortalAuth.canReadMinutes(profile)) return Promise.resolve();
    var ops = global.PortalOps, card = document.getElementById('next-card');
    return ops.loadSettings().then(function () {
      return ops.db.ref('minutes/' + ops.currentTerm()).orderByKey().limitToLast(MEETINGS).once('value');
    }).then(function (s) {
      var all = s.val() || {}, today = global.OpsCore.ymd(new Date()), n = next(all, today), M = global.MinutesCore;
      renderWinners(winners(all, today));
      if (!n.dates.length && !n.forms.length) return;
      document.getElementById('next-list').innerHTML = (n.dates.length ? M.datesHtml(n.dates) : '') + (n.forms.length ? '<h3>Forms due</h3>' + M.linksHtml(n.forms) : '');   // both escape what the minutes say
      document.getElementById('next-all').textContent = n.more ? 'See ' + n.more + ' more in the chapter minutes' : 'Read the chapter minutes';
      card.classList.remove('hidden');
    }).catch(function (err) { console.error('From the minutes:', err); });
  }

  global.PortalHomeNext = { next: next, winners: winners, render: render };
})(typeof window !== 'undefined' ? window : this);
