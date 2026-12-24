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

  /** A name's words: lower case, without accents and apostrophes (a phone types a curly one), Jr. or III. */
  function words(v) {
    v = String(v || ''); if (v.normalize) v = v.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    var w = v.toLowerCase().replace(/['\u2018\u2019]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
    while (w.length > 2 && /^(?:jr|sr|ii|iii|iv)$/.test(w[w.length - 1])) w.pop();
    return w;
  }
  /** Who is in the directory, as a function: { uid } for someone's name (uid '' when two have it, or when only the first letter and the last name are his), else null. */
  function people(dir) {
    var full = Object.create(null), near = Object.create(null), first = Object.create(null);
    Object.keys(dir || {}).forEach(function (u) {
      var w = words(dir[u] && dir[u].name), k = w.join(' '); if (!w.length) return;
      full[k] = k in full ? '' : u; first[w[0]] = true;
      if (w.length > 1) near[w[0].charAt(0) + ' ' + w[w.length - 1]] = true;
    });
    return function (t) {
      var w = words(t), k = w.join(' ');
      if (k && k in full) return { uid: full[k] };
      return w.length === 1 ? (w[0] in first ? { uid: '' } : null) : w.length < 5 && w.length && (w[0].charAt(0) + ' ' + w[w.length - 1]) in near ? { uid: '' } : null;
    };
  }
  /** Looks like a name when the directory cannot say: one to four words that start with a capital, no "!" at the end. */
  function nameLike(t) { return /^\S+(?: \S+){0,3}$/.test(t) && !/[!?]$/.test(t) && t.split(' ').every(function (w) { var c = w.replace(/^[^A-Za-z\u00C0-\u024F]+/, '').charAt(0); return c && c !== c.toLowerCase(); }); }
  function split(t) { return t.split(/\s*[,&\/]\s*(?:and\s+)?|\s+and\s+/i).filter(Boolean); }

  /** The winners and the reason in the lines under Brother of the Week: { names: [{ name, uid }], why }. The directory says what is a name. */
  function brothers(lines, dir) {
    var who = people(dir), names = [], why = [], i, k, t, hit, rest, parts, w;
    function add(n, x) { names.push({ name: n, uid: (x && x.uid) || '' }); }
    function lead(text) {   // the name a line starts with: "Ann Example - ran the cleanup"
      w = text.split(' ');
      for (k = Math.min(w.length, 5); k > 1; k--) { var n = w.slice(0, k).join(' ').replace(/[\s,;:.\-\u2013\u2014]+$/, ''), x = who(n); if (x) return { name: n, who: x, rest: w.slice(k).join(' ').replace(/^[\s,;:.\-\u2013\u2014]+/, '') }; }
      return null;
    }
    for (i = 0; i < lines.length; i++) {
      t = lines[i]; hit = who(t);
      if ((!hit || words(t).length === 1) && lines[i + 1] && words(t).length === 1 && words(lines[i + 1]).length < 3 && who(t + ' ' + lines[i + 1])) { t += ' ' + lines[++i]; hit = who(t); }   // "Ann" and "Example" on two lines
      if (hit) { add(t, hit); continue; }
      parts = split(t);
      if (parts.length > 1 && parts.some(who) && parts.every(function (p) { return who(p) || (/\s(?:and|&)\s/i.test(t) && nameLike(p)); })) { parts.forEach(function (p) { add(p, who(p)); }); continue; }
      for (rest = t; (hit = lead(rest)); rest = hit.rest.replace(/^(?:[&\/]|and\b)\s*/i, '')) add(hit.name, hit.who);
      if (rest) why.push(rest);
    }
    if (!names.length && lines.length) {   // nobody we know: the first line that looks like names, else the first line as it is
      for (k = 0, i = 0; i < lines.length; i++) if (split(lines[i]).every(nameLike)) { k = i; break; }
      (split(lines[k]).every(nameLike) ? split(lines[k]) : [lines[k]]).forEach(function (n) { add(n); });
      why = lines.filter(function (l, j) { return j !== k; });
    }
    return { names: names, why: why.join('\n') };
  }
  /** A chair is a job: shown as it was written, no photo. A line more is a second chair when it is one of the chairs, else the reason. */
  function chairs(lines) {
    var known = Object.create(null), names, why;
    function key(t) { return words(t).join(' ').replace(/ (?:chairs?|committee|directors?)$/, ''); }
    global.MinutesCore.SECTIONS.forEach(function (s) { if (!/^(?:other|cotw|botw)$/.test(s[0])) known[key(s[0])] = known[key(s[1])] = true; });
    names = lines.filter(function (l) { return key(l) in known; }); if (!names.length) names = lines.slice(0, 1);
    why = lines.filter(function (l) { return names.indexOf(l) === -1; });
    return { names: names.map(function (n) { return { name: n, uid: '' }; }), why: why.join('\n') };
  }
  function lines(m, key) { var M = global.MinutesCore; return M.str((m.sections || {})[key]).split('\n').map(function (l) { return l.replace(/^\s*(?:[-*\u2013\u2022\u25CF]\s*)?/, '').replace(/\s+/g, ' ').trim(); }).filter(Boolean); }

  /** The newest minutes that name a brother or a chair, or null when that chapter was too long ago. */
  function newest(all, today) {
    var M = global.MinutesCore, m = M.sorted(all).filter(function (x) { return M.isDay(x.date) && x.date <= today && (lines(x, 'botw').length || lines(x, 'cotw').length); })[0];
    return m && Math.round((new Date(today + 'T12:00:00') - new Date(m.date + 'T12:00:00')) / 86400000) <= WEEK_DAYS ? m : null;
  }
  /** { day, list: [{ label, names: [{ name, uid }], why }] } of those minutes. */
  function winners(m, dir) {
    var out = { day: m.date, list: [] };
    [['Brother', brothers(lines(m, 'botw'), dir)], ['Chair', chairs(lines(m, 'cotw'))]].forEach(function (x) {
      if (x[1].names.length) out.list.push({ label: x[0] + (x[1].names.length > 1 ? 's' : '') + ' of the Week', names: x[1].names, why: x[1].why });
    });
    return out;
  }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function renderWinners(m) {
    if (!m) return Promise.resolve();
    var ops = global.PortalOps, ask = lines(m, 'botw').length ? ops.loadDirectory() : Promise.resolve({});
    return ask.catch(function (err) { console.error('Winners:', err); return {}; }).then(function (dir) {
      var w = winners(m, dir), box = document.getElementById('week-list'), rows = []; box.textContent = '';
      w.list.forEach(function (x) {
        var part = el('div', 'week-winner'); part.appendChild(el('h3', 'week-label', x.label));
        x.names.forEach(function (n) { var row = el('div', 'week-person'); row.appendChild(el('strong', 'week-name', n.name)); part.appendChild(row); if (n.uid) rows.push({ el: row, uid: n.uid }); });
        if (x.why) part.appendChild(el('p', 'week-why', x.why));
        box.appendChild(part);
      });
      document.getElementById('week-day').textContent = 'From chapter on ' + global.MinutesCore.dayLabel(w.day);
      document.getElementById('week-card').classList.remove('hidden');
      return Promise.all(rows.map(function (r) {   // his profile photo, when he has one: without it the card is only words
        return ops.db.ref('memberPhotos/' + r.uid).once('value').then(function (s) {
          var v = s.val(); if (!v || !global.PortalPhotos.isPhotoData(v.data)) return;
          var img = el('img', 'week-photo'); img.alt = ''; img.src = v.data; r.el.appendChild(img);
        });
      }));
    }).catch(function (err) { console.error('Winners:', err); });
  }

  function render(profile) {
    if (!global.PortalAuth.canReadMinutes(profile)) return Promise.resolve();
    var ops = global.PortalOps, card = document.getElementById('next-card');
    return ops.loadSettings().then(function () {
      return ops.db.ref('minutes/' + ops.currentTerm()).orderByKey().limitToLast(MEETINGS).once('value');
    }).then(function (s) {
      var all = s.val() || {}, today = global.OpsCore.ymd(new Date()), n = next(all, today), M = global.MinutesCore;
      renderWinners(newest(all, today));   // on its own: the dates never wait for it
      if (!n.dates.length && !n.forms.length) return;
      document.getElementById('next-list').innerHTML = (n.dates.length ? M.datesHtml(n.dates) : '') + (n.forms.length ? '<h3>Forms due</h3>' + M.linksHtml(n.forms) : '');   // both escape what the minutes say
      document.getElementById('next-all').textContent = n.more ? 'See ' + n.more + ' more in the chapter minutes' : 'Read the chapter minutes';
      card.classList.remove('hidden');
    }).catch(function (err) { console.error('From the minutes:', err); });
  }

  global.PortalHomeNext = { next: next, newest: newest, winners: winners, render: render };
})(typeof window !== 'undefined' ? window : this);
