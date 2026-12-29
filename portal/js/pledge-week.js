/**
 * The Weekly form (pledge-week.html): a pledge ticks the brothers he had a coffee chat with and the events he went to in one week,
 * Monday to Sunday. Every week that is open can be picked and sent, as often as he likes; it stays open until an officer closes it on
 * the Pledge dashboard. ?week=<monday> opens that one. What is not sent yet is kept on this phone (KEEP), until it is sent or he signs
 * out (PortalAuth.signOut). Only what is different from the answers as they are stored is kept, and it is put on top of them when the
 * week is opened: so what was sent from another phone in the meantime is never written over.
 * Send reads all his weeks first and saves with a transaction, for the same reason.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, P = global.PledgeCore, esc = C.esc;
  var KEEP = 'pledge_week_', SLOW_MS = 10000;
  var me = null, d = null, weeks = [], week = null, box = null, was = null, sending = false;   // box: what is filled in, { chats, events, alumni, other, note, diet }; was: the same as it is stored
  var asks = false, tried = {};   // asks: a new week began, so the next Send says once which week it is for; tried: what this page tried to send last, by week: { at: sentAt, box }
  var TEXTS = { alumni: 'pw-alumni', other: 'pw-other', note: 'pw-note', diet: 'pw-diet' };
  var LONG = { alumni: 'Alumni', other: 'The other events', note: 'Anything we should know', diet: 'Dietary restrictions' };

  function $(id) { return document.getElementById(id); }
  function setStatus(msg, kind) { $('pw-status').textContent = msg || ''; $('pw-status').className = 'status-line' + (kind ? ' ' + kind : ''); }
  function today() { return C.ymd(new Date()); }
  function totals() { return P.totals({ cls: d.cls, forms: d.forms, answers: d.answers, directory: d.directory, settings: d.settings, today: today() }); }

  // ── Kept on this phone ──
  function key(w) { return KEEP + me.uid + '_' + d.classId + '_' + w.key; }
  function keep() { var m = diff(was, box); if (!m) return drop(week); try { global.localStorage.setItem(key(week), JSON.stringify(m)); } catch (e) {} }
  function kept(w) { try { return JSON.parse(global.localStorage.getItem(key(w))) || null; } catch (e) { return null; } }
  function drop(w) { try { global.localStorage.removeItem(key(w)); } catch (e) {} }

  function stored(w) {
    var a = d.answers[w.key] || {}, b = { chats: {}, events: {}, alumni: a.alumni || '', other: a.other || '', note: a.note || '', diet: totals().diet };
    ['chats', 'events'].forEach(function (k) { Object.keys(a[k] || {}).forEach(function (x) { b[k][x] = true; }); });
    return b;
  }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function plain(k, v) { return k === 'diet' ? P.food(v) : v.trim(); }   // None is the same as no answer
  /** What is different in b: { chats: { uid: ticked or not }, events, texts: { box: { was, now } } }, or null. */
  function diff(a, b) {
    var out = { chats: {}, events: {}, texts: {} }, any = false;
    ['chats', 'events'].forEach(function (k) { Object.keys(Object.assign({}, a[k], b[k])).forEach(function (x) { if (!a[k][x] !== !b[k][x]) { out[k][x] = !!b[k][x]; any = true; } }); });
    Object.keys(TEXTS).forEach(function (k) { if (plain(k, a[k]) !== plain(k, b[k])) { out.texts[k] = { was: a[k], now: b[k] }; any = true; } });
    return any ? out : null;
  }
  /** b with the changes m on top. A text that was changed here and is another one in b than it was then: both. */
  function put(b, m) {
    ['chats', 'events'].forEach(function (k) { Object.keys((m || {})[k] || {}).forEach(function (x) { if (m[k][x]) b[k][x] = true; else delete b[k][x]; }); });
    Object.keys((m || {}).texts || {}).forEach(function (k) {
      var t = m.texts[k], there = plain(k, b[k]);
      b[k] = !there || there === plain(k, t.was) ? t.now : both(k, there, t.now);
    });
    return b;
  }
  /** Two answers in one box: every line, and for the food every part, that is not there yet. Whole ones: Dana Smith is not Dana Smithson. */
  function both(k, there, here) {
    var cut = k === 'diet' ? /[,\n]/ : /\n/;
    function parts(v) { return v.split(cut).map(function (x) { return x.trim(); }).filter(Boolean); }
    var have = parts(there).map(function (x) { return x.toLowerCase(); });
    return [there].concat(parts(plain(k, here)).filter(function (x) { return have.indexOf(x.toLowerCase()) === -1; })).join(k === 'diet' ? ', ' : '\n');
  }
  /** The first box that holds more than the site takes, which two answers together can. */
  function tooLong() { return Object.keys(TEXTS).filter(function (k) { return box[k].trim().length > Number($(TEXTS[k]).getAttribute('maxlength')); })[0]; }

  // ── The lists ──
  function person(uid, sub) {
    var who = d.directory[uid] || {};
    return '<li data-name="' + esc(String(who.name || '').toLowerCase()) + '"><label><input type="checkbox" class="pw-chat" value="' + esc(uid) + '"' + (box.chats[uid] ? ' checked' : '') + '>' +
      '<span class="pick-main"><span>' + esc(who.name || uid) + '</span>' + (sub ? '<span class="pick-sub">' + esc(sub) + '</span>' : '') + '</span></label></li>';
  }
  /** Ticked for this week first, then exec, everybody else by name, and at the end whoever they met in another week. Alumni are typed in, not ticked. */
  function drawPeople() {
    var met = {}, exec = P.exec(d.directory, d.settings);
    Object.keys(d.answers).forEach(function (k) { if (k !== week.key) Object.keys((d.answers[k] || {}).chats || {}).forEach(function (u) { met[u] = true; }); });
    var all = Object.keys(d.directory).filter(function (u) { return u !== me.uid && ['pnm', 'pending', 'alumnus'].indexOf(d.directory[u].status) === -1 || box.chats[u]; });
    function rank(u) { return box.chats[u] ? 0 : met[u] ? 3 : exec.indexOf(u) !== -1 ? 1 : 2; }
    all.sort(function (a, b) { return rank(a) - rank(b) || String((d.directory[a] || {}).name).localeCompare(String((d.directory[b] || {}).name)); });
    $('pw-people').innerHTML = all.map(function (u) { return person(u, [exec.indexOf(u) !== -1 ? 'Exec' : '', met[u] ? 'Met before' : ''].filter(Boolean).join(', ')); }).join('') || '<li class="section-empty">No brothers to show.</li>';
    each('.pw-chat', function (c) { c.addEventListener('change', function () { tick('chats', this); }); });
    find();
  }
  function drawEvents() {
    var list = (d.forms[week.key] || {}).events || {}, keys = Object.keys(list).sort(function (a, b) { return String(list[a].date).localeCompare(String(list[b].date)) || String(list[a].title).localeCompare(String(list[b].title)); });
    $('pw-events').innerHTML = keys.map(function (k) {
      return '<li><label><input type="checkbox" class="pw-event" value="' + esc(k) + '"' + (box.events[k] ? ' checked' : '') + '><span class="pick-main"><span>' + esc(list[k].title) + '</span><span class="pick-sub">' + esc(P.say(list[k].date)) + '</span></span></label></li>';
    }).join('');
    $('pw-events').classList.toggle('hidden', !keys.length);
    $('pw-other-label').textContent = keys.length ? 'Others, one per line' : 'One per line';
    each('.pw-event', function (c) { c.addEventListener('change', function () { tick('events', this); }); });
  }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function tick(what, c) { if (c.checked) box[what][c.value] = true; else delete box[what][c.value]; changed(); }
  function count() { var n = Object.keys(box.chats).length; $('pw-count').textContent = n ? String(n) : ''; }
  function find() {
    var q = $('pw-search').value.trim().toLowerCase();
    each('#pw-people li', function (li) { li.classList.toggle('hidden', !!q && String(li.getAttribute('data-name')).indexOf(q) === -1); });
  }
  function changed() { count(); keep(); setStatus(''); }

  // ── The week ──
  /** Something for another week was filled in on this phone and never sent. */
  function waits(w) { var m = w.key !== week.key && kept(w); return !!m && !!diff(stored(w), put(stored(w), m)); }
  function drawWeeks() {
    $('pw-week').innerHTML = weeks.map(function (w) { return '<option value="' + w.key + '"' + (w.key === week.key ? ' selected' : '') + '>' + esc(P.span(w)) + (w.from <= today() && today() <= w.to ? ', this week' : '') + (d.answers[w.key] ? waits(w) ? ' (changes not sent)' : ' (sent)' : waits(w) ? ' (filled in, not sent)' : '') + '</option>'; }).join('');
    $('pw-week').value = week.key;
  }
  function drawTexts() { Object.keys(TEXTS).forEach(function (k) { if ($(TEXTS[k]).value !== box[k]) $(TEXTS[k]).value = box[k]; }); }
  function drawState() {
    var a = d.answers[week.key];
    $('pw-state').textContent = diff(was, box) ? 'You have changes here that are not sent yet.' : a ? 'Sent ' + P.say(a.sentAt) + '. You can change it and send it again.' : 'Not sent yet.';
    $('btn-send').textContent = a ? 'Send again' : 'Send';
  }
  /** m: what was changed here; without it what this phone has kept. */
  function open(w, m) {
    week = w; was = stored(w); box = put(stored(w), m || kept(w)); asks = false;
    if (!diff(was, box)) drop(w);   // it was sent after all, or taken back
    $('pw-search').value = '';
    drawWeeks(); drawPeople(); drawEvents(); count(); drawTexts(); drawState();
    setStatus('');
  }

  /** Weeks that began since the page was opened, over Sunday night. */
  function newer() { var last = weeks[0].key; return P.fillable(d.cls, d.forms, today()).filter(function (w) { return w.key > last; }); }
  function newWeek() {
    var now = newer();
    if (now.length) { weeks = now.concat(weeks); drawWeeks(); }
    return now.length > 0;
  }
  function readForms() { return global.PortalOps.db.ref('pledgeForms/' + d.classId).once('value').then(function (s) { d.forms = s.val() || {}; }, function () {}); }
  /** Back on the page. The new week opens by itself when nothing here is waiting to be sent. */
  function back() {
    var last = weeks[0].key;
    if (document.visibilityState !== 'visible' || sending || !newer().length) return;
    readForms().then(function () {
      if (sending || !newWeek()) return;
      if (diff(was, box)) { asks = true; setStatus('A new week has started. These answers are for ' + P.span(week) + '.'); }
      else if (week.key === last) open(weeks[0]);
    });
  }

  function stamp(a) { return String((a || {}).sentAt || ''); }
  function send() {
    if (sending) return;
    if (newWeek() || asks) { asks = false; readForms(); return setStatus('A new week has started. These answers are for ' + P.span(week) + '. Press again to send them.'); }
    var w = week, all = global.PortalOps.db.ref('pledgeWeeks/' + d.classId + '/' + me.uid), one = global.PortalOps.db.ref('pledgeWeeks/' + d.classId + '/' + me.uid + '/' + w.key);
    sending = true; $('btn-send').disabled = true; $('pw-week').disabled = true; setStatus('Sending\u2026'); keep();
    var slow = setTimeout(function () { setStatus('Not sent yet: no answer from the site. It is kept on this phone and goes out as soon as you are connected, as long as this page stays open.', 'error'); }, SLOW_MS);
    function go() {
      // All his weeks: the food answer of another week can be newer than the one on this page.
      return all.once('value').then(function (s) {
        var now = s.val() || {}, at = stamp(now[w.key]), mine = diff(was, box), last = tried[w.key], long, before, out;
        if (at !== stamp(d.answers[w.key]) && !(last && at === last.at)) {
          d.answers = now; open(w, mine); keep();
          return setStatus('This week was also sent from another phone or tab. Both are shown now. Check and send.', 'error');
        }
        // The connection dropped before the answer, and it had arrived: only what was changed since then is new.
        if (at !== stamp(d.answers[w.key])) mine = diff(last.box, box);
        d.answers = now; was = stored(w); box = put(stored(w), mine); drawTexts();
        long = tooLong();
        if (long) { keep(); drawState(); return setStatus(LONG[long] + ' is too long. Make it shorter and send again.', 'error'); }
        before = copy(box); out = P.answer(box, { exec: P.exec(d.directory, d.settings), chats: (now[w.key] || {}).chats, diet: was.diet });
        out.sentAt = new Date().toISOString(); tried[w.key] = { at: out.sentAt, box: before };
        return one.transaction(function (there) { return there && stamp(there) !== at ? undefined : out; }, undefined, false).then(function (r) {
          if (!r.committed) return go();   // sent from another phone in this very moment
          var same = !diff(before, box);
          d.answers[w.key] = out; was = stored(w);
          if (same) { drop(w); open(w); setStatus('Sent.', 'success'); return; }
          keep(); drawWeeks(); drawState(); setStatus('Sent. What you changed since is not sent yet: press Send again.');
        });
      });
    }
    go().catch(function (err) {
      var why = String((err && (err.code || err.message)) || '');
      if (/disconnect/i.test(why)) return setStatus('The connection dropped, so it may not be sent. Your answers are kept on this phone. Press Send again.', 'error');
      return global.PortalOps.db.ref('pledgeForms/' + d.classId + '/' + w.key + '/closed').once('value').then(function (s) { return s.val() === true; }, function () { return false; }).then(function (closed) {
        setStatus(closed ? 'This week is closed, so it was not sent. Ask the Marshal, Pledge Aunt or Pledge Uncle to open it again.' : 'It was not sent' + (/permission/i.test(why) ? ': the site refused it' : '') + '. Your answers are kept on this phone. Reload the page and try again.', 'error');
      });
    }).then(function () { clearTimeout(slow); sending = false; $('btn-send').disabled = false; $('pw-week').disabled = false; });
  }

  function no(text) { $('page-status').textContent = text; }
  function start(profile) {
    me = profile; global.PortalAuth.initNav(profile);
    if (!global.PortalAuth.isPledge(profile)) return no('The weekly form is for pledges. The answers are on the Pledge dashboard.');
    return global.PledgeDb.mine(me.uid).then(function (r) {
      var svc, asked = (/[?&]week=(\d{4}-\d\d-\d\d)(?:&|$)/.exec(global.location.search) || [])[1], first;
      d = r;
      if (!d.cls) return no('You are not in a pledge class yet. The Marshal, the Pledge Aunt or the Pledge Uncle puts you in it.');
      $('pw-class').textContent = d.cls.label || '';
      weeks = P.fillable(d.cls, d.forms, today()); first = P.weeks(d.cls)[0];
      if (!weeks.length) return no(first && today() < first.from ? 'The first weekly form opens on ' + P.say(first.from) + '.' : 'No week is open right now.');
      svc = C.serviceSummary(d.service, d.settings, { pnm: true, term: d.term });
      $('pw-service').textContent = 'Service hours: ' + svc.approvedHours + ' of ' + svc.hoursRequired + (svc.internalRequired ? ', ' + svc.internalHours + ' of ' + svc.internalRequired + ' internal' : '') + (svc.pendingHours ? ', ' + svc.pendingHours + ' waiting' : '') + '.';
      open(weeks.filter(function (w) { return w.key === asked; })[0] || weeks[0]);
      no(''); $('page-body').classList.remove('hidden');
      $('pw-week').addEventListener('change', function () { var v = this.value; open(weeks.filter(function (w) { return w.key === v; })[0]); });
      $('pw-search').addEventListener('input', find);
      Object.keys(TEXTS).forEach(function (k) { $(TEXTS[k]).addEventListener('input', function () { box[k] = this.value; changed(); }); });
      $('btn-send').addEventListener('click', send);
      document.addEventListener('visibilitychange', back);
    });
  }

  function init() {
    global.PortalAuth.requireAuth({ page: 'pledge-week', redirect: true }).then(function (profile) { if (profile) return start(profile); }).catch(function (err) {
      console.error('The weekly form could not be loaded', err); no('This page could not be loaded. Reload to try again.');
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
