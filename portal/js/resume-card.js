/**
 * The resume card, on the Resume bank page and on the semester update: one member's resume for the Resume bank. The member
 * picks a PDF, the regent@ script keeps it in the chapter Drive (RegentMail.saveResume), and its link goes into the profile
 * (PortalMembers.saveResume). It saves by itself, at once: no Send, and no open update needed.
 *   mount(host, { uid, name, me, changed })    whose resume; me: { uid, name } of whoever is signed in; changed(): called when
 *                                              the Resume bank has changed. Returns { busy(), failed() }: something is being
 *                                              saved; the last thing did not work, and the card says why
 * "In the resume bank" and "Saved" are said only when the script AND the database have answered. Remove goes the other way
 * round: first off the bank, then the file. When the script cannot delete the file, Remove stays to try again.
 * Everything goes in as text, and a stored link is opened only through OpsCore.httpsUrl.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, M = global.PortalMembers, Mail = global.RegentMail;
  var MAX_BYTES = 5 * 1024 * 1024;   // the script's limit too (RegentResumes.gs)

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function show(e, on) { e.classList.toggle('hidden', !on); }

  /** The file in base64. Its contents say whether it is a PDF: some phones hand one over without a type. */
  function readPdf(f) {
    return new Promise(function (resolve, reject) {
      if (f.size > MAX_BYTES) { reject(new Error('That file is larger than 5 MB. Save a smaller PDF and pick it again.')); return; }
      var r = new FileReader();
      r.onerror = function () { reject(new Error('That file could not be read. Pick it again.')); };
      r.onload = function () {
        var data = String(r.result).replace(/^[^,]*,/, '');
        if (data.indexOf('JVBERi0') === 0) resolve(data);   // "%PDF-" in base64
        else reject(new Error('That file is not a PDF. Save the resume as a PDF and pick it again.'));
      };
      r.readAsDataURL(f);
    });
  }

  function mount(host, o) {
    var own = o.uid === o.me.uid, name = o.name || 'this member';
    var link = '';          // the stored link, '' when the member is not in the bank
    var fileLeft = false;   // a file is in the chapter Drive (or may be) that the bank does not show
    var busy = false, failed = false;

    var head = el('h2', null, own ? 'Your resume' : 'Resume of ' + name), state = el('p', null, 'Loading…');
    var note = el('p', 'step-hint', 'PDF, 5 MB at most. Every member, pledges included, can open it, and so can anyone who has the link.');
    var row = el('div', 'req-actions hidden'), open = el('a', 'btn secondary', 'Open'), pick = el('label', 'btn secondary photo-add');
    var pickText = el('span'), file = el('input', 'visually-hidden'), remove = el('button', 'btn danger', 'Remove'), line = el('p', 'status-line');
    head.id = 'resume-h'; note.id = 'resume-note'; line.id = 'resume-line';
    open.target = '_blank'; open.rel = 'noopener noreferrer';
    open.setAttribute('aria-label', 'Open ' + (own ? 'your resume' : 'the resume of ' + name) + ' (opens in a new tab)');
    file.setAttribute('type', 'file'); file.accept = 'application/pdf,.pdf';
    file.setAttribute('aria-describedby', 'resume-note resume-line');
    remove.setAttribute('type', 'button');
    line.setAttribute('role', 'status');
    pick.appendChild(pickText); pick.appendChild(file);
    [open, pick, remove].forEach(function (e) { row.appendChild(e); });
    [head, state, note, row, line].forEach(function (e) { host.appendChild(e); });

    function say(text, kind) { line.textContent = text; line.className = 'status-line' + (kind ? ' ' + kind : ''); }

    function draw() {
      var url = C.httpsUrl(link);
      state.textContent = url ? 'In the resume bank.' : link ? 'The stored link cannot be opened, so the resume bank does not show it.' : 'Not in the resume bank.';
      open.href = url;
      show(open, url);
      pickText.textContent = link ? 'Replace' : 'Upload a PDF';
      show(remove, link || fileLeft);
      file.disabled = remove.disabled = busy;
    }

    /** One thing at a time. work() gives a promise of what to say at the end; its error is said as it is. */
    function run(work) {
      busy = true; failed = false;
      draw();
      work().then(function (text) { say(text, 'success'); }, function (err) { failed = true; say(err.message, 'error'); })
        .then(function () { busy = false; draw(); });
    }
    /** The link into the profile (null clears it), then the card and the page around it follow. */
    function store(url) {
      return M.saveResume(o.uid, url, o.me).then(function () { link = url || ''; if (o.changed) o.changed(); });
    }

    function upload(f) {
      say('Reading the file…');
      return readPdf(f).then(function (data) {
        say('Uploading. This takes a few seconds. Stay on this page…');
        return Mail.saveResume(data, o.uid);
      }).then(function (r) {
        say('Saving it to the resume bank…');
        fileLeft = true;
        return store(r.url).then(function () { fileLeft = false; return 'Saved.'; }, function () {
          throw new Error('The file is uploaded, but ' + (link ? 'the resume bank may still show the old one' : 'it is not in the resume bank yet') +
            ': the database did not save it. Press ' + pickText.textContent + ' again.');
        });
      });
    }

    function takeOff() {
      say('Taking it off the resume bank…');
      return store(null).then(function () {
        fileLeft = true;
        draw();
        say('Off the resume bank. Deleting the file. Stay on this page…');
        return Mail.removeResume(o.uid).then(function (r) {
          fileLeft = false;
          return r.removed ? 'Removed. The file is no longer shared, and Google deletes it after 30 days.' :
            'Off the resume bank. There was no PDF uploaded here to delete. An older file (from the old Google Form or a pasted link) stays where it is and still opens for whoever has its link.';
        }, function (err) {
          // Never the advice to reload: the card would not know about the file any more.
          throw new Error('Off the resume bank, but the file may still be in the chapter Drive. ' + (/reload/i.test(err.message) ? '' : err.message + ' ') +
            'Press Remove again before you leave this page. If that does not work, tell exec.');
        });
      }, function () { throw new Error('The database did not save this, so nothing was removed. Press Remove again.'); });
    }

    file.addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';   // or the same file picked again would change nothing
      if (f && !busy) run(function () { return upload(f); });
    });
    remove.addEventListener('click', function () {
      if (busy || !global.confirm(link ? 'Take ' + (own ? 'your resume' : 'the resume of ' + name) + ' off the resume bank? A PDF uploaded here is deleted too.' : 'Delete the uploaded file?')) return;
      run(takeOff);
    });
    // Leaving now would keep a file in the chapter Drive that the resume bank does not show.
    global.addEventListener('beforeunload', function (e) { if (busy || fileLeft) { e.preventDefault(); e.returnValue = ''; } });

    firebase.database().ref('memberProfiles/' + o.uid).once('value').then(function (s) {
      var p = s.val() || {};
      link = (p.resumeBankOk === true && p.resumeUrl) || '';
      draw();
      show(row, true);
    }, function () { state.textContent = 'The stored resume could not be read. Reload the page to try again.'; });

    return { busy: function () { return busy; }, failed: function () { return failed; } };
  }

  global.ResumeCard = { mount: mount };
})(typeof window !== 'undefined' ? window : this);
