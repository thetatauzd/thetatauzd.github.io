/**
 * Admin panel: approve registrations, set membership status, assign positions
 * (which grant permissions), edit roll numbers, delete accounts.
 * Reads the users node; writes go through PortalOps.saveUser so users/,
 * directory/ and the sign-up roster stay in step.
 */
(function(global) {
  'use strict';

  var db = firebase.database();
  var C = global.OpsCore;
  var settings = null;
  var users = {};
  var me = null;
  var treeMembers = null;   // familyTree/members, read once: each brother's pledge class comes from his tree member
  var classOf = {};         // uid -> pledge class (FamilyTreeCore.classByUid), rebuilt on every render
  var approveAs = {};       // uid -> the "Approve as" answer picked so far: any save redraws the list, and it must not go back

  var esc = C.esc;
  function $(id) { return document.getElementById(id); }

  /** The semester before the current one, '' when there is none. */
  function lastTerm() { return C.prevTerm(PortalOps.currentTerm()) || ''; }

  /**
   * The two answers to "when did they pledge" for somebody who becomes an active brother, as [value, label]: this
   * semester (still on pledge rules) or the last one (initiated late, on brother rules now). The value is
   * 'active:{term}', read back by pick.
   */
  function pledgedChoices(label) {
    var cur = PortalOps.currentTerm(), last = lastTerm();
    var out = [['active:' + cur, label + ', pledged ' + C.termName(cur)]];
    if (last) out.push(['active:' + last, label + ', pledged ' + C.termName(last) + ' (initiated late)']);
    return out;
  }
  /** What a status or "Approve as" choice stands for: { status, pledgedIn ('' when it names no semester) }. */
  function pick(value) { var v = String(value || '').split(':'); return { status: v[0], pledgedIn: v[1] || '' }; }

  function statusSelect(uid, status) {
    var list = C.sortByOrder(C.values(settings.statuses)).filter(function(s) { return s.key !== 'pending'; });
    // A stored status that is no longer defined stays visible (selected, labelled with its key) so saving does not change it by accident.
    var known = list.some(function(s) { return s.key === status; });
    return '<select class="status-select" data-uid="' + uid + '">' + (status && !known ? '<option value="' + esc(status) + '" selected>' + esc(status) + ' (not defined)</option>' : '') + list.map(function(s) {
      // A pledge is never just made active: the semester they pledged decides their dues and hours.
      if (status === 'pnm' && s.key === 'active') return pledgedChoices(s.label).map(function(c) { return '<option value="' + esc(c[0]) + '">' + esc(c[1]) + '</option>'; }).join('');
      return '<option value="' + esc(s.key) + '"' + (status === s.key ? ' selected' : '') + '>' + esc(s.label) + '</option>';
    }).join('') + '</select>';
  }

  /**
   * "Pledged in": the term a new brother pledged (OpsCore.pledgeRules: in that term he has the pledge service hours,
   * no brother dues and no roll-over). Shown for active, co-op and abroad brothers (each can carry demerits he should not
   * have) and for anyone who has one, so it can be cleared.
   * The choices are none, the current term and the last one (savePledged), plus a stored older term so it still shows.
   */
  function pledgedSelect(uid, u) {
    if (['active', 'coop', 'abroad'].indexOf(u.status) === -1 && !u.pledgedIn) return '';
    var terms = [PortalOps.currentTerm(), lastTerm()].filter(Boolean);
    if (u.pledgedIn && terms.indexOf(u.pledgedIn) === -1) terms.push(u.pledgedIn);
    return '<label class="pledged-in">Pledged in <select class="pledged-select" data-uid="' + uid + '">' +
      '<option value="">none</option>' + terms.map(function(t) {
        return '<option value="' + esc(t) + '"' + (u.pledgedIn === t ? ' selected' : '') + '>' + esc(C.termName(t)) + '</option>';
      }).join('') + '</select></label>';
  }

  function positionChips(positions) {
    var keys = Object.keys(positions || {}).filter(function(k) { return positions[k]; });
    var defs = keys.map(function(k) { return settings.positions[k] || { label: k, order: 999 }; });
    defs = C.sortByOrder(defs);
    return defs.map(function(d) { return '<span class="pos-chip">' + esc(d.label) + '</span>'; }).join('');
  }

  function accessCell(u) {
    var perms = Object.keys(u.perms || {}).filter(function(k) { return u.perms[k]; });
    var out = '';
    if (u.role === 'admin') out += '<span class="perm admin"' + (u.adminVia === 'position' ? ' title="Admin because of their position: removing the position removes it">admin (position)' : '>admin') + '</span>';
    perms.filter(function(p) { return p !== 'admin'; }).forEach(function(p) { out += '<span class="perm">' + esc(p) + '</span>'; });
    if (!out) out = '<span class="perm">member</span>';
    return out;
  }

  function memberRow(uid, u) {
    var tr = document.createElement('tr');
    tr.setAttribute('data-uid', uid);
    if (!C.isActiveStatus(u.status, settings)) tr.classList.add('row-muted');
    tr.innerHTML =
      '<td class="fold-keep"><a class="member-name" href="member?uid=' + encodeURIComponent(uid) + '" title="Open their full record">' + esc(u.name || '—') + '</a> <button type="button" class="btn-text rename-btn" data-uid="' + uid + '">rename</button>' +
        (classOf[uid] ? '<span class="member-class">' + esc(classOf[uid]) + ' class</span>' : '') + '<span class="member-email">' + esc(u.email || '') + '</span>' + PortalAuth.ROW_MORE + '</td>' +
      '<td data-label="Roll #"><input type="text" class="roll-input" data-uid="' + uid + '" value="' + esc(u.rollNumber || '') + '" placeholder="—"><span class="roll-saved hidden" data-for="' + uid + '">saved</span></td>' +
      '<td data-label="Status">' + statusSelect(uid, u.status || 'active') + pledgedSelect(uid, u) + '</td>' +
      '<td class="wide" data-label="Positions"><div class="pos-chips">' + positionChips(u.positions) + '<button type="button" class="pos-edit" data-uid="' + uid + '">' + (Object.keys(u.positions || {}).length ? 'Edit' : '+ Add') + '</button></div></td>' +
      '<td class="access-cell wide" data-label="Access">' + accessCell(u) + '</td>' +
      '<td class="wide"><button type="button" class="btn-delete-user" data-uid="' + uid + '" data-name="' + esc(u.name || u.email || uid) + '">Delete</button></td>';
    return tr;
  }

  function pendingRow(uid, u) {
    var tr = document.createElement('tr');
    var ask = C.signupRequest(u);
    // Somebody who asks to be a brother has no answer chosen: only an officer knows when they pledged.
    var chosen = Object.prototype.hasOwnProperty.call(approveAs, uid) ? approveAs[uid] : (ask.status === 'active' ? '' : ask.status);
    function opt(v, label) { return '<option value="' + esc(v) + '"' + (chosen === v ? ' selected' : '') + '>' + esc(label) + '</option>'; }
    tr.innerHTML =
      '<td class="wide"><strong>' + esc(u.name || '—') + '</strong><div class="asked-for">Asked for: ' + esc(ask.label) + '</div></td><td class="wide" data-label="Email">' + esc(u.email || '—') + '</td>' +
      '<td data-label="Roll #"><input type="text" class="roll-input" data-uid="' + uid + '" value="' + esc(u.rollNumber || '') + '" placeholder="—"><span class="roll-saved hidden" data-for="' + uid + '">saved</span></td>' +
      '<td class="wide" data-label="Approve as"><select class="approve-as" data-uid="' + uid + '">' + opt('', 'Choose…') + opt('active', 'Brother, pledged before ' + C.termName(PortalOps.currentTerm())) +
        pledgedChoices('New brother').map(function(c) { return opt(c[0], c[1]); }).join('') + opt('pnm', 'Pledge') + opt('alumnus', 'Alumnus') + '</select></td>' +
      '<td class="wide"><button type="button" class="btn btn-primary btn-small btn-approve" data-uid="' + uid + '" style="margin:0 0.25rem 0 0;">Approve</button>' +
      '<button type="button" class="btn-delete-user" data-uid="' + uid + '" data-name="' + esc(u.name || u.email || uid) + '">Delete</button></td>';
    return tr;
  }

  // Filter values: '' (everyone), 'positions' (officers, chairs and directors, across groups) or a group key from OpsCore.groupMembers.
  // cls: his pledge class (or ''), so a search for "beta lambda" lists that class.
  function matchesFilter(u, q, f, cls) {
    var hay = ((u.name || '') + ' ' + (u.rollNumber || '') + ' ' + Object.keys(u.positions || {}).join(' ') + ' ' + (u.email || '') + ' ' + (cls || '')).toLowerCase();
    if (q && hay.indexOf(q) === -1) return false;
    var hasPos = Object.keys(u.positions || {}).some(function(k) { return u.positions[k]; });
    if (f === 'positions') return hasPos || u.role === 'admin';
    return true;
  }

  function groupRow(label, count) {
    var tr = document.createElement('tr');
    tr.className = 'group-row';
    tr.innerHTML = '<th colspan="6">' + esc(label) + ' <span class="count-pill">' + count + '</span></th>';
    return tr;
  }

  /**
   * uid -> pledge class, matched to the Family Tree by roll number with the Family Tree card's rule
   * (FamilyTreeCore.classByUid). A record from before statuses (role 'pending', no status) counts as pending, so it
   * never matches. Nothing until the tree has been read.
   */
  function pledgeClasses() {
    if (!treeMembers || !global.FamilyTreeCore) return {};
    var dir = {};
    Object.keys(users).forEach(function(uid) {
      var u = users[uid];
      if (u && typeof u === 'object') dir[uid] = { name: u.name, rollNumber: u.rollNumber, status: u.status || (u.role === 'pending' ? 'pending' : 'active') };
    });
    return global.FamilyTreeCore.classByUid(treeMembers, dir);
  }

  function render() {
    var pendingBody = $('tbody-pending'), memBody = $('tbody-members');
    var open = PortalAuth.openRows(memBody);   // phones: a row opened with Edit stays open when the list redraws
    pendingBody.innerHTML = ''; memBody.innerHTML = '';
    var q = ($('member-search').value || '').trim().toLowerCase();
    var f = $('member-filter').value;
    // String(): a pending record is written by the person signing up, and his name may not be text.
    var uids = Object.keys(users).sort(function(a, b) {
      return String(users[a].name || '').toLowerCase().localeCompare(String(users[b].name || '').toLowerCase());
    });
    var pending = 0, members = 0;
    classOf = pledgeClasses();
    uids.forEach(function(uid) {
      var u = users[uid] || {};
      var st = u.status || (u.role === 'pending' ? 'pending' : 'active');
      if (st === 'pending') { pending++; pendingBody.appendChild(pendingRow(uid, u)); }
    });
    var groups = C.groupMembers(users);
    // 'Show: Other' is offered only while some member has a status outside the known groups.
    var fsel = $('member-filter'), hasOther = groups.some(function(g) { return g.key === 'other'; }), otherOpt = fsel.querySelector('option[value="other"]');
    if (hasOther && !otherOpt) { otherOpt = document.createElement('option'); otherOpt.value = 'other'; otherOpt.textContent = 'Show: Other'; fsel.insertBefore(otherOpt, fsel.querySelector('option[value="positions"]')); }
    else if (!hasOther && otherOpt) { if (fsel.value === 'other') { fsel.value = ''; f = ''; } fsel.removeChild(otherOpt); }
    groups.forEach(function(g) {
      if (f && f !== 'positions' && f !== g.key) return;
      var shown = g.uids.filter(function(uid) { return matchesFilter(users[uid] || {}, q, f, classOf[uid]); });
      if (!shown.length) return;
      memBody.appendChild(groupRow(g.label, shown.length));
      shown.forEach(function(uid) { memBody.appendChild(memberRow(uid, users[uid] || {})); });
      members += shown.length;
    });
    $('count-pending').textContent = pending;
    $('count-members').textContent = members;
    $('card-pending').classList.toggle('hidden', pending === 0);
    PortalAuth.openRows(memBody, open);
    if (members === 0) memBody.innerHTML = '<tr><td colspan="6" class="section-empty">No one matches.</td></tr>';
    wire();
  }

  // ── Who pledged when ──

  /** What somebody owes this semester with this status and this "Pledged in", in one sentence (the rules are OpsCore's). */
  function owesText(status, pledgedIn) {
    var cur = PortalOps.currentTerm(), e = { status: status, pledgedIn: pledgedIn };
    if (C.pledgeRules(e, cur)) return 'This semester they have the pledge service hours, no brother dues and no PD hours. They start ' + C.termName(C.nextTerm(cur)) + ' at 0 demerits.';
    var owe = [C.paysDues(e, cur, settings) && 'brother dues', C.owesHours(e, cur, settings) && 'the full service hours', C.owesPd(e, cur, settings) && 'PD hours'].filter(Boolean);
    return owe.length ? 'They are on brother rules this semester: ' + owe.join(', ').replace(/, ([^,]*)$/, ' and $1') + '.' : 'They owe no dues or hours while they are ' + C.statusLabel(status, settings) + '.';
  }

  /**
   * Said when somebody owes brother dues from now on, in the middle of a semester: Charge dues to all active left them out
   * when it was pressed, and pressing it again would move everybody's due date. Off pledge rules they always owe them; back from Co-op it depends.
   * Before this semester's dues are charged there is nothing to do: Charge dues to all active takes them along.
   */
  function duesText(u, status, pledgedIn) {
    var cur = PortalOps.currentTerm();
    if (!C.paysDues({ status: status, pledgedIn: pledgedIn }, cur, settings)) return '';
    if (!C.pledgeRules(u, cur) && C.paysDues(u, cur, settings)) return '';
    return '\nIf the dues of ' + C.termName(cur) + ' have been charged already' + (C.pledgeRules(u, cur) ? '' : ' and they owe them') + ', charge theirs on the Treasurer page, under Charge people you pick. If not, Charge dues to all active includes them.';
  }

  function valueOf(path) { return db.ref(path).once('value').then(function(s) { return s.val(); }); }

  /**
   * Saves a patch that says which semester somebody pledged in. The last semester: what its end wrote for them (a
   * roll-over, the list of pledges) is put right in the same update (OpsCore.pledgedLastTerm), read now, so they start
   * at 0 however late this is said. This semester for somebody the last one has as a pledge is the easy mistake, so it is
   * said. The last semester taken away again: it stops counting them as a pledge, but a roll-over set to 0 stays 0, since
   * nobody knows here whether it was right (OpsCore.pledgedLastTermBack). question(change): the text to confirm, given the
   * sentences about all that ('' for none), or '' to ask nothing. A page left open since before the new semester names the
   * wrong semesters: refused (PortalOps.requireSameTerm), asked again after the question, which can stay open as long.
   * Resolves true, or false when the officer said no.
   */
  function savePledged(uid, patch, question) {
    var cur = PortalOps.currentTerm(), last = lastTerm(), late = !!last && patch.pledgedIn === last, u0 = users[uid] || {};
    var back = !!last && !late && u0.pledgedIn === last && u0.status !== 'pending';
    return PortalOps.requireSameTerm(cur).then(function() {
      return Promise.all([last && (patch.pledgedIn || back) ? valueOf('terms/' + last) : null, late || back ? valueOf('rollover/' + cur + '/' + uid) : null, late ? valueOf('adjustments/' + cur + '/' + uid) : null]);
    }).then(function(r) {
      var more = late ? C.pledgedLastTerm({ uid: uid, current: cur, termRec: r[0], rollover: r[1], adjustments: r[2], me: me, now: new Date().toISOString() }) : { writes: {}, carried: 0, listed: false };
      var undo = back ? C.pledgedLastTermBack({ uid: uid, current: cur, termRec: r[0], rollover: r[1] }) : { writes: {}, was: null };
      if (patch.pledgedIn) undo.writes = {};   // moved to this semester: they may have been a pledge in both
      Object.assign(more.writes, undo.writes);
      var change = (more.carried ? '\nThey carried ' + more.carried + (more.carried === 1 ? ' demerit' : ' demerits') + ' into ' + C.termName(cur) + '. That is set to 0.' : '') +
        (more.credited ? '\nThey also have adjustments of ' + more.credited + ' this semester. Check their total on the Demerits page afterwards.' : '') +
        (more.listed ? '\n' + C.termName(last) + ' then counts them as a pledge.' : '') +
        (Object.keys(undo.writes).length ? '\n' + C.termName(last) + ' then no longer counts them as a pledge.' : '') +
        (undo.was !== null ? '\nTheir roll-over was set to 0 for it (it was ' + undo.was + ') and stays 0. Change it on the Demerits page.' : '') +
        (patch.pledgedIn === cur && C.pnmInTerm(r[0], uid, null) ? '\nThey were a pledge in ' + C.termName(last) + ' already. If they pledged then, press Cancel and choose ' + C.termName(last) + '.' : '');
      var ask = question(change, more);
      if (ask && !confirm(ask)) return false;
      return PortalOps.requireSameTerm(cur).then(function() { return PortalOps.saveUser(uid, patch, me, more.writes); }).then(function() {
        if (more.carried) PortalOps.logChange(cur, 'rollover', uid, 'Roll-over for ' + (u0.name || uid) + ' changed ' + more.carried + ' → 0: pledged in ' + C.termName(last), me);
        return true;
      });
    });
  }

  // ── Row actions ──

  function flash(uid) {
    var flag = document.querySelector('.roll-saved[data-for="' + uid + '"]');
    if (flag) { flag.classList.remove('hidden'); setTimeout(function() { flag.classList.add('hidden'); }, 1500); }
  }

  function wire() {
    document.querySelectorAll('.roll-input').forEach(function(input) {
      var uid = input.getAttribute('data-uid');
      var original = input.value;
      function save() {
        var val = C.rollKey(input.value) || input.value.trim();
        if (val === original) return;
        PortalOps.saveUser(uid, { rollNumber: val }, me).then(function() { original = val; input.value = val; flash(uid); })
          .catch(function(err) { input.value = original; alert(err.message || 'Failed to save roll number.'); });
      }
      input.addEventListener('blur', save);
      input.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    });

    document.querySelectorAll('.rename-btn').forEach(function(b) {
      b.addEventListener('click', function() {
        var uid = this.getAttribute('data-uid'), v = prompt('Full name, as it should appear everywhere:', (users[uid] || {}).name || '');
        if (!v || !v.trim()) return;
        PortalOps.saveUser(uid, { name: v.trim() }, me).catch(function(err) { alert(err.message || 'Failed to rename.'); });
      });
    });

    document.querySelectorAll('.status-select').forEach(function(sel) {
      sel.addEventListener('change', function() {
        var uid = this.getAttribute('data-uid'), p = pick(this.value), st = p.status, el = this;
        var def = settings.statuses[st] || {};
        var u0 = users[uid] || {}, label = def.label || st, who = u0.name || 'this person';
        // Takes effect from the next roll call: earlier attendance stays as it was recorded.
        var patch = { status: st, statusEffective: C.ymd(new Date()) };
        function back() { el.value = u0.status || 'active'; }
        function failed(err) { back(); alert(err.message || 'Failed to update status.'); }
        if (p.pledgedIn) {   // a pledge made active: with the semester they pledged, which decides their dues and hours
          patch.pledgedIn = p.pledgedIn;
          var chosen = pledgedChoices(label).filter(function(c) { return c[0] === el.value; })[0];
          return savePledged(uid, patch, function(change) {
            return 'Change ' + who + ' to ' + (chosen ? chosen[1] : label) + '?\n' + (def.countsAsActive ? 'On roll call' : 'NOT on roll call') + ', ' + (def.votes ? 'votes' : 'cannot vote') + '. Takes effect at the next roll call.\n' +
              owesText(st, p.pledgedIn) + duesText(u0, st, p.pledgedIn) + change;
          }).then(function(saved) { if (!saved) back(); }).catch(failed);
        }
        if (!confirm('Change ' + who + ' to ' + label + '?\n' + (def.countsAsActive ? 'On roll call' : 'NOT on roll call') + ', ' + (def.chargedDues ? 'charged dues' : 'no dues') + ', ' + (def.votes ? 'votes' : 'cannot vote') + '. Takes effect at the next roll call.' + duesText(u0, st, u0.pledgedIn) +
          // OpsCore.pledgedInAfter: a pledge who becomes a brother away from the chapter has a pledge semester too.
          (u0.status === 'pnm' && ['coop', 'abroad'].indexOf(st) !== -1 ? '\nThey are saved as pledged in ' + C.termName(PortalOps.currentTerm()) + '. If they pledged before that, change Pledged in afterwards.' : ''))) return back();
        if (['coop', 'abroad'].indexOf(st) !== -1) patch.inactiveSince = patch.statusEffective;
        this.title = label + ': ' + (def.countsAsActive ? 'on roll call' : 'not on roll call') + ', ' + (def.chargedDues ? 'charged dues' : 'no dues') + ', ' + (def.votes ? 'votes' : 'does not vote');
        PortalOps.saveUser(uid, patch, me).catch(failed);
      });
    });

    document.querySelectorAll('.pledged-select').forEach(function(sel) {
      sel.addEventListener('change', function() {
        var uid = this.getAttribute('data-uid'), u0 = users[uid] || {}, t = this.value, who = u0.name || 'this person', st = u0.status || 'active';
        savePledged(uid, { pledgedIn: t || null }, function(change) {
          return (t ? 'Save that ' + who + ' pledged in ' + C.termName(t) + '?\n' : 'Take the pledge semester away from ' + who + '?\n') + owesText(st, t) + duesText(u0, st, t) + change;
        }).then(function(saved) { if (!saved) sel.value = u0.pledgedIn || ''; })
          .catch(function(err) { sel.value = u0.pledgedIn || ''; alert(err.message || 'Failed to save the pledge semester.'); });
      });
    });

    document.querySelectorAll('.pos-edit').forEach(function(btn) {
      btn.addEventListener('click', function(e) { e.stopPropagation(); openPositions(this.getAttribute('data-uid'), this); });
    });

    document.querySelectorAll('.approve-as').forEach(function(sel) {
      sel.addEventListener('change', function() { approveAs[this.getAttribute('data-uid')] = this.value; });
    });

    document.querySelectorAll('.btn-approve').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var uid = this.getAttribute('data-uid'), who = (users[uid] || {}).name || 'this person';
        var sel = document.querySelector('.approve-as[data-uid="' + uid + '"]'), p = pick(sel.value);
        if (!p.status) { alert('Choose an answer for ' + who + ' under Approve as first.'); sel.focus(); return; }
        btn.disabled = true;
        // An account that was deleted and signs up again still has its roll-over: only then there is something to confirm.
        savePledged(uid, { status: p.status, requestedStatus: null, pledgedIn: p.pledgedIn || null }, function(change, more) { return more.carried ? 'Approve ' + who + '?' + change : ''; })
          .then(function(saved) { if (saved) delete approveAs[uid]; else btn.disabled = false; })
          .catch(function(err) { btn.disabled = false; alert(err.message || 'Failed to approve.'); });
      });
    });

    document.querySelectorAll('.btn-delete-user').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var uid = this.getAttribute('data-uid');
        var name = this.getAttribute('data-name'), gone = {};
        gone[uid] = null;
        var refused = (users[uid] || {}).role === 'admin' ? C.lastAdminRefusal(users, gone) : null;   // saveUser checks every other save
        if (refused) return alert(refused);
        if ((users[uid] || {}).role === 'pending') return deleteAccount(uid, name);   // a sign-up nobody approved: not on the Treasurer page either
        // Only people with an account are on the Treasurer page: what a deleted one owes could not be settled any more, and every Start would carry it on.
        var term = PortalOps.currentTerm();
        btn.disabled = true;
        PortalOps.requireSameTerm(term).then(function() { return valueOf('ledger/' + term + '/' + uid); }).then(function(ledger) {
          var owes = C.ledgerSummary(ledger, PortalOps.termSettings(settings, term)).balance;
          if (owes > 0) alert('"' + name + '" still owes ' + C.money(owes) + ' this semester. Record the payment or waive it on the Treasurer page first, then delete the account.');
          else deleteAccount(uid, name);
        }, function(err) {
          alert(err.started ? err.message : 'It could not be checked whether "' + name + '" still owes money, so nothing was deleted. Check your connection and try again.');
        }).then(function() { btn.disabled = false; });
      });
    });
  }

  /** After the question: the account and what is only theirs goes, in one update, then the resume file. */
  function deleteAccount(uid, name) {
    if (!confirm('Delete "' + name + '"? Their account, private member record (GPA, phone, emails, birthday), profile, photo, uploaded resume and weekly forms as a pledge are removed. Ledger, attendance, status history and semester updates stay. This cannot be undone.')) return;
    var pending = (users[uid] || {}).role === 'pending';   // a sign-up that waits for approval cannot have a resume
    // One update (OpsCore.accountDeleteWrites): the account with the member record, profile and photo, so none is
    // left readable by members after the person is gone. The weekly forms are kept under the pledge class, and somebody can have been in two.
    Promise.all([db.ref('pledges/' + uid + '/classId').once('value'), db.ref('pledgeClasses').once('value')]).then(function(r) {
      return db.ref().update(C.accountDeleteWrites(uid, Object.keys(r[1].val() || {}).concat(r[0].val() || [])));
    }).then(function() {
      // The file itself is in the chapter Drive, and only the regent@ script can take it away. It is asked for every member:
      // a file can be there without a link in the profile (js/resume-card.js).
      if (!pending) RegentMail.removeResume(uid).catch(function() { alert('The account of "' + name + '" is deleted. If there was an uploaded resume, the file may still be in the folder "Resume bank" in the Drive of regent@thetatauzd.org. Stop sharing it there first, then delete it: a file in the trash still opens for whoever has its link.'); });
    }).catch(function(err) { alert(err.message || 'Failed to delete user.'); });
  }

  // ── Positions popover ──

  var openPanel = null;
  function closePanel() { if (openPanel) { openPanel.remove(); openPanel = null; } }
  document.addEventListener('click', function(e) { if (openPanel && !openPanel.contains(e.target)) closePanel(); });

  function openPositions(uid, anchor) {
    closePanel();
    var u = users[uid] || {};
    var current = Object.assign({}, u.positions || {});
    var panel = document.createElement('div');
    panel.className = 'pos-panel';
    var html = '<strong>' + esc(u.name || '') + '</strong>';
    C.positionsByGroup(settings.positions).forEach(function(g) {
      html += '<h5>' + g.label + '</h5>';
      g.list.forEach(function(d) {
        var can = Object.keys(d.perms || {}).filter(function(k) { return d.perms[k]; });   // a saved position stores false too
        html += '<label><input type="checkbox" value="' + esc(d.key) + '"' + (current[d.key] ? ' checked' : '') + '> ' + esc(d.label) +
          (can.length ? ' <span class="access-cell">(' + can.join(', ') + ')</span>' : '') + '</label>';
      });
    });
    html += '<div style="margin-top:0.5rem; display:flex; gap:0.5rem;"><button type="button" class="btn btn-primary btn-small" id="pos-save" style="margin:0;">Save</button><button type="button" class="btn secondary btn-small" id="pos-cancel" style="margin:0;">Cancel</button></div>';
    html += '<h5>Admin</h5>' + adminControls(uid, u);
    panel.innerHTML = html;
    var rect = anchor.getBoundingClientRect();
    panel.style.top = (window.scrollY + rect.bottom + 4) + 'px';
    panel.style.left = Math.max(8, Math.min(window.scrollX + rect.left, window.innerWidth - 290)) + 'px';
    document.body.appendChild(panel);
    openPanel = panel;
    panel.querySelector('#pos-cancel').addEventListener('click', closePanel);
    var grantBtn = panel.querySelector('#admin-grant'), removeBtn = panel.querySelector('#admin-remove');
    if (grantBtn) grantBtn.addEventListener('click', function() { setAdmin(uid, true); });
    if (removeBtn) removeBtn.addEventListener('click', function() { setAdmin(uid, false); });
    panel.querySelector('#pos-save').addEventListener('click', function() {
      var positions = {};
      panel.querySelectorAll('input[type="checkbox"]').forEach(function(cb) { if (cb.checked) positions[cb.value] = true; });
      PortalOps.saveUser(uid, { positions: positions }, me).then(closePanel).catch(function(err) { alert(err.message || 'Failed to save positions.'); });
    });
  }

  // ── Admins ──
  // Any admin can make a current member admin, or take away admin that was given by hand. The Regent,
  // Vice-Regent and Standards Chair are admins through their positions (OpsCore.roleFor): that admin
  // follows the position. Nobody can remove their own admin here, and a save that would leave the portal without an
  // admin (a position, a status, a deleted account) is refused (OpsCore.lastAdminRefusal, in PortalOps.saveUser).

  function adminControls(uid, u) {
    var name = esc(u.name || 'this person');
    if (u.role === 'admin' && u.adminVia === 'position') {
      return '<p class="admin-note">' + name + ' is an admin through their position. Remove the Regent, Vice-Regent or Standards Chair position to remove it.</p>';
    }
    if (u.role === 'admin') {
      if (me && uid === me.uid) return '<p class="admin-note">You are an admin. Another admin can remove it.</p>';
      return '<p class="admin-note">' + name + ' was made an admin by hand.</p>' +
        '<button type="button" class="btn secondary btn-small" id="admin-remove" style="margin:0;">Remove admin</button>';
    }
    if (!C.adminByPosition({ status: u.status, positions: { regent: true } })) {
      return '<p class="admin-note">Only a current member can be made an admin (this account is ' + esc(u.status || 'pending') + ').</p>';
    }
    return '<p class="admin-note">Admins see and change everything in the portal, including every excuse reason and photo, and can make other admins.</p>' +
      '<button type="button" class="btn secondary btn-small" id="admin-grant" style="margin:0;">Make admin</button>';
  }

  function setAdmin(uid, on) {
    var u = users[uid] || {}, name = u.name || 'this person';
    var question = on
      ? 'Make ' + name + ' an admin?\n\nThey will see and change everything in the portal, including every excuse reason and photo, and can make other admins.'
      : 'Remove admin from ' + name + '?\n\nThey keep whatever their positions give them.';
    if (!confirm(question)) return;
    PortalOps.saveUser(uid, { setAdmin: on }, me).then(closePanel).catch(function(err) { alert(err.message || 'Could not change admin.'); });
  }

  // ── Init ──

  function init() {
    PortalAuth.requireAdmin().then(function(profile) {
      if (!profile) return;
      me = profile;
      PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function(s) {
      if (!s) return;
      settings = s;
      $('member-search').addEventListener('input', render);
      $('member-filter').addEventListener('change', render);
      $('btn-perms').addEventListener('click', function() {
        var b = this, st = $('perms-status');
        b.disabled = true; st.textContent = 'Recomputing…';
        // saveUser with an empty patch re-derives perms + role from positions and re-mirrors directory/.
        var uids = Object.keys(users).filter(function(uid) { var u = users[uid] || {}; return (u.status || (u.role === 'pending' ? 'pending' : 'active')) !== 'pending'; });
        uids.reduce(function(p, uid) { return p.then(function() { return PortalOps.saveUser(uid, {}, me); }); }, Promise.resolve())
          .then(function() { st.textContent = 'Done: ' + uids.length + ' people. They get the new permissions on their next page load.'; b.disabled = false; })
          .catch(function(err) { b.disabled = false; st.textContent = 'Failed: ' + err.message; });
      });
      db.ref('users').on('value', function(snap) { users = snap.val() || {}; render(); });
      // The classes are extra: a failed read leaves the list as it was, with no class under the names.
      db.ref('familyTree/members').once('value').then(function(snap) { treeMembers = snap.val() || {}; render(); }).catch(function() {});
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
