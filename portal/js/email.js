/**
 * Email the chapter (members capability: exec). An officer writes a message, looks at it as it will arrive, and the regent@
 * script (js/regent-mail.js) sends it to everyone in the group, one email each. The script reads the addresses itself and
 * keeps who got what under the email's id, so pressing Send again never sends it twice. The id is made from the words
 * themselves: the same draft has the same id after a reload, and changed text is another email. The draft is kept on this
 * device only. Tests: scripts/email-page-tests.js.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, X = global.MessageCore, Mail = global.RegentMail, esc = C.esc;
  var ROUNDS = 5;                                             // the script stops after a few minutes and is asked again
  var me = null, settings = null, users = {}, busy = false;
  var seed = '';                                              // of the draft: how the id of every email written in it starts
  var quota = null, sentList = null, old = false;             // what the script said last: emails left today, what was sent, and whether it knows this page
  var asks = 0;
  var OLD = 'This page cannot send yet: the regent@ script has to be updated. Tell whoever looks after the website ("After a change" in portal/apps-script/README.md).';
  function $(x) { return document.getElementById(x); }
  function show(x, on) { $(x).classList.toggle('hidden', !on); }
  function say(msg, kind) { $('em-status').textContent = msg || ''; $('em-status').className = 'status-line minutes-save' + (kind ? ' ' + kind : ''); }
  function people(n) { return n + (n === 1 ? ' person' : ' people'); }
  function more(n) { return n + (n === 1 ? ' more email' : ' more emails') + ' today'; }
  function to(key) { return X.recipients(users, key, settings); }

  // ── The draft ──

  function draftKey() { return 'tt-email:' + me.uid; }
  function newSeed() { var s = ''; while (s.length < 12) s += Math.random().toString(36).slice(2); return s.slice(0, 12); }
  /** Other words or another group: practically always another id, so what the script knows about an id is about exactly this email. */
  function idOf(m) {
    var s = JSON.stringify(X.clean(m)), a = 5381, b = 7, i;
    for (i = 0; i < s.length; i++) { a = (a * 33) ^ s.charCodeAt(i); b = (b * 65599 + s.charCodeAt(i)) | 0; }
    return seed + [a, b].map(function (n) { return ('000000' + (n >>> 0).toString(36)).slice(-7); }).join('');
  }
  function read() { var m = { group: $('em-group').value, subject: $('em-subject').value, text: $('em-text').value, seed: seed }; m.id = idOf(m); return m; }
  function load(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
  function store(key, v) { try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch (e) { /* no room or not allowed: the text is still on the screen */ } }
  function keep() { store(draftKey(), read()); }
  /** All tabs share one kept draft: only typing may write over what another tab has kept. */
  function mine() { var k = load(draftKey()); return !k || k.id === read().id; }
  function fill(m) {
    seed = m.seed || newSeed(); $('em-group').value = X.group(m.group) ? m.group : ''; $('em-subject').value = m.subject || ''; $('em-text').value = m.text || ''; grow();
  }
  function clear() { if (mine()) store(draftKey(), null); fill({}); }

  // ── Emails whose sending nobody saw end, on this device ──

  function open() { var l = load(draftKey() + ':open'); return Array.isArray(l) ? l : []; }
  function isOpen(id) { return open().indexOf(id) !== -1; }
  function setOpen(id, on) { var l = open().filter(function (x) { return x !== id; }); if (on) l = l.slice(-9).concat(id); store(draftKey() + ':open', l.length ? l : null); }
  /** Once the list is back they get their line in the change log, and stay open while some people are still waiting. */
  function settle() { open().forEach(function (id) { var out = row(id); if (!out) return; log(out, out, { code: 'network' }); if (!out.left) setOpen(id, false); }); }
  /** The email this draft was before it was written over: its row, true when it is not known whether it went out, or null. */
  function earlier(id) {
    function ours(x) { return x !== id && x.indexOf(seed) === 0; }
    return sentList ? sentList.filter(function (m) { return ours(m.id); })[0] || null : open().some(ours) || null;
  }
  function grow() { var n = $('em-text'); if (n.scrollHeight) { n.style.height = 'auto'; n.style.height = n.scrollHeight + 2 + 'px'; } }

  // ── What was sent ──

  function row(which) { return sentList ? sentList.filter(function (m) { return m.id === which; })[0] || null : null; }
  function renderSent() {
    var list = sentList || [];
    $('em-quota').textContent = old ? OLD : quota === null ? '' : 'regent@ can send ' + more(quota) + ', chapter minutes included.';
    $('em-sent').innerHTML = list.length ? list.map(function (m) {
      var g = X.group(m.group), done = !m.left;
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(m.subject) + '</span><span class="stack-row-key"><span class="count-pill ' + (done ? 'good' : 'warn') + '">' +
        (done ? 'Sent to ' + m.sent : m.sent + ' of ' + (m.sent + m.left)) + '</span></span></div><div class="stack-row-meta"><span>' + esc(C.shortDate(new Date(m.at))) + '</span><span>' + esc(m.name) + '</span><span>' + esc(g ? g.label : '') + '</span>' +
        (m.failed ? '<span>' + m.failed + (m.failed === 1 ? ' address' : ' addresses') + ' did not work</span>' : '') + '</div>' +
        (done ? '' : '<p class="stack-row-note"><button type="button" class="btn secondary em-rest" data-id="' + esc(m.id) + '">Send to the other ' + m.left + '</button></p>') + '</li>';
    }).join('') : sentList ? '<li class="section-empty">Nothing sent from here yet.</li>' : '';
    $('em-sent').querySelectorAll('.em-rest').forEach(function (b) { b.disabled = busy; b.addEventListener('click', function () { sendRest(this.getAttribute('data-id')); }); });
  }
  /** Never fails: without the list a message can still be written. sentList is null when it could not be read. An answer that a later one has overtaken is dropped. */
  function loadSent() {
    var ask = ++asks;
    return Mail.messages().then(function (r) {
      if (ask !== asks) return;
      quota = r.quota; sentList = r.messages || []; old = false; renderSent();
      if (!busy) settle();   // busy: step() does it at the end
    }, function (err) {
      if (ask !== asks) return;
      quota = null; sentList = null; old = err.code === 'bad-request'; renderSent();
      if (!old) $('em-quota').textContent = 'Could not read what was sent: ' + err.message;
    }).then(notes);
  }

  // ── The last look ──

  /** What to know before sending, and whether the buttons work: read again whenever the number of emails left is. */
  function notes() {
    if ($('review').classList.contains('hidden')) return;
    var m = read(), n = to(m.group).length, out = row(m.id), first = earlier(m.id), warn = X.warnings(m).map(function (w) { return 'It has ' + w + ' in it. Is that meant?'; });
    if (old) warn.push(OLD);
    else if (out) warn.push(out.left ? 'Part of it already went out: ' + have(out) + ' Press Send to finish it: nobody gets it twice.' : 'This email already went out: ' + have(out) + ' For a new one, go back and write over it.');
    else if (!sentList && isOpen(m.id)) warn.push('It is not known whether this email already went out. Press Send to go on: nobody gets it twice.');
    else if (first) warn.push((first !== true ? 'The email you had here before already went out: ' + have(first) : 'It is not known whether the email you had here before went out.') + ' This one is a new email.');
    if (!old && !out && quota !== null && quota < n) warn.push(quota === 0 ? 'regent@ has no emails left today. Your text stays here on this device: reload this page tomorrow and send it then.' : 'regent@ can only send ' + more(quota) + '. The rest get it when you press Send to the others in the list under Sent, tomorrow or later.');
    $('rv-warn').innerHTML = warn.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); show('rv-warn', warn.length > 0);
    $('btn-send').textContent = out && out.left ? 'Send to the other ' + out.left : 'Send to ' + people(n);
    $('btn-send').disabled = busy || old || !n || (quota === 0 && !out); $('btn-test').disabled = busy || old; $('btn-back').disabled = busy;
  }
  function look() {
    var m = read(), bad = X.problems(m), n = to(m.group).length;
    if (X.group(m.group) && !n) bad.push('Nobody with an email address is in that group.');
    $('em-bad').innerHTML = bad.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); show('em-bad', bad.length > 0);
    if (bad.length) return Promise.resolve();
    var mail = X.email(m, X.sender(me, settings));
    $('rv-to').textContent = 'To ' + X.group(m.group).to + ': ' + people(n) + ', one email each. Nobody sees who else got it.';
    $('rv-subject').textContent = mail.subject; $('rv-mail').innerHTML = mail.html;
    $('rv-mail').querySelectorAll('a').forEach(function (a) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); });
    show('em-form', false); show('review', true); notes(); say(''); $('review').scrollIntoView(); $('rv-head').focus({ preventScroll: true });
    return loadSent();   // a page left open since yesterday has yesterday's number, and others send too
  }
  function back() { show('review', false); show('em-form', true); grow(); }

  // ── Sending ──

  /** One step at a time, with everything locked meanwhile. */
  function step(msg, work) {
    if (busy) return Promise.resolve();
    function lock(on) { busy = on; $('em-form').disabled = on; renderSent(); notes(); }
    lock(true); say(msg);
    return work().catch(function (err) { say(err.message || 'Something went wrong. Try again.', 'error'); }).then(function () { lock(false); settle(); });
  }
  function test() {
    return step('Sending you a test…', function () {
      return Mail.sendMessage(read(), true).then(function () { say('Sent to your own sign-in address only.', 'success'); return loadSent(); });
    });
  }

  /**
   * Asks the script until everyone has it or it stops making headway, then reads the list again. -> { err, sent: with this
   * press, at: { sent, left, failed }, how far it is, ours: a press on this device got it there, or may have }. at is null
   * when nobody has it, or when nobody can say.
   */
  function sendAll(m) {
    var sent = 0, at = null, again = isOpen(m.id);
    setOpen(m.id, true);
    function go(round) {
      return Mail.sendMessage(m, false).then(function (r) {
        sent += r.sent; at = { sent: r.reached, left: r.waiting, failed: r.failed };
        if (r.left > 0 && r.sent > 0 && round < ROUNDS) { say('Sending: ' + at.sent + ' of ' + (at.sent + at.left) + ' so far. Keep this page open.'); return go(round + 1); }
        return null;
      });
    }
    return go(1).catch(function (err) { return err; }).then(function (err) {
      return loadSent().then(function () {
        var code = err ? err.code || '' : '', told = !UNSURE.test(code);
        if (err) at = row(m.id) || at;
        // Over, unless this press (busy: it did nothing) or an earlier one may have got it further than anybody can say.
        if (!err || (told && sentList) || (!again && (told || code === 'busy'))) setOpen(m.id, false);
        return { err: err, sent: sent, at: at, ours: sent > 0 || again || (!told && code !== 'busy') };
      });
    });
  }
  var UNSURE = /^(?:network|bad-reply|busy|server-error)$/;   // it may have gone out, or still be going out
  function have(at) { return at.sent + ' of ' + (at.sent + at.left) + ' people have it.'; }
  /** One line for each step it got further, whoever writes it first: the key holds the email and how many have it. */
  function log(m, at, err) { PortalOps.logChange(PortalOps.currentTerm(), 'email', m.id, 'Emailed "' + X.clean(m).subject + '" to ' + (X.group(m.group) || { to: 'the chapter' }).to + ': ' + at.sent + ' of ' + (at.sent + at.left) + (err && at.left && UNSURE.test(err.code || '') ? ', maybe still going out' : ''), me, 'email-' + m.id + '-' + at.sent); }
  /** How far it is and what to do about the rest. */
  function tell(at, err) {
    if (!at.left) return say('Sent to ' + people(at.sent) + '.', 'success');
    var button = 'press Send to the other ' + at.left + ' under Sent', lost = err && UNSURE.test(err.code || '');
    say(have(at) + (lost ? ' It may still be going out: ' + err.message + ' Reload this page in a few minutes. If some are still missing then, press Send to the others under Sent: nobody gets it twice.'
      : (err ? ' Then it stopped: ' + err.message : '') + (at.failed ? ' Google refused ' + at.failed + (at.failed === 1 ? ' address.' : ' addresses.') : '') + ' For the rest, ' + (sentList ? '' : 'reload this page, then ') + button +
        (at.failed === at.left ? '. If Google keeps refusing, tell whoever looks after the website.' : ', tomorrow if regent@ has no emails left today.')), 'error');
  }

  function send() {
    var m = read(), n = to(m.group).length;
    if (!confirm(row(m.id) || (!sentList && isOpen(m.id)) ? 'Send this to everyone who does not have it yet?' : 'Send this to ' + people(n) + ' now (' + X.group(m.group).to + ')? It cannot be taken back.')) return Promise.resolve();
    return step('Sending. Keep this page open.', function () {
      return sendAll(m).then(function (r) {
        var err = r.err, own = mine();
        if (err && err.code === 'changed') {   // the script has other words under this id, which idOf() makes practically impossible: another id, never taken for sent
          seed = newSeed(); if (own) keep();
          throw new Error(err.message + ' To finish that one, use the list under Sent. To send this text to everyone as a new email, press Send again.');
        }
        if (r.at) {   // the script has it: the list goes on from here
          if (r.ours) log(m, r.at, err);
          clear(); back(); return tell(r.at, err);
        }
        // No answer is not a no. The words stay, and with them the id, so the same button goes on where it was.
        throw new Error(UNSURE.test(err.code || '') ? 'It is not known yet whether it went out: ' + err.message + ' Press Send again in a few minutes: nobody gets it twice.' : (sentList ? 'It did not go out: ' : 'Nothing went out this time: ') + err.message);
      });
    });
  }
  function sendRest(which) {
    var was = row(which);
    if (!was || !confirm('Send it to the other ' + people(was.left) + ' now?')) return Promise.resolve();
    return step('Sending. Keep this page open.', function () {
      return sendAll({ id: which }).then(function (r) {
        var on = r.at && (r.err ? r.at.sent > was.sent : r.sent > 0);
        if (on && r.ours) log(was, r.at, r.err);
        if (r.at && (on || !r.err)) return tell(r.at, r.err);
        throw new Error(UNSURE.test(r.err.code || '') ? 'It is not known yet how many more got it: ' + r.err.message + ' Look again in a few minutes: nobody gets it twice.' : 'Nothing more went out: ' + r.err.message);
      });
    });
  }

  function init() {
    PortalAuth.requirePerm(['members']).then(function (profile) {
      if (!profile) return null;
      me = profile; PortalAuth.initNav(profile);
      return Promise.all([PortalOps.loadSettings(), PortalOps.loadUsers()]).then(function (r) {
        settings = r[0]; users = r[1];
        $('em-group').innerHTML = '<option value="">Pick a group</option>' + X.GROUPS.map(function (g) { return '<option value="' + g.key + '">' + esc(g.label) + ': ' + to(g.key).length + '</option>'; }).join('');
        fill(load(draftKey()) || {});
        $('em-form').addEventListener('input', function (e) { keep(); if (e.target.id === 'em-text') grow(); });
        $('btn-look').addEventListener('click', look); $('btn-back').addEventListener('click', function () { back(); say(''); $('btn-look').focus(); });
        $('btn-clear').addEventListener('click', function () { var m = X.clean(read()); if (!(m.subject || m.text) || confirm('Clear what you wrote?')) { clear(); show('em-bad', false); say(''); if (open().length) loadSent(); } });
        $('btn-send').addEventListener('click', send); $('btn-test').addEventListener('click', test);
        global.addEventListener('beforeunload', function (e) { if (busy) { e.preventDefault(); e.returnValue = ''; } });
        show('page-status', false); show('page-body', true); grow();
        return loadSent();
      });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
