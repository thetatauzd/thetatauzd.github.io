/**
 * Newsletters admin: publish/list/delete chapter newsletters, and email the subscriber list.
 * Only admin can access. Newsletters link out to a Google Drive file (no Firebase
 * Storage — keeps this project on the free Spark plan; see portal/README.md).
 * Metadata lives in Realtime Database under "newsletters" (public read).
 *
 * Email subscribers: people sign up on the public Newsletters page. The list lives in a
 * chapter Google Sheet behind a small Apps Script (portal/apps-script), never in Firebase
 * or this repository. Its /exec address is window.NEWSLETTER_GATEWAY_URL, set in
 * js/newsletter-config.js (empty until the script is deployed). This page asks the script:
 *   status -> { active, unsubscribed, newSinceLastSend, quotaLeft, issues: { <newsletterId>: { sent, total } } }
 *   notify -> { sent, total, alreadySent, remaining, quotaLeft, done, failed }
 *   test   -> { to }: one preview of the issue's email to the admin's own portal address
 * with the admin's Firebase ID token; the script checks the role is admin. The script sends at
 * most 90 emails in 24 hours (EMAILS_PER_DAY in NewsletterGateway.gs), so notify
 * sends what it can and remembers who has the issue. Pressing the button again carries on where it stopped.
 *
 * The email shows the issue's title, month, description and one photo from the website
 * (newsletters/{id}/photo, a key of EMAIL_PHOTOS below), and its button goes to the issue on
 * the public Newsletters page, never straight to the Drive file (that looks like phishing to
 * spam filters).
 */
(function (global) {
  'use strict';

  var db = firebase.database();

  var BUTTON_LABEL = 'Email subscribers';
  // EMAILS_PER_DAY in NewsletterGateway.gs. The script counts by the hour, so all of them are free again after 25.
  var LATER = '25 hours after the last ones went out (the newsletter sends at most 90 in 24 hours)';
  // MAX_REFUSALS_IN_A_ROW in NewsletterGateway.gs: the script stops a press after this many
  // refusals with nothing sent between them, because then Gmail is refusing every email.
  var REFUSALS_IN_A_ROW = 5;
  var NOT_DEPLOYED = 'The newsletter email script is not deployed yet, so there is no list to email. ' +
    'Once it is, its address goes in js/newsletter-config.js.';

  // The photos an issue's email can show: Images/email/<key>.jpg on the website. The same keys,
  // with their sizes and alt text, are EMAIL_PHOTOS in portal/apps-script/NewsletterGateway.gs
  // (scripts/newsletter-tests.js checks the two lists and the files match). Sent emails keep
  // pointing at these files: never rename or delete one, only add new ones.
  var EMAIL_PHOTOS = [
    { key: 'chapter-group', label: 'Chapter group photo on the steps' },
    { key: 'mountain-weekend', label: 'Mountain Weekend cabin balconies' },
    { key: 'everyday-brotherhood', label: 'Spikeball outside Swearingen' },
    { key: 'big-little', label: 'Big-little reveal' },
    { key: 'rush-why-pickleball', label: 'Group on the pickleball courts' },
    { key: 'home-profession', label: 'Professional Development Workshop' },
    { key: 'profession-suits', label: 'Brothers in suits in a lobby' },
    { key: 'ey-case-competition', label: 'EY case competition' },
    { key: 'resume-review', label: 'Resume review' },
    { key: 'stoles-group-steps', label: 'Graduates in their stoles' },
    { key: 'service-build', label: 'Habitat for Humanity build' },
    { key: 'living-science-chapter', label: 'Living Science Museum' },
    { key: 'soda-city', label: 'Soda City Market table' },
    { key: 'rush-service', label: 'Clemson Car Smash' },
    { key: 'home-hero-campus', label: 'Swearingen Engineering Center' }
  ];
  var DEFAULT_PHOTO = 'chapter-group';
  var DESCRIPTION_SEND_MAX = 1200;
  var TEST_LABEL = 'Send me a test';

  var issues = {};        // the latest newsletters snapshot, by id
  var busy = {};          // id -> button label while checking or sending
  var testBusy = {};      // id -> true while a test email is on its way
  var notes = {};         // id -> { text, type }: the last result for that issue
  var lastStatus = null;  // the last status reply from the script
  var rowControls = {};   // id -> { btn, note } in the table
  var offer = null;       // { id, item, btn, note } under the publish form

  function setStatus(message, type) {
    var el = document.getElementById('nl-status');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'newsletter-form-status' + (type ? ' ' + type : '');
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function plural(n, word) {
    return n === 1 ? word : word + 's';
  }

  // ── The newsletter script ──────────────────────────────────────────────────

  function gatewayUrl() {
    return String(global.NEWSLETTER_GATEWAY_URL || '').trim();
  }

  /**
   * True when the public Newsletters page shows this link (the same test as newsletter.html). The
   * email's button opens the issue on that page, so an issue without one would be a dead end.
   */
  function publicLink(url) {
    return /^https:\/\/[^\s"'<>]+$/.test(String(url || ''));
  }

  var NO_PUBLIC_LINK = 'The Newsletters page cannot show this issue\'s link (it must start with https://), ' +
    'so readers would have no way to open it. Delete the issue and publish it again with the Drive link.';

  /** A photo key from EMAIL_PHOTOS. Anything else (an older issue has none) is DEFAULT_PHOTO. */
  function photoKey(v) {
    for (var i = 0; i < EMAIL_PHOTOS.length; i++) {
      if (EMAIL_PHOTOS[i].key === v) return v;
    }
    return DEFAULT_PHOTO;
  }

  function photoUrl(key) {
    return '../Images/email/' + photoKey(key) + '.jpg';
  }

  /** What the script needs to build an issue's email (notify and test send the same). */
  function emailFields(id, item) {
    return {
      newsletterId: id,
      title: String(item.title || ''),
      // The script uses the first 1000 characters and refuses requests over 5000 (with the token).
      description: String(item.description || '').slice(0, DESCRIPTION_SEND_MAX),
      date: String(item.date || ''),
      photo: photoKey(item.photo)
    };
  }

  /** An issue month as the portal shows dates: '2026-11' reads 'Nov 2026' (anything else as it is). */
  function issueMonth(v) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(v == null ? '' : v));
    if (!m) return String(v == null ? '' : v);
    return new Date(+m[1], +m[2] - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  /** A time as the portal shows dates: 'Oct 20', with the year only when it is not this year ('—' for junk). */
  function shortDay(v) {
    var d = new Date(v);
    if (isNaN(d)) return '—';
    var o = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
    return d.toLocaleDateString('en-US', o);
  }

  /** A select listing EMAIL_PHOTOS, with key selected. */
  function photoSelect(key, id) {
    var select = el('select', 'nl-photo-select');
    if (id) select.id = id;
    EMAIL_PHOTOS.forEach(function (p) {
      var opt = el('option', '', p.label);
      opt.value = p.key;
      if (p.key === photoKey(key)) opt.selected = true;
      select.appendChild(opt);
    });
    select.value = photoKey(key);
    return select;
  }

  function gatewayError(message, code) {
    var err = new Error(message);
    err.code = code || 'error';
    return err;
  }

  /**
   * Apps Script does not answer CORS preflight requests, so this is a plain-text POST with a JSON
   * body (a "simple" request), the same way portal/js/roster.js calls RosterGateway.gs. Resolves with the reply when it
   * says ok: true, and rejects with a readable message otherwise.
   */
  function callGateway(payload) {
    var url = gatewayUrl();
    if (!url) return Promise.reject(gatewayError(NOT_DEPLOYED, 'not-deployed'));
    var user = firebase.auth().currentUser;
    if (!user) return Promise.reject(gatewayError('You are signed out. Sign in again.', 'signed-out'));
    return user.getIdToken().then(function (idToken) {
      var body = {};
      for (var k in payload) {
        if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
      }
      body.idToken = idToken;
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body)
      }).then(null, function () {
        throw gatewayError('Could not reach the newsletter script. Check your connection and try again.', 'network');
      });
    }).then(function (res) {
      return res.json().then(null, function () {
        throw gatewayError('The newsletter script sent back something unexpected. It may need to be redeployed.', 'bad-reply');
      });
    }).then(function (data) {
      if (!data || data.ok !== true) {
        throw gatewayError((data && data.error) || 'The newsletter script turned that down.', data && data.code);
      }
      return data;
    });
  }

  // ── Summary line ───────────────────────────────────────────────────────────

  function setSummary(text, type) {
    var box = document.getElementById('nl-subscribers-summary');
    if (!box) return;
    box.textContent = text;
    box.className = 'nl-subscribers-summary' + (type ? ' ' + type : '');
  }

  /** True once any issue has been emailed, so "new since the last email" means something. */
  function hasSent(s) {
    return !!(s && s.issues && Object.keys(s.issues).length);
  }

  function summaryText(s) {
    var active = num(s.active);
    var unsub = num(s.unsubscribed);
    var quota = num(s.quotaLeft);
    var fresh = num(s.newSinceLastSend);
    return active + ' active ' + plural(active, 'subscriber') + '. ' +
      unsub + ' unsubscribed. ' +
      (hasSent(s) && fresh ? fresh + ' signed up since the last email. ' : '') +
      quota + ' more ' + plural(quota, 'email') + ' can go out now.';
  }

  function applyStatus(s) {
    lastStatus = s;
    setSummary(summaryText(s), '');
    Object.keys(issues).forEach(paintIssue);
    if (offer) paintIssue(offer.id);
  }

  function loadStatus() {
    if (!gatewayUrl()) {
      setSummary(NOT_DEPLOYED, 'muted');
      return Promise.resolve(null);
    }
    return callGateway({ action: 'status' }).then(function (s) {
      applyStatus(s);
      return s;
    }, function (err) {
      setSummary('Could not load the subscriber list. ' + err.message, 'error');
      return null;
    });
  }

  // ── Per-issue button and note ──────────────────────────────────────────────

  /** How many active subscribers do not have this issue yet, by the last status reply. */
  function pendingFor(s, id) {
    var active = num(s.active);
    var issue = s.issues && s.issues[id];
    if (!issue) return active;
    var total = issue.total === undefined || issue.total === null ? active : num(issue.total);
    return Math.max(0, total - num(issue.sent));
  }

  function countNote(id) {
    var issue = lastStatus && lastStatus.issues && lastStatus.issues[id];
    if (!issue || !num(issue.sent)) return null;
    var sent = num(issue.sent);
    if (issue.total === undefined || issue.total === null) return { text: 'Emailed to ' + sent + '.', type: '' };
    return { text: 'Emailed to ' + sent + ' of ' + num(issue.total) + '.', type: '' };
  }

  function controlsFor(id) {
    var list = [];
    if (rowControls[id]) list.push(rowControls[id]);
    if (offer && offer.id === id) list.push(offer);
    return list;
  }

  function paintIssue(id) {
    var label = busy[id];
    var note = notes[id] || countNote(id);
    controlsFor(id).forEach(function (c) {
      c.btn.disabled = !!label;
      c.btn.textContent = label || BUTTON_LABEL;
      if (c.testBtn) {
        c.testBtn.disabled = !!label || !!testBusy[id];
        c.testBtn.textContent = testBusy[id] ? 'Sending test...' : TEST_LABEL;
      }
      c.note.textContent = note ? note.text : '';
      c.note.className = 'nl-mail-note' + (note && note.type ? ' ' + note.type : '');
    });
  }

  function setBusy(id, label) {
    if (label) busy[id] = label; else delete busy[id];
    paintIssue(id);
  }

  function setNote(id, text, type) {
    if (text) notes[id] = { text: text, type: type || '' }; else delete notes[id];
    paintIssue(id);
  }

  function stillToGo(remaining, quotaLeft) {
    if (quotaLeft > 0) return remaining + ' still to go: press again to send the rest.';
    return remaining + ' still to go: press again ' + LATER + '.';
  }

  /** Every address still to go was refused, so pressing again would only be refused again. */
  function fixRefused(n, quotaLeft) {
    var one = n === 1;
    return 'Gmail turned down ' + (one ? 'the 1 address' : 'the ' + n + ' addresses') + ' still to go. ' +
      'Fix ' + (one ? 'it' : 'them') + ' in the Subscribers tab (the Apps Script log names the ' + (one ? 'row' : 'rows') + '), ' +
      'or set ' + (one ? 'its' : 'their') + ' status to removed, then press again' +
      (quotaLeft > 0 ? '.' : ' ' + LATER + '.');
  }

  function resultText(r) {
    var sent = num(r.sent);
    var remaining = num(r.remaining);
    var failed = num(r.failed);
    var quotaLeft = num(r.quotaLeft);
    // badAddresses (version 2 of the script): refusals whose error named the address, so the row
    // is at fault. The rest of failed is Gmail refusing everything. An older script does not send
    // it; then the counts are the only clue.
    var known = r.badAddresses !== undefined && r.badAddresses !== null;
    var bad = known ? Math.min(num(r.badAddresses), failed) : failed;
    var gmail = known ? failed - bad : 0;
    // Addresses Gmail refused stay on the list and are tried again on the next press.
    var refused = bad ? ' Gmail turned down ' + bad + ' ' + (bad === 1 ? 'address' : 'addresses') +
      ': check the Subscribers tab for typos (the Apps Script log names the rows).' : '';
    if (r.done) return sent > 0 ? 'Sent ' + sent + '. Everyone has it.' : 'Everyone has it.';
    if (!remaining) return 'Sent ' + sent + '. Press again to make sure everyone has it.' + refused;
    // Every address still to go was refused as a bad address: fixing those rows is the way on.
    // Without badAddresses, that is the likely reading only when some email went out or fewer than
    // REFUSALS_IN_A_ROW were refused (nothing sent and that many refused means Gmail refused them all).
    var onlyBadLeft = known ? (bad > 0 && remaining <= bad && !gmail)
      : (failed > 0 && remaining <= failed && (sent > 0 || failed < REFUSALS_IN_A_ROW));
    if (onlyBadLeft) return (sent ? 'Sent ' + sent + '. ' : 'Nothing sent. ') + fixRefused(remaining, quotaLeft);
    if (!sent && !quotaLeft) return 'Nothing sent. The newsletter\'s limit is used up for now. ' + stillToGo(remaining, 0);
    // Quota left but Gmail refused sends that were not about one address (its limit can run out
    // before the number it reports does, or the account is restricted), so the press stopped.
    if (!sent || gmail) {
      return (sent ? 'Sent ' + sent + ', then Gmail stopped taking emails.' : 'Nothing sent: Gmail is not taking emails right now.') + refused + ' ' +
        remaining + ' still to go: try again in a while, or tomorrow.';
    }
    return 'Sent ' + sent + '.' + refused + ' ' + stillToGo(remaining, quotaLeft);
  }

  /**
   * Check the list, confirm with the admin, then ask the script to email this issue.
   * item is newsletters/{id}: { title, date, description, photo, ... }. Resolves when the
   * button is free again.
   */
  function emailSubscribers(id, item) {
    if (busy[id]) return Promise.resolve();
    if (!gatewayUrl()) {
      setNote(id, NOT_DEPLOYED, 'error');
      return Promise.resolve();
    }
    if (!item || !String(item.title || '').trim()) {
      setNote(id, 'This issue has no title, so it cannot be emailed. Delete it and publish it again.', 'error');
      return Promise.resolve();
    }
    if (!publicLink(item.fileURL)) {
      setNote(id, NO_PUBLIC_LINK, 'error');
      return Promise.resolve();
    }
    var title = String(item.title || 'this newsletter');
    setNote(id, null);
    setBusy(id, 'Checking...');
    return callGateway({ action: 'status' }).then(function (s) {
      applyStatus(s);
      var active = num(s.active);
      var pending = pendingFor(s, id);
      var quota = num(s.quotaLeft);
      if (!active) { setNote(id, 'No one has subscribed yet.', ''); return; }
      if (!pending) { setNote(id, 'Everyone has it.', 'success'); return; }
      if (!quota) {
        setNote(id, 'The newsletter\'s limit is used up for now. ' + stillToGo(pending, 0), '');
        return;
      }
      var question = 'Email ' + pending + ' ' + plural(pending, 'subscriber') + ' about ' + title + '?';
      var fresh = num(s.newSinceLastSend);
      if (hasSent(s) && fresh) {
        question += '\n\n' + fresh + ' ' + (fresh === 1 ? 'person' : 'people') + ' signed up since the last email. ' +
          'If that looks too high, check the Subscribers tab for fake sign-ups first.';
      }
      if (pending > quota) {
        question += '\n\nThe newsletter can send ' + quota + ' more now. ' +
          'The rest go out when you press again 25 hours after these.';
      }
      if (!global.confirm(question)) return;
      setBusy(id, 'Sending...');
      var payload = emailFields(id, item);
      payload.action = 'notify';
      return callGateway(payload).then(function (r) {
        setNote(id, resultText(r), r.done ? 'success' : '');
        return loadStatus();
      });
    }).then(null, function (err) {
      setNote(id, 'Could not email subscribers. ' + err.message, 'error');
    }).then(function () {
      setBusy(id, null);
    });
  }

  /**
   * Email one preview of this issue to the admin's own portal address, so they can see it (and
   * where their inbox files it) before emailing the list. Resolves when the button is free again.
   */
  function sendTest(id, item) {
    if (testBusy[id] || busy[id]) return Promise.resolve();
    if (!gatewayUrl()) {
      setNote(id, NOT_DEPLOYED, 'error');
      return Promise.resolve();
    }
    if (!item || !String(item.title || '').trim()) {
      setNote(id, 'This issue has no title, so there is nothing to test.', 'error');
      return Promise.resolve();
    }
    if (!publicLink(item.fileURL)) {
      setNote(id, NO_PUBLIC_LINK, 'error');
      return Promise.resolve();
    }
    var payload = emailFields(id, item);
    payload.action = 'test';
    testBusy[id] = true;
    setNote(id, null);
    return callGateway(payload).then(function (r) {
      setNote(id, 'Test sent to ' + (r.to || 'your portal email') + '. Check your inbox, and your spam folder in case it landed there.', 'success');
      return loadStatus();
    }, function (err) {
      setNote(id, 'Could not send the test. ' + err.message, 'error');
    }).then(function () {
      delete testBusy[id];
      paintIssue(id);
    });
  }

  function makeEmailButton(id, getItem) {
    var btn = el('button', 'btn-email-subscribers', BUTTON_LABEL);
    btn.type = 'button';
    btn.setAttribute('data-email-id', id);
    btn.addEventListener('click', function () {
      emailSubscribers(id, getItem());
    });
    return btn;
  }

  function makeTestButton(id, getItem) {
    var btn = el('button', 'btn-email-test', TEST_LABEL);
    btn.type = 'button';
    btn.setAttribute('data-test-id', id);
    btn.addEventListener('click', function () {
      sendTest(id, getItem());
    });
    return btn;
  }

  // ── After publishing: offer the button for the new issue ───────────────────

  function hideOffer() {
    var box = document.getElementById('nl-notify-offer');
    offer = null;
    if (!box) return;
    box.innerHTML = '';
    box.className = 'nl-notify-offer hidden';
  }

  function showOffer(id, item) {
    var box = document.getElementById('nl-notify-offer');
    if (!box || !id) return;
    box.innerHTML = '';
    box.className = 'nl-notify-offer';
    var getItem = function () { return issues[id] || item; };
    var btn = makeEmailButton(id, getItem);
    var testBtn = makeTestButton(id, getItem);
    var note = el('div', 'nl-mail-note');
    box.appendChild(el('p', 'nl-offer-text', 'Let the email list know about this issue. Send yourself a test first to see the email.'));
    box.appendChild(testBtn);
    box.appendChild(btn);
    box.appendChild(note);
    offer = { id: id, item: item, btn: btn, testBtn: testBtn, note: note };
    paintIssue(id);
  }

  // ── The table ──────────────────────────────────────────────────────────────

  function renderNewsletters(newsletters) {
    var tbody = document.getElementById('newsletters-admin-tbody');
    issues = newsletters || {};
    rowControls = {};
    if (!tbody) return;
    // Saving a row's photo redraws the table. Put focus back on that row's list afterwards, so
    // someone choosing with the keyboard keeps their place.
    var active = document.activeElement;
    var focusPhoto = active && active.getAttribute ? active.getAttribute('data-photo-id') : null;
    var refocus = null;
    tbody.innerHTML = '';
    var ids = Object.keys(issues).sort(function (a, b) {
      return new Date(issues[b].date || 0) - new Date(issues[a].date || 0);
    });
    ids.forEach(function (id) {
      var item = issues[id];
      var tr = document.createElement('tr');
      var uploadedAt = item.uploadedAt ? shortDay(item.uploadedAt) : '—';

      var titleTd = el('td', 'wide');
      titleTd.appendChild(document.createTextNode(item.title || ''));
      // The photo this issue's email shows. Changing it saves straight away.
      var photoRow = el('label', 'nl-row-photo', 'Email photo: ');
      var select = photoSelect(item.photo);
      select.setAttribute('data-photo-id', id);
      select.addEventListener('change', function () {
        var key = photoKey(this.value);
        db.ref('newsletters/' + id + '/photo').set(key).catch(function (err) {
          alert(err.message || 'Could not save the photo.');
        });
      });
      photoRow.appendChild(select);
      titleTd.appendChild(photoRow);
      var note = el('div', 'nl-mail-note');
      titleTd.appendChild(note);
      tr.appendChild(titleTd);
      var dateTd = el('td', '', issueMonth(item.date)), upTd = el('td', '', uploadedAt);
      dateTd.setAttribute('data-label', 'Date'); upTd.setAttribute('data-label', 'Uploaded');   // phones: css/portal.css, "Edit table"
      tr.appendChild(dateTd);
      tr.appendChild(upTd);

      var actions = el('td', 'actions wide');
      var view = el('a', 'tap', 'View');
      view.href = item.fileURL || '';
      view.target = '_blank';
      view.rel = 'noopener';
      view.style.marginRight = '0.5rem';
      actions.appendChild(view);

      var testBtn = makeTestButton(id, function () { return issues[id]; });
      actions.appendChild(testBtn);
      var btn = makeEmailButton(id, function () { return issues[id]; });
      actions.appendChild(btn);

      var del = el('button', 'btn-delete-newsletter', 'Delete');
      del.type = 'button';
      del.setAttribute('data-id', id);
      del.setAttribute('data-title', item.title || '');
      del.addEventListener('click', function () {
        var title = this.getAttribute('data-title');
        if (!confirm('Delete "' + title + '"? This removes it from the public page immediately (the file itself stays in Drive; delete it there separately if you want it fully gone).')) return;
        db.ref('newsletters/' + id).remove().catch(function (err) {
          alert(err.message || 'Failed to delete newsletter.');
        });
      });
      actions.appendChild(del);
      tr.appendChild(actions);
      tbody.appendChild(tr);

      rowControls[id] = { btn: btn, testBtn: testBtn, note: note };
      if (focusPhoto === id) refocus = select;
      paintIssue(id);
    });
    if (refocus && refocus.focus) refocus.focus();
  }

  // ── Publish ────────────────────────────────────────────────────────────────

  function handlePublish(e) {
    e.preventDefault();
    var titleEl = document.getElementById('nl-title');
    var dateEl = document.getElementById('nl-date');
    var descEl = document.getElementById('nl-description');
    var linkEl = document.getElementById('nl-link');
    var photoEl = document.getElementById('nl-photo');
    var submitBtn = document.getElementById('nl-submit');

    var title = titleEl.value.trim();
    var date = dateEl.value;
    var description = descEl.value.trim();
    var fileURL = linkEl.value.trim();
    var photo = photoKey(photoEl ? photoEl.value : '');

    if (!title || !date || !fileURL) {
      setStatus('Title, issue date, and a Drive link are all required.', 'error');
      return;
    }
    if (!publicLink(fileURL)) {
      setStatus('That doesn\'t look like a valid link. It should start with https://', 'error');
      return;
    }
    if (fileURL.indexOf('drive.google.com') === -1) {
      // Not a hard block, other hosts work fine too. Just a nudge.
      if (!confirm('That link doesn\'t look like a Google Drive link. Publish it anyway?')) return;
    }

    submitBtn.disabled = true;
    setStatus('Publishing…');
    hideOffer();

    var profile = global.PortalAuth && global.PortalAuth.getAuth().currentUser;
    var record = {
      title: title,
      date: date,
      description: description,
      fileURL: fileURL,
      photo: photo,
      uploadedBy: (profile && profile.email) || '',
      uploadedAt: new Date().toISOString()
    };
    var newRef = db.ref('newsletters').push(record);
    newRef
      .then(function () {
        setStatus('Newsletter published.', 'success');
        document.getElementById('newsletter-form').reset();
        showPhotoPreview();
        showOffer(newRef.key, record);
      })
      .catch(function (err) {
        console.error('Newsletter publish failed', err);
        setStatus(err.message || 'Failed to publish. Please try again.', 'error');
      })
      .finally(function () {
        submitBtn.disabled = false;
      });
  }

  /** The publish form's photo list and the picture under it. */
  function setUpPhotoPicker() {
    var slot = document.getElementById('nl-photo-slot');
    if (!slot) return;
    var select = photoSelect(DEFAULT_PHOTO, 'nl-photo');
    slot.appendChild(select);
    select.addEventListener('change', showPhotoPreview);
    showPhotoPreview();
  }

  function showPhotoPreview() {
    var select = document.getElementById('nl-photo');
    var img = document.getElementById('nl-photo-preview');
    if (!select || !img) return;
    var key = photoKey(select.value);
    img.src = photoUrl(key);
    for (var i = 0; i < EMAIL_PHOTOS.length; i++) {
      if (EMAIL_PHOTOS[i].key === key) img.alt = EMAIL_PHOTOS[i].label;
    }
  }

  function init() {
    PortalAuth.requireAdmin().then(function (profile) {
      if (!profile) return;
      PortalAuth.initNav(profile);

      db.ref('newsletters').on('value', function (snap) {
        renderNewsletters(snap.val());
      });

      setUpPhotoPicker();
      var form = document.getElementById('newsletter-form');
      if (form) form.addEventListener('submit', handlePublish);

      loadStatus();
    });
  }

  // For scripts/newsletters-admin-tests.js.
  global.PortalNewsletters = {
    emailSubscribers: emailSubscribers,
    sendTest: sendTest,
    loadStatus: loadStatus,
    photoKey: photoKey,
    emailFields: emailFields,
    EMAIL_PHOTOS: EMAIL_PHOTOS,
    DEFAULT_PHOTO: DEFAULT_PHOTO,
    resultText: resultText,
    summaryText: summaryText
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
