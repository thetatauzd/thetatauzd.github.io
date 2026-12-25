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
  var me = null, settings = null, users = {}, quota = null, id = '', busy = false;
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

  function renderSent(list) {
    $('em-quota').textContent = quota === null ? '' : 'regent@ can send ' + more(quota) + ', chapter minutes included.';
    $('em-sent').innerHTML = list.length ? list.map(function (m) {
      var g = X.group(m.group), done = !m.left;
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(m.subject) + '</span><span class="stack-row-key"><span class="count-pill ' + (done ? 'good' : 'warn') + '">' +
        (done ? 'Sent to ' + m.sent : m.sent + ' of ' + (m.sent + m.left)) + '</span></span></div><div class="stack-row-meta"><span>' + esc(C.shortDate(m.at)) + '</span><span>' + esc(m.name) + '</span><span>' + esc(g ? g.label : '') + '</span>' +
        (m.failed ? '<span>' + m.failed + (m.failed === 1 ? ' address' : ' addresses') + ' did not work</span>' : '') + '</div>' +
        (done ? '' : '<p class="stack-row-note"><button type="button" class="btn secondary em-rest" data-id="' + esc(m.id) + '" data-left="' + m.left + '">Send to the other ' + m.left + '</button></p>') + '</li>';
    }).join('') : '<li class="section-empty">Nothing sent from here yet.</li>';
    $('em-sent').querySelectorAll('.em-rest').forEach(function (b) { b.addEventListener('click', function () { sendRest(this.getAttribute('data-id'), Number(this.getAttribute('data-left'))); }); });
  }
  /** Never fails: without the list a message can still be written. */
  function loadSent() {
    return Mail.messages().then(function (r) { quota = r.quota; renderSent(r.messages || []); }, function (err) {
      quota = null; $('em-sent').innerHTML = '';
      $('em-quota').textContent = err.code === 'bad-request' ? 'The regent@ script has to be updated before this page can send. The steps are in portal/apps-script/README.md, "After a change".' : 'Could not read what was sent: ' + err.message;
    });
  }

  // ── Sending ──

  /** One step at a time, with everything locked meanwhile. */
  function step(msg, work) {
    if (busy) return Promise.resolve();
    busy = true; lock(true); say(msg);
    return work().catch(function (err) { say(err.message || 'Something went wrong. Try again.', 'error'); }).then(function () { busy = false; lock(false); });
  }
  function lock(on) { $('em-form').disabled = on; ['btn-send', 'btn-test', 'btn-back'].forEach(function (b) { $(b).disabled = on; }); $('em-sent').querySelectorAll('.em-rest').forEach(function (b) { b.disabled = on; }); if (!on) sendLabel(); }
  function sendLabel() { var n = to($('em-group').value).length; $('btn-send').textContent = 'Send to ' + people(n); $('btn-send').disabled = !n || quota === 0; }

  function look() {
    var m = read(), bad = X.problems(m), n = to(m.group).length;
    if (X.group(m.group) && !n) bad.push('Nobody with an email address is in that group.');
    $('em-bad').innerHTML = bad.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); show('em-bad', bad.length > 0);
    if (bad.length) return;
    var mail = X.email(m, X.sender(me, settings));
    $('rv-to').textContent = 'To ' + X.group(m.group).to + ': ' + people(n) + ', one email each. Nobody sees who else got it.';
    var warn = X.warnings(m).map(function (w) { return 'It has ' + w + ' in it. Is that meant?'; });
    if (quota !== null && quota < n) warn.push(quota === 0 ? 'regent@ has no emails left today. Your text stays here on this device: send it tomorrow.' : 'regent@ can only send ' + more(quota) + '. The rest get it when you press Send to the others in the list under Sent, tomorrow or later.');
    $('rv-warn').innerHTML = warn.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); show('rv-warn', warn.length > 0);
    $('rv-subject').textContent = mail.subject; $('rv-mail').innerHTML = mail.html;
    $('rv-mail').querySelectorAll('a').forEach(function (a) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); });
    sendLabel(); show('em-form', false); show('review', true); say(''); $('review').scrollIntoView(); $('rv-head').focus({ preventScroll: true });
  }
  function back() { show('review', false); show('em-form', true); grow(); }

  function test() {
    return step('Sending you a test…', function () {
      return Mail.sendMessage(read(), true).then(function () { say('Sent to your own sign-in address only.', 'success'); return loadSent(); });
    });
  }

  /** Asks the script until everyone has it or it stops making headway. -> { sent, left, failed } */
  function sendAll(m) {
    var sent = 0;
    function go(round) {
      return Mail.sendMessage(m, false).then(function (r) {
        sent += r.sent || 0;
        if (r.left > 0 && r.sent > 0 && round < ROUNDS) { say('Sending: ' + sent + ' so far. Keep this page open.'); return go(round + 1); }
        return { sent: sent, left: r.left || 0, failed: r.failed || 0 };
      }, function (err) {
        if (sent && err.code === 'quota') return { sent: sent, left: 1, failed: 0 };   // the list says how many are left
        err.sent = sent; throw err;
      });
    }
    return go(1);
  }
  function result(r) {
    return (r.sent ? 'Sent to ' + people(r.sent) + '.' : r.left || r.failed ? 'Nothing more went out.' : 'Everyone already has it.') +
      (r.left ? ' The others did not get it yet: press Send to the others in the list below, tomorrow if regent@ has no emails left today.' : '') +
      (r.failed ? ' ' + r.failed + (r.failed === 1 ? ' address' : ' addresses') + ' did not work.' : '');
  }
  function done(r) { say(result(r), r.left || r.failed ? 'error' : 'success'); }

  function send() {
    var m = read(), g = X.group(m.group), n = to(m.group).length;
    if (!confirm('Send this to ' + people(n) + ' now (' + g.to + ')? It cannot be taken back.')) return Promise.resolve();
    return step('Sending. Keep this page open.', function () {
      return sendAll(m).then(function (r) {
        PortalOps.logChange(PortalOps.currentTerm(), 'email', m.id, 'Emailed "' + X.clean(m).subject + '" to ' + g.to + ' (' + r.sent + ')', me);
        clear(); back(); done(r);
        return loadSent();
      }, function (err) {
        if (err.code === 'changed') {   // the text was changed after part of it went out: from here on it is an email of its own
          id = newId(); keep();
          throw new Error(err.message + ' To finish that one, use the list below. To send this text to everyone as a new email, press Send again.');
        }
        // No answer is not a no. The id stays, so the same button goes on where it was.
        throw new Error(/^(?:network|bad-reply|busy)$/.test(err.code || '') || err.sent ? 'It is not known yet whether everyone got it: ' + err.message + ' Press Send again in a few minutes: nobody gets it twice.' : 'It did not go out: ' + err.message);
      }).catch(function (err) { return loadSent().then(function () { throw err; }); });
    });
  }
  function sendRest(which, left) {
    if (!confirm('Send it to the other ' + people(left) + ' now?')) return Promise.resolve();
    return step('Sending. Keep this page open.', function () {
      return sendAll({ id: which }).then(function (r) { done(r); return loadSent(); }, function (err) { return loadSent().then(function () { throw err; }); });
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
