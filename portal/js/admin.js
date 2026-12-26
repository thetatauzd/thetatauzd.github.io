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

  var esc = C.esc;
  function $(id) { return document.getElementById(id); }

  function statusSelect(uid, status) {
    var list = C.sortByOrder(C.values(settings.statuses)).filter(function(s) { return s.key !== 'pending'; });
    // A stored status that is no longer defined stays visible (selected, labelled with its key) so saving does not change it by accident.
    var known = list.some(function(s) { return s.key === status; });
    return '<select class="status-select" data-uid="' + uid + '">' + (status && !known ? '<option value="' + esc(status) + '" selected>' + esc(status) + ' (not defined)</option>' : '') + list.map(function(s) {
      return '<option value="' + esc(s.key) + '"' + (status === s.key ? ' selected' : '') + '>' + esc(s.label) + '</option>';
    }).join('') + '</select>';
  }

  /**
   * "Pledged in": the term a new brother pledged (OpsCore.pledgeRules: in that term he has the pledge service hours,
   * no brother dues and no roll-over). Shown for active brothers and for anyone who has one, so it can be cleared.
   * The choices are none and the current term, plus a stored other term so it still shows. An earlier term is not
   * offered: it is closed, and closed terms go by the pledges they saved when they closed (OpsCore.pledgedInAfter).
   */
  function pledgedSelect(uid, u) {
    if (u.status !== 'active' && !u.pledgedIn) return '';
    var terms = [PortalOps.currentTerm()];
    if (u.pledgedIn && terms.indexOf(u.pledgedIn) === -1) terms.push(u.pledgedIn);
    return '<label class="pledged-in">Pledged in <select class="pledged-select" data-uid="' + uid + '">' +
      '<option value="">none</option>' + terms.map(function(t) {
        return '<option value="' + esc(t) + '"' + (u.pledgedIn === t ? ' selected' : '') + '>' + esc(t) + '</option>';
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
    function opt(v, label) { return '<option value="' + v + '"' + (ask.status === v ? ' selected' : '') + '>' + label + '</option>'; }
    tr.innerHTML =
      '<td class="wide"><strong>' + esc(u.name || '—') + '</strong><div class="asked-for">Asked for: ' + esc(ask.label) + '</div></td><td class="wide" data-label="Email">' + esc(u.email || '—') + '</td>' +
      '<td data-label="Roll #"><input type="text" class="roll-input" data-uid="' + uid + '" value="' + esc(u.rollNumber || '') + '" placeholder="—"><span class="roll-saved hidden" data-for="' + uid + '">saved</span></td>' +
      '<td data-label="Approve as"><select class="approve-as" data-uid="' + uid + '">' + opt('active', 'Active brother') + opt('pnm', 'Pledge') + opt('alumnus', 'Alumnus') + '</select></td>' +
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
    var pending = 0, members = 0, needsUpgrade = 0;
    classOf = pledgeClasses();
    // Same test as PortalOps.migrateUsers: a record with a status is upgraded, with or without positions.
    var legacy = PortalOps.needsUpgrade || function(u) { return !u.status; };
    uids.forEach(function(uid) {
      var u = users[uid] || {};
      if (legacy(u)) needsUpgrade++;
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
    $('card-migrate').style.display = needsUpgrade ? '' : 'none';
    $('migrate-count').textContent = needsUpgrade;
    wire();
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
        var uid = this.getAttribute('data-uid');
        var def = settings.statuses[this.value] || {};
        var u0 = users[uid] || {}, label = def.label || this.value;
        // A pledge made active keeps pledge rules for the term he pledged (PortalOps.saveUser sets pledgedIn).
        var initiated = u0.status === 'pnm' && this.value === 'active' ? '\nThey keep the pledge rules for ' + PortalOps.currentTerm() + ': the pledge service hours, no brother dues and no roll-over. Change it under Pledged in.' : '';
        if (!confirm('Change ' + (u0.name || 'this person') + ' to ' + label + '?\n' + (def.countsAsActive ? 'On roll call' : 'NOT on roll call') + ', ' + (def.chargedDues ? 'charged dues' : 'no dues') + ', ' + (def.votes ? 'votes' : 'cannot vote') + '. Takes effect at the next roll call.' + initiated)) { this.value = u0.status || 'active'; return; }
        // Takes effect from the next roll call: earlier attendance stays as it was recorded.
        var patch = { status: this.value, statusEffective: new Date().toISOString().slice(0, 10) };
        if (['coop', 'abroad'].indexOf(this.value) !== -1) patch.inactiveSince = patch.statusEffective;
        this.title = (def.label || this.value) + ': ' + (def.countsAsActive ? 'on roll call' : 'not on roll call') + ', ' + (def.chargedDues ? 'charged dues' : 'no dues') + ', ' + (def.votes ? 'votes' : 'does not vote');
        PortalOps.saveUser(uid, patch, me).catch(function(err) { alert(err.message || 'Failed to update status.'); });
      });
    });

    document.querySelectorAll('.pledged-select').forEach(function(sel) {
      sel.addEventListener('change', function() {
        var uid = this.getAttribute('data-uid'), u0 = users[uid] || {}, t = this.value, who = u0.name || 'this person';
        if (!confirm(t ? 'Give ' + who + ' the pledge rules for ' + t + '?\nIn ' + t + ' they have the pledge service hours, no brother dues and no roll-over. They stay an active brother and vote.'
          : 'Take the pledge rules away from ' + who + '?\nThey get the brother service hours and dues for every term.')) { this.value = u0.pledgedIn || ''; return; }
        PortalOps.saveUser(uid, { pledgedIn: t || null }, me).catch(function(err) { sel.value = u0.pledgedIn || ''; alert(err.message || 'Failed to save the pledge term.'); });
      });
    });

    document.querySelectorAll('.pos-edit').forEach(function(btn) {
      btn.addEventListener('click', function(e) { e.stopPropagation(); openPositions(this.getAttribute('data-uid'), this); });
    });

    document.querySelectorAll('.btn-approve').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var uid = this.getAttribute('data-uid');
        var as = document.querySelector('.approve-as[data-uid="' + uid + '"]').value;
        btn.disabled = true;
        PortalOps.saveUser(uid, { status: as, requestedStatus: null }, me).catch(function(err) { btn.disabled = false; alert(err.message || 'Failed to approve.'); });
      });
    });

    document.querySelectorAll('.btn-delete-user').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var uid = this.getAttribute('data-uid');
        var name = this.getAttribute('data-name');
        if (!confirm('Delete "' + name + '"? Their account, private member record (GPA, phone, emails, birthday), profile, photo and uploaded resume are removed. Ledger, attendance, status history and semester updates stay. This cannot be undone.')) return;
        var pending = (users[uid] || {}).role === 'pending';   // a sign-up that waits for approval cannot have a resume
        // One update (OpsCore.accountDeleteWrites): the account with the member record, profile and photo, so none is
        // left readable by members after the person is gone.
        db.ref().update(C.accountDeleteWrites(uid)).then(function() {
          // The file itself is in the chapter Drive, and only the regent@ script can take it away. It is asked for every member:
          // a file can be there without a link in the profile (js/resume-card.js).
          if (!pending) RegentMail.removeResume(uid).catch(function() { alert('The account of "' + name + '" is deleted. If there was an uploaded resume, the file may still be in the folder "Resume bank" in the Drive of regent@thetatauzd.org. Stop sharing it there first, then delete it: a file in the trash still opens for whoever has its link.'); });
        }).catch(function(err) { alert(err.message || 'Failed to delete user.'); });
      });
    });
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
      panel.querySelectorAll('input[type=checkbox]').forEach(function(cb) { if (cb.checked) positions[cb.value] = true; });
      PortalOps.saveUser(uid, { positions: positions }, me).then(closePanel).catch(function(err) { alert(err.message || 'Failed to save positions.'); });
    });
  }

  // ── Admins ──
  // Any admin can make a current member admin, or take away admin that was given by hand. The Regent,
  // Vice-Regent and Standards Chair are admins through their positions (OpsCore.roleFor): that admin
  // follows the position. Nobody can remove their own admin here, so the last admin cannot lock everyone out.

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
      $('btn-migrate').addEventListener('click', function() {
        var b = this; b.disabled = true; $('migrate-status').textContent = 'Upgrading…';
        PortalOps.migrateUsers(me).then(function(n) { $('migrate-status').textContent = 'Upgraded ' + n + ' records.'; })
          .catch(function(err) { b.disabled = false; $('migrate-status').textContent = 'Failed: ' + err.message; });
      });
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
