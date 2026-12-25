/**
 * Email the chapter (members capability: exec). An officer writes a message, looks at it as it will arrive, and the regent@
 * script (js/regent-mail.js) sends it to everyone in the group, one email each. The script reads the addresses itself and
 * keeps who got what under the email's id, so pressing Send again never sends it twice. That is why the id stays with the
 * draft until the script has answered. The draft is kept on this device only. Tests: scripts/email-page-tests.js.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, X = global.MessageCore, Mail = global.RegentMail, esc = C.esc;
  var ROUNDS = 5;                                             // the script stops after a few minutes and is asked again
  var me = null, settings = null, users = {}, id = '', busy = false;
  var quota = null, sentList = null, old = false;             // what the script said last: emails left today, what was sent, and whether it knows this page
  var OLD = 'This page cannot send yet: the regent@ script has to be updated. Tell whoever looks after the website ("After a change" in portal/apps-script/README.md).';
  function $(x) { return document.getElementById(x); }
  function show(x, on) { $(x).classList.toggle('hidden', !on); }
  function say(msg, kind) { $('em-status').textContent = msg || ''; $('em-status').className = 'status-line minutes-save' + (kind ? ' ' + kind : ''); }
  function people(n) { return n + (n === 1 ? ' person' : ' people'); }
  function more(n) { return n + (n === 1 ? ' more email' : ' more emails') + ' today'; }
  function to(key) { return X.recipients(users, key, settings); }

  // ── The draft ──

  function draftKey() { return 'tt-email:' + me.uid; }
  function newId() { var s = ''; while (s.length < 20) s += Math.random().toString(36).slice(2); return s.slice(0, 20); }
  function read() { return { id: id, group: $('em-group').value, subject: $('em-subject').value, text: $('em-text').value }; }
  function keep() { try { localStorage.setItem(draftKey(), JSON.stringify(read())); } catch (e) { /* no room or not allowed: the text is still on the screen */ } }
  function fill(m) {
    id = m.id || newId(); $('em-group').value = X.group(m.group) ? m.group : ''; $('em-subject').value = m.subject || ''; $('em-text').value = m.text || ''; grow();
  }
  function clear() { fill({}); try { localStorage.removeItem(draftKey()); } catch (e) { /* nothing was kept */ } }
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
  /** Never fails: without the list a message can still be written. sentList is null when it could not be read. */
  function loadSent() {
    return Mail.messages().then(function (r) { quota = r.quota; sentList = r.messages || []; old = false; renderSent(); }, function (err) {
      quota = null; sentList = null; old = err.code === 'bad-request'; renderSent();
      if (!old) $('em-quota').textContent = 'Could not read what was sent: ' + err.message;
    }).then(notes);
  }

  // ── The last look ──

  /** What to know before sending, and whether the buttons work: read again whenever the number of emails left is. */
  function notes() {
    if ($('review').classList.contains('hidden')) return;
    var m = read(), n = to(m.group).length, warn = X.warnings(m).map(function (w) { return 'It has ' + w + ' in it. Is that meant?'; });
    if (old) warn.push(OLD);
    else if (quota !== null && quota < n) warn.push(quota === 0 ? 'regent@ has no emails left today. Your text stays here on this device: send it tomorrow.' : 'regent@ can only send ' + more(quota) + '. The rest get it when you press Send to the others in the list under Sent, tomorrow or later.');
    $('rv-warn').innerHTML = warn.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); show('rv-warn', warn.length > 0);
    $('btn-send').textContent = 'Send to ' + people(n); $('btn-send').disabled = busy || old || !n || quota === 0; $('btn-test').disabled = busy || old; $('btn-back').disabled = busy;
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
    return quota ? Promise.resolve() : loadSent();   // none left, or not known: a page left open since yesterday has to ask again
  }
  function back() { show('review', false); show('em-form', true); grow(); }

  // ── Sending ──

  /** One step at a time, with everything locked meanwhile. */
  function step(msg, work) {
    if (busy) return Promise.resolve();
    function lock(on) { busy = on; $('em-form').disabled = on; renderSent(); notes(); }
    lock(true); say(msg);
    return work().catch(function (err) { say(err.message || 'Something went wrong. Try again.', 'error'); }).then(function () { lock(false); });
  }
  function test() {
    return step('Sending you a test…', function () {
      return Mail.sendMessage(read(), true).then(function () { say('Sent to your own sign-in address only.', 'success'); return loadSent(); });
    });
  }

  /** Asks the script until everyone has it or it stops making headway. -> { sent, missing } of this press */
  function sendAll(m) {
    var sent = 0;
    function go(round) {
      return Mail.sendMessage(m, false).then(function (r) {
        sent += r.sent || 0;
        if (r.left > 0 && r.sent > 0 && round < ROUNDS) { say('Sending: ' + sent + ' so far. Keep this page open.'); return go(round + 1); }
        return { sent: sent, missing: (r.left || 0) + (r.failed || 0) };
      });
    }
    return go(1);
  }
  var UNSURE = /^(?:network|bad-reply|busy|server-error)$/;   // it may have gone out all the same
  function theRest(n) { return ' ' + n + ' did not get it yet: press Send to the other ' + n + ' in the list below, tomorrow if regent@ has no emails left today.'; }
  /** What the script's own list says about an email, once it has it; every press that got it further is in the change log. */
  function tell(m, before) {
    if (m.sent > before) PortalOps.logChange(PortalOps.currentTerm(), 'email', m.id, 'Emailed "' + m.subject + '" to ' + (X.group(m.group) || { to: 'the chapter' }).to + ': ' + m.sent + ' of ' + (m.sent + m.left), me);
    say(m.left ? 'It has reached ' + m.sent + ' of ' + (m.sent + m.left) + ' people.' + theRest(m.left) : 'Sent to ' + people(m.sent) + '.', m.left ? 'error' : 'success');
  }

  function send() {
    var m = read(), g = X.group(m.group), n = to(m.group).length;
    if (!confirm('Send this to ' + people(n) + ' now (' + g.to + ')? It cannot be taken back.')) return Promise.resolve();
    return step('Sending. Keep this page open.', function () {
      var had = row(m.id) ? row(m.id).sent : 0;
      return sendAll(m).then(function (r) { return { r: r }; }, function (err) { return { err: err }; }).then(function (x) {
        return loadSent().then(function () {
          var it = row(m.id), err = x.err;
          if (err && err.code === 'changed') {   // the text was changed after part of it went out: from here on it is an email of its own
            id = newId(); keep();
            throw new Error(err.message + ' To finish that one, use the list below. To send this text to everyone as a new email, press Send again.');
          }
          if (it) { clear(); back(); return tell(it, had); }   // the script has it: the list below goes on from here
          if (!err) { clear(); back(); return say(x.r.sent ? 'Sent to ' + people(x.r.sent) + '.' + (x.r.missing ? theRest(x.r.missing) : '') : 'Everyone already has it.', x.r.missing ? 'error' : 'success'); }
          // No answer is not a no. The id stays, so the same button goes on where it was.
          throw new Error(!sentList || UNSURE.test(err.code || '') ? 'It is not known yet whether it went out: ' + err.message + ' Press Send again in a few minutes: nobody gets it twice.' : 'It did not go out: ' + err.message);
        });
      });
    });
  }
  function sendRest(which) {
    var was = row(which);
    if (!was || !confirm('Send it to the other ' + people(was.left) + ' now?')) return Promise.resolve();
    return step('Sending. Keep this page open.', function () {
      return sendAll({ id: which }).then(function () { return null; }, function (err) { return err; }).then(function (err) {
        return loadSent().then(function () {
          var it = row(which);
          if (it && (!err || it.sent > was.sent)) return tell(it, was.sent);
          if (err) throw new Error((it && !UNSURE.test(err.code || '') ? 'Nothing more went out: ' + err.message : 'It is not known yet how many more got it: ' + err.message + ' Look again in a few minutes: nobody gets it twice.'));
          say('Done. The list could not be read again: reload the page to see it.');
        });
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
        var kept = null; try { kept = JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch (e) { kept = null; }
        fill(kept || {});
        $('em-form').addEventListener('input', function (e) { keep(); if (e.target.id === 'em-text') grow(); });
        $('btn-look').addEventListener('click', look); $('btn-back').addEventListener('click', function () { back(); say(''); $('btn-look').focus(); });
        $('btn-clear').addEventListener('click', function () { var m = X.clean(read()); if (!(m.subject || m.text) || confirm('Clear what you wrote?')) { clear(); show('em-bad', false); say(''); } });
        $('btn-send').addEventListener('click', send); $('btn-test').addEventListener('click', test);
        global.addEventListener('beforeunload', function (e) { if (busy) { e.preventDefault(); e.returnValue = ''; } });
        show('page-status', false); show('page-body', true); grow();
        return loadSent();
      });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
