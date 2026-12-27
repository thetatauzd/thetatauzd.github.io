/**
 * Two cards on every brother's Home, from the chapter minutes of this semester (minutes/{term}): Coming up (the next dates
 * and the forms due soon) and the Brother and Chair of the Week. Nobody types anything for them: the Scribe publishes the
 * minutes, and that is all. Not for pledges, who cannot read the minutes. A card with nothing to say stays hidden, also when
 * the minutes cannot be read, so the rest of Home never waits for them or depends on them.
 */
(function (global) {
  'use strict';
  var MEETINGS = 4, DATES = 6, FORMS = 4;   // the newest minutes read (their keys are in the order they were started), and the most lines shown
  var WEEK_DAYS = 13;   // the winners of a chapter show until newer minutes name a brother or a chair, and never longer than this

  /** { dates, forms, more } to show today, all: minutes by key. */
  function next(all, today) {
    var M = global.MinutesCore, dates = M.comingUp(all, today), forms = M.dueSoon(all, today);
    return { dates: dates.slice(0, DATES), more: Math.max(0, dates.length - DATES) + Math.max(0, forms.length - FORMS), forms: forms.slice(0, FORMS).map(function (l) { return { label: l.label || l.url, url: l.url, due: 'due ' + M.dayLabel(l.due) }; }) };
  }

  // Brother and Chair of the Week. The lines are shown as the Scribe wrote them, in that order: the page never decides who won or
  // why. The directory is only used to see that a line is nothing but full names, which gets those brothers their photo.

  /** A name to compare: lower case, without accents and apostrophes (a phone types a curly one), Jr. or III. */
  function plain(v) {
    v = String(v || ''); if (v.normalize) v = v.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    var w = v.toLowerCase().replace(/['\u2018\u2019]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
    while (w.length > 2 && /^(?:jr|sr|ii|iii|iv)$/.test(w[w.length - 1])) w.pop();
    return w.length > 1 ? w.join(' ') : '';
  }
  /** Full names to uid. Two people with one name: '', so no photo and never the wrong one. */
  function people(dir) {
    var out = Object.create(null);
    Object.keys(dir || {}).forEach(function (u) { var k = plain(dir[u] && dir[u].name); if (k) out[k] = k in out ? '' : u; });
    return out;
  }
  /** [{ text, uid }] when a line is nothing but full names from the directory ("Ann Example and Ben Sample"), else null. */
  function onlyNames(line, who) {
    var parts = plain(line) in who ? [line] : line.split(/\s*[,&\/+|]\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean);
    return parts.length && parts.every(function (p) { return plain(p) in who; }) ? parts.map(function (p) { return { text: p, uid: who[plain(p)] }; }) : null;
  }
  /** The lines of a part, without bullets and numbers in front, and without "TBD" or "None". */
  function lines(m, key) {
    return global.MinutesCore.str((m.sections || {})[key]).split('\n').map(function (l) { return l.replace(/^\s*(?:[-*\u2013\u2022\u25CF]\s*|\d{1,2}[.)]\s+)?/, '').replace(/\s+/g, ' ').trim(); })
      .filter(function (l) { return l && l.toLowerCase() !== l.toUpperCase() && !/^(?:n\/?a|tb[ad]|none|nobody|no one)(?: this week)?\.?$/i.test(l); });
  }
  /** { names, rows: [{ text, uid, big }] }: names is how many full names were found. Big: the names, or without any the first line and others that look like a title. */
  function part(list, who) {
    var rows = [], names = 0, i, two, cut, hit;
    list = list.slice();
    cut = list.length ? /^(.+?)(?:\s+[-\u2013\u2014]\s+|\s*:\s+|\s+(?=\())(.+)$/.exec(list[0]) : null;   // "Ann Example - ran the cleanup"
    if (cut && !onlyNames(list[0], who) && onlyNames(cut[1], who)) list.splice(0, 1, cut[1], cut[2]);
    for (i = 0; i < list.length; i++) {
      two = i + 1 < list.length && !onlyNames(list[i], who) && !onlyNames(list[i + 1], who) ? list[i] + ' ' + list[i + 1] : '';
      if (two && plain(two) in who) { hit = onlyNames(two, who); i++; } else hit = onlyNames(list[i], who);   // a name broken over two lines
      if (hit) { names += hit.length; hit.forEach(function (h) { rows.push({ text: h.text, uid: h.uid, big: true }); }); } else rows.push({ text: list[i], uid: '', big: false });
    }
    if (!names) rows.forEach(function (r, j) { r.big = r.text.length <= 60 && (!j || (!/[!?]$/.test(r.text) && r.text.split(' ').length < 5 && r.text.split(' ').every(function (w) { return /^(?:and|&|of|de|la|van|der)$/.test(w) || w.charAt(0) !== w.charAt(0).toLowerCase(); }))); });
    return { names: names, rows: rows };
  }

  /** The newest minutes that name a brother or a chair, or null when that chapter was too long ago. */
  function newest(all, today) {
    var M = global.MinutesCore, m = M.sorted(all).filter(function (x) { return M.isDay(x.date) && x.date <= today && (lines(x, 'botw').length || lines(x, 'cotw').length); })[0];
    return m && Math.round((new Date(today + 'T12:00:00') - new Date(m.date + 'T12:00:00')) / 86400000) <= WEEK_DAYS ? m : null;
  }
  /** { day, list: [{ label, rows }] } of those minutes. A chair is a job, so it is never looked up. */
  function winners(m, dir) {
    var b = part(lines(m, 'botw'), people(dir)), c = part(lines(m, 'cotw'), {});
    return { day: m.date, list: [{ label: b.names > 1 ? 'Brothers of the Week' : 'Brother of the Week', rows: b.rows }, { label: 'Chair of the Week', rows: c.rows }].filter(function (x) { return x.rows.length; }) };
  }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function renderWinners(m) {
    if (!m) return Promise.resolve();
    var ops = global.PortalOps, ask = lines(m, 'botw').length ? ops.loadDirectory() : Promise.resolve({});
    return ask.catch(function (err) { console.error('Winners:', err); return {}; }).then(function (dir) {
      var w = winners(m, dir), box = document.getElementById('week-list'), photos = []; box.textContent = '';
      w.list.forEach(function (x) {
        var div = el('div', 'week-winner'); div.appendChild(el('h3', 'week-label', x.label));
        x.rows.forEach(function (r) {
          if (!r.big) { div.appendChild(el('p', 'week-why', r.text)); return; }
          var row = el('div', 'week-person'); row.appendChild(el('strong', 'week-name', r.text)); div.appendChild(row);
          if (r.uid) photos.push({ el: row, uid: r.uid });
        });
        box.appendChild(div);
      });
      document.getElementById('week-day').textContent = 'From chapter on ' + global.MinutesCore.dayLabel(w.day);
      document.getElementById('week-card').classList.remove('hidden');
      return Promise.all(photos.map(function (r) {   // the profile photo, when he has one: without it the card is only words
        return ops.db.ref('memberPhotos/' + r.uid).once('value').then(function (s) {
          var v = s.val(); if (!v || !global.PortalPhotos.isPhotoData(v.data)) return;
          var img = el('img', 'week-photo'); img.alt = ''; img.src = v.data; r.el.appendChild(img);
        });
      }));
    });
  }
  function renderDates(all, today) {
    var M = global.MinutesCore, n = next(all, today);
    if (!n.dates.length && !n.forms.length) return;
    document.getElementById('next-list').innerHTML = (n.dates.length ? M.datesHtml(n.dates) : '') + (n.forms.length ? '<h3>Forms due</h3>' + M.linksHtml(n.forms) : '');   // both escape what the minutes say
    document.getElementById('next-all').textContent = 'See ' + n.more + ' more in the chapter minutes';
    document.getElementById('next-more').classList.toggle('hidden', !n.more);
    document.getElementById('next-card').classList.remove('hidden');
  }

  function render(profile) {
    if (!global.PortalAuth.canReadMinutes(profile)) return Promise.resolve();
    var ops = global.PortalOps;
    return ops.loadSettings().then(function () {
      return ops.db.ref('minutes/' + ops.currentTerm()).orderByKey().limitToLast(MEETINGS).once('value');
    }).then(function (s) {
      var all = s.val() || {}, today = global.OpsCore.ymd(new Date());
      renderDates(all, today);
      return renderWinners(newest(all, today));   // after the dates, so nothing here can keep them away
    }).catch(function (err) { console.error('From the minutes:', err); });
  }

  global.PortalHomeNext = { next: next, newest: newest, winners: winners, render: render };
})(typeof window !== 'undefined' ? window : this);
