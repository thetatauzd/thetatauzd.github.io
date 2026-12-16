/**
 * The semester update page (update.html). A brother or pledge sends his update for the newest open semester (the
 * window PortalAuth.openUpdate finds by the server clock): his status for the semester (brothers only: Active, Co-op,
 * Abroad or Graduating), the away details for co-op and abroad, an Early Alumnus request, and his info (profile,
 * private contact details, photo). Send is ONE update through PortalMembers.send, which names a bad field before it
 * writes anything. He can come back and change it while the window is open.
 *   ?uid=<uid>      an admin or members holder fills it in for a brother ("Entering for <name>"; marked entered by)
 *   ?return=<path>  where Send goes next (set by the takeover in auth.js); only a portal page on this site is
 *                   followed (OpsCore.updateReturnPath)
 * If the page cannot load or the send is refused, he can go on (PortalAuth.letThroughUpdate): the takeover never
 * holds him on a form that does not work.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, M = global.PortalMembers, A = global.PortalAuth, P = global.PortalPhotos;
  var PHOTO_SIDE = 192, PHOTO_MAX_CHARS = 90000;   // the memberPhotos rule (the family tree photo's size)
  // The away details: [input id, field, words for "Fill in ..."]. All are needed for co-op and abroad.
  var AWAY = [['up-where', 'where', 'where you will be'], ['up-org', 'org', 'the company or school'], ['up-leave', 'leaveDate', 'the leave date'],
    ['up-return', 'returnDate', 'the return date'], ['up-distance', 'distance', 'the distance from Columbia']];
  var RECORD = [['up-gpa', 'gpa'], ['up-phone', 'phone'], ['up-school-email', 'schoolEmail'], ['up-personal-email', 'personalEmail'], ['up-birthday', 'birthday']];
  var PROFILE = [['up-major', 'major'], ['up-minor', 'minor'], ['up-linkedin', 'linkedin'], ['up-societies', 'societies'], ['up-bio', 'bio'], ['up-resume', 'resumeUrl']];

  var me = null, target = null, open = null, stored = null, asked = false, brother = false, ownPage = true;
  var returnTo = '/portal/', goBack = false;
  var photo;                       // undefined: unchanged; null: remove the stored one; { data, w, h, bytes }: a new one
  var photoBusy = false, sending = false;
  var fieldErr = null;             // the message shown by a field he must fix: { p, box } (box carries the aria marks)

  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function setStatus(msg, kind) { var el = $('up-status-line'); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  /** A message about the photo, in the line right under it (where he picked it), brought into view. */
  function setPhotoStatus(msg, kind) {
    var el = $('up-photo-status');
    el.textContent = msg || '';
    el.className = 'status-line up-photo-status' + (kind ? ' ' + kind : '');
    if (msg && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }

  /** Takes away the message by a field (he changed it, the status changed, or Send checks again). */
  function clearFieldError() {
    if (!fieldErr) return;
    if (fieldErr.p.parentNode) fieldErr.p.parentNode.removeChild(fieldErr.p);
    fieldErr.box.removeAttribute('aria-invalid');
    fieldErr.box.removeAttribute('aria-describedby');
    fieldErr = null;
  }

  /**
   * A problem he must fix before Send: the message goes right above the field (under its label; for the status, under
   * the legend, above the choices), tied to it with aria-describedby. The field gets focus and the message is brought
   * into view, so he sees the reason where the page takes him (the line under Send is far below).
   */
  function fieldError(el, msg) {
    clearFieldError();
    setStatus('');
    var radio = el.type === 'radio', box = radio ? el.closest('fieldset') : el;
    var p = document.createElement('p');
    p.id = 'up-field-error';
    p.className = 'status-line error up-field-error';
    p.setAttribute('role', 'alert');
    p.textContent = msg;
    var before = radio ? $('up-status') : el;
    before.parentNode.insertBefore(p, before);
    if (!radio) box.setAttribute('aria-invalid', 'true');
    box.setAttribute('aria-describedby', p.id);
    fieldErr = { p: p, box: box };
    el.focus();
    if (p.scrollIntoView) p.scrollIntoView({ block: 'nearest' });
  }
  function setVal(id, v) { $(id).value = v == null ? '' : String(v); }
  function chosenStatus() { var r = document.querySelector('input[name="up-status"]:checked'); return r ? r.value : ''; }
  function keyOk(k) { return typeof k === 'string' && k !== '' && !/[.#$\[\]\/]/.test(k); }

  /**
   * The page cannot do its job: say why and, on his own update, let him go on (this tab is not sent back here for
   * the open term, or for any term when the window could not be read, for a few hours: PortalAuth.letThroughUpdate).
   */
  function cannotLoad(msg) {
    $('page-status').textContent = msg;
    show('page-body', false);
    show('up-continue-top', true);
    if (me && ownPage) A.letThroughUpdate(me.uid, open && open.term);
  }

  /** Whose update this is: his own, or (?uid=, members holders and admins) the brother an officer fills it in for. */
  function findTarget(forUid) {
    if (!forUid || forUid === me.uid) return Promise.resolve({ uid: me.uid, name: me.name || '', rollNumber: me.rollNumber || '', status: me.status, self: true });
    if (!A.hasPerm(me, 'members')) return Promise.reject(new Error('Only exec can fill in an update for another brother.'));
    if (!keyOk(forUid)) return Promise.reject(new Error('That brother was not found.'));
    return firebase.database().ref('directory/' + forUid).once('value').then(function (s) {
      var d = s.val();
      if (!d) throw new Error('That brother was not found.');
      return { uid: forUid, name: d.name || '', rollNumber: d.rollNumber || '', status: d.status || 'active', self: false };
    });
  }

  /** The Early Alumnus fee from Chapter Settings (policy.dues.earlyAlumAmount), or null when it cannot be read. */
  function earlyAlumFee() {
    return firebase.database().ref('settings/policy/dues').once('value').then(function (s) {
      return C.withDefaults({ policy: { dues: s.val() || {} } }).policy.dues.earlyAlumAmount;
    }, function () { return null; });
  }

  function showPhoto(data) {
    var has = P.isPhotoData(data);
    if (has) $('up-photo-img').src = data; else $('up-photo-img').removeAttribute('src');
    show('up-photo-img', has);
    show('up-photo-none', !has);
    show('up-photo-remove', has);
    $('up-photo-add').textContent = has ? 'Change photo' : 'Add a photo';
  }

  function showStatusParts() {
    var st = chosenStatus();
    show('up-away', st === 'coop' || st === 'abroad');
    show('up-early-line', st !== 'alumnus');
  }

  function fill(fee) {
    var name = target.name || 'Brother';
    $('up-title').textContent = C.termName(open.term) + ' update';
    $('up-who').textContent = name + (target.rollNumber ? ' #' + target.rollNumber : '');
    document.title = 'Brother Portal – ' + C.termName(open.term) + ' update';
    $('up-entering').textContent = 'Entering for ' + name + '. The update is marked as entered by you.';
    show('up-entering', !target.self);
    $('up-intro').textContent = brother
      ? 'Choose the status for the semester, check the info below, then Send. You can come back and change it until the next semester\'s update opens.'
      : (asked ? 'Check the info below, then Send. You can come back and change it until the next semester\'s update opens.'
        : 'Keep the info below current. Send saves it.');
    show('card-status', brother);
    $('up-status-legend').textContent = 'Status for ' + C.termName(open.term);
    $('up-early-text').textContent = 'Request Early Alumnus status (needs a chapter vote' + (fee != null ? '; the fee is ' + C.money(fee) : '') + ')';

    var up = stored.update, away = up.away && typeof up.away === 'object' ? up.away : {};
    document.querySelectorAll('input[name="up-status"]').forEach(function (r) { r.checked = r.value === up.status; });
    AWAY.forEach(function (f) { setVal(f[0], away[f[1]]); });
    $('up-early').checked = up.earlyAlum === true;
    showStatusParts();

    var rec = stored.record, prof = stored.profile;
    RECORD.forEach(function (f) { setVal(f[0], rec[f[1]]); });
    PROFILE.forEach(function (f) { setVal(f[0], prof[f[1]]); });
    setVal('up-grad', C.gradText(prof.gradTerm) || prof.gradTerm);
    $('up-resume-ok').checked = prof.resumeBankOk === true;
    photo = undefined;
    showPhoto(stored.photo.data);
  }

  /** A date box left half filled reads as blank, which would remove what is stored: name it instead. */
  function halfFilled() {
    var els = document.querySelectorAll('#page-body input');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.validity && el.validity.badInput && !el.closest('.hidden')) {
        var label = document.querySelector('label[for="' + el.id + '"]');
        return { el: el, msg: (label ? label.textContent : 'A date') + ' is not complete.' };
      }
    }
    return null;
  }

  /** The update part, or a { problem, el } the brother must fix first (his status, the away details). */
  function updatePart() {
    if (!brother) return { part: {} };                       // a pledge sends his info; his status changes at initiation
    var st = chosenStatus();
    if (!st) return { problem: 'Choose the status for the semester.', el: document.querySelector('input[name="up-status"]') };
    var part = { status: st, earlyAlum: st !== 'alumnus' && $('up-early').checked };
    if (st === 'coop' || st === 'abroad') {
      part.away = {};
      for (var i = 0; i < AWAY.length; i++) {
        var v = $(AWAY[i][0]).value.trim();
        if (!v) return { problem: 'Fill in ' + AWAY[i][2] + '.', el: $(AWAY[i][0]) };
        part.away[AWAY[i][1]] = v;
      }
    }
    return { part: part };
  }

  function send() {
    if (sending) return;
    clearFieldError();
    if (photoBusy) return setStatus('Hang on, the photo is still being prepared.', 'error');
    var half = halfFilled();
    if (half) return fieldError(half.el, half.msg);
    var parts = { record: {}, profile: {} };
    RECORD.forEach(function (f) { parts.record[f[1]] = $(f[0]).value; });
    PROFILE.forEach(function (f) { parts.profile[f[1]] = $(f[0]).value; });
    parts.profile.gradTerm = $('up-grad').value;
    parts.profile.resumeBankOk = $('up-resume-ok').checked;
    if (photo !== undefined) parts.photo = photo;
    if (asked) {
      var u = updatePart();
      if (u.problem) return fieldError(u.el, u.problem);
      parts.update = u.part;
    }
    sending = true;
    $('btn-send').disabled = true;
    setStatus('Sending…');
    M.send(target.uid, open.term, parts, { uid: me.uid, name: me.name || '' }).then(function () {
      if (goBack) { setStatus('Sent.', 'success'); global.location.replace(returnTo); return; }
      setStatus('Sent. You can come back and change it until the next semester\'s update opens.', 'success');
      return M.load(target.uid, open.term).then(function (s) { stored = s; photo = undefined; showPhoto(stored.photo.data); });
    }).catch(function (err) {
      var msg = (err && err.message) || '';
      if (err && err.field) { setStatus(msg, 'error'); return; }   // a field he can fix: named, nothing was saved
      // Refused or failed (not his doing): say so and let him go on, so a form that does not work never holds him.
      if (/permission_denied|permission denied/i.test(msg + ' ' + ((err && err.code) || ''))) msg = 'The database would not save this. Try again later.';
      setStatus((msg || 'Could not send. Try again.') + ' You can also go on and send it later.', 'error');
      if (ownPage) A.letThroughUpdate(me.uid, open.term);
      show('up-continue', true);
    }).then(function () { sending = false; $('btn-send').disabled = false; });
  }

  function wire() {
    // A new status changes which fields are needed, so a message about one goes.
    document.querySelectorAll('input[name="up-status"]').forEach(function (r) { r.addEventListener('change', function () { clearFieldError(); showStatusParts(); }); });
    function editedField(e) { if (fieldErr && fieldErr.box.contains(e.target)) clearFieldError(); }
    $('page-body').addEventListener('input', editedField);
    $('page-body').addEventListener('change', editedField);
    $('up-photo-file').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (!f) return;
      photoBusy = true;
      setPhotoStatus('Shrinking the photo…');
      P.square(f, PHOTO_SIDE, PHOTO_MAX_CHARS).then(function (p) { photo = p; showPhoto(p.data); setPhotoStatus(''); },
        function (err) { setPhotoStatus((err && err.message) || 'Could not use that picture.', 'error'); })
        .then(function () { photoBusy = false; });
    });
    $('up-photo-remove').addEventListener('click', function () {
      photo = P.isPhotoData(stored.photo.data) ? null : undefined;   // nothing stored: nothing to remove
      showPhoto('');
      setPhotoStatus('');
    });
    $('btn-send').addEventListener('click', send);
  }

  function init() {
    A.requireAuth({ page: 'update' }).then(function (profile) {
      if (!profile) return null;
      me = profile;
      A.initNav(profile);
      var q = new URLSearchParams(global.location.search);
      ownPage = !q.get('uid') || q.get('uid') === me.uid;
      goBack = q.has('return');
      returnTo = C.updateReturnPath(q.get('return'));
      $('up-continue-link').href = returnTo;
      $('up-continue-top-link').href = returnTo;
      return Promise.all([findTarget(q.get('uid')), A.openUpdate().catch(function () { return null; }), earlyAlumFee()]).then(function (r) {
        target = r[0]; open = r[1];
        if (!open) return cannotLoad('The semester update could not be loaded right now. Try again later.');
        if (!open.term) {
          $('page-status').textContent = 'There is no semester update to send right now.';
          show('up-continue-top', true);
          return null;
        }
        asked = C.mustSendUpdate(target, open.windowRec, null, open.nowMs);
        brother = asked && target.status !== 'pnm';
        return M.load(target.uid, open.term).then(function (s) {
          stored = s;
          fill(r[2]);
          wire();
          show('page-status', false);
          show('page-body', true);
        });
      });
    }).catch(function (err) { cannotLoad((err && err.message) || 'This page could not be loaded.'); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
