/**
 * Resumes: the PDFs of the Resume bank, kept in the Drive of regent@thetatauzd.org
 * =================================================================================
 * Part of the regent@ script: `node scripts/regent-script.js` prints it together with RegentGateway.gs, whose helpers it uses.
 *
 * WHAT IT DOES
 *   saveResume    { data: the PDF in base64, uid }   The first time a new file in the folder "Resume bank", after that new
 *                 content of the same file, so its link stays. Anyone with the link can open that one file. -> { url }
 *   removeResume  { uid }   Ends the sharing and moves the file to the trash, where Google deletes it after 30 days. A file that
 *                 somebody trashed by hand is still shared: its sharing ends too. -> { removed: how many files }
 *   The page writes the link to the database, not this script.
 *
 * WHO MAY
 *   Every approved member for their own resume, pledges too. With the uid of someone else: admins and the members capability.
 *
 * WHAT IT CAN SEE
 *   The permission is drive.file: only files that this script made itself, nothing else in regent@'s Drive. Never ask for
 *   more. A person's file is found by a private mark on it (appProperties.uid); the script's properties hold only the
 *   folder's id (resumeFolder). The log holds account ids, never a name, a file's id or a link.
 *
 * Tests: scripts/regent-resume-tests.js.
 */

var MAX_RESUME_BYTES = 5 * 1024 * 1024;
var MAX_RESUME_BODY = Math.ceil(MAX_RESUME_BYTES / 3) * 4 + MAX_BODY_CHARS;   // that in base64, and the sign-in
var RESUME_WAIT_MS = 25000;        // for the uploads before this one: a few seconds each
var FILES_API = 'https://www.googleapis.com/drive/v3/files';
var UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

function saveResume(req, token) {
  var who = resumeOwner(req, token), name;
  checkPdf(req.data);
  name = resumeName(who, token);
  return withResumeLock(function () {
    var had = resumeFiles(who.uid), file = had.length ? uploadPdf('patch', UPLOAD_API + '/' + had[0].id, { name: name, mimeType: 'application/pdf' }, req.data) :
      uploadPdf('post', UPLOAD_API, { name: name, mimeType: 'application/pdf', parents: [resumeFolder()], appProperties: { uid: who.uid } }, req.data);
    try {
      shareFile(file);
    } catch (err) {
      if (!had.length) tryTakeAway(file);
      throw codedError('not-shared', 'Google did not let regent@ share the file, so nobody can open it. Try again. If it stays like this, tell exec.');
    }
    had.slice(1).forEach(tryTakeAway);   // two uploads close together can leave a second file
    console.log('Regent resumes: ' + (had.length ? 'replaced' : 'saved') + ' for ' + who.uid + ', asked by ' + who.by);
    return { ok: true, url: 'https://drive.google.com/file/d/' + file.id + '/view' };
  });
}

function removeResume(req, token) {
  var who = resumeOwner(req, token);
  return withResumeLock(function () {
    var removed = resumeFiles(who.uid, true).filter(takeAway).length;
    console.log('Regent resumes: removed ' + removed + ' for ' + who.uid + ', asked by ' + who.by);
    return { ok: true, removed: removed };
  });
}

// -- Whose resume, and is it one ------------------------------------------------

/** { uid: whose resume, by: who asks, rec: the record of who asks }. A uid that is there and makes no sense never means the caller. */
function resumeOwner(req, token) {
  var me = signedIn(token), uid = req.uid === undefined ? me.uid : req.uid;
  if (!isApproved(me.rec)) throw codedError('not-allowed', 'Your account has to be approved first.');
  if (typeof uid !== 'string' || !UID_RE.test(uid)) throw codedError('bad-request', 'Whose resume? Reload the page and try again.');
  if (uid !== me.uid && !mayUse(me.rec, 'members')) throw codedError('not-allowed', 'Only exec can change the resume of someone else.');
  return { uid: uid, by: me.uid, rec: me.rec };
}

/** What the file is called. The name of someone else comes from the directory, the copy of users/{uid} that every approved member may
    read: the database rules do not let the members capability alone read users. A sign-up that waits for approval is not in it. */
function resumeName(who, token) {
  var rec = who.uid === who.by ? who.rec : readDb('directory/' + who.uid, token, 'the member');
  if (!rec) throw codedError('not-found', 'That member is not in the portal any more.');
  return (String(rec.name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Member') + ' resume.pdf';
}

/** data: base64. It is never decoded here: %PDF- is JVBERi0 in base64, and four characters are three bytes. */
function checkPdf(data) {
  var pad = typeof data !== 'string' ? 0 : data.slice(-2) === '==' ? 2 : data.slice(-1) === '=' ? 1 : 0;
  if (typeof data !== 'string' || data.indexOf('JVBERi0') !== 0 || data.length % 4 || /[^A-Za-z0-9+\/]/.test(data.slice(0, data.length - pad))) {
    throw codedError('not-a-pdf', 'That is not a PDF. Save the resume as a PDF first.');
  }
  if (data.length / 4 * 3 - pad > MAX_RESUME_BYTES) throw codedError('too-large', 'That PDF is larger than 5 MB. Save it smaller and try again.');
}

/** One at a time, or two uploads of one person make two files. Not the lock of the emails, which may take minutes. The web app always runs as regent@, so its user lock is one for all. */
function withResumeLock(work) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(RESUME_WAIT_MS)) throw codedError('busy', 'Other resumes are being saved right now. Try again in a minute.');
  try { return work(); } finally { lock.releaseLock(); }
}

// -- Drive ----------------------------------------------------------------------

/** One request to Drive -> its answer. A refusal is thrown as driveError. An error of UrlFetchApp names the address, which holds the file's id: it is not logged. */
function driveCall(method, url, type, payload) {
  var q = { method: method, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }, res, code;
  if (payload) { q.contentType = type; q.payload = payload; }
  try {
    res = UrlFetchApp.fetch(url, q);
  } catch (err) {
    console.error('Regent resumes: could not reach Drive.');
    throw codedError('server-error', 'Google Drive did not answer. Try again in a few minutes.');
  }
  code = res.getResponseCode();
  if (code < 200 || code > 299) throw driveError(code, res.getContentText());
  return parsed(res.getContentText()) || {};
}

/** status: Drive's number, for whoever expects a 404. */
function driveError(code, body) {
  var said = parsed(body), list = said && said.error && said.error.errors, reason = String((list && list[0] && list[0].reason) || '').replace(/[^A-Za-z]/g, ''), err;
  if (SERVICE_OFF.test(body || '')) {
    console.error('Regent resumes: the Drive service or its permission is missing. See the README, Regent gateway, steps 3 to 5.');
    err = codedError('not-set-up', 'The script may not save resumes yet. The owner of regent@ has to finish its setup.');
  } else {
    console.error('Regent resumes: Drive answered ' + code + ' ' + reason);
    err = reason === 'storageQuotaExceeded' ? codedError('full', 'The Drive of regent@ is full, so the resume was not saved. Tell exec.') :
      code === 429 || /RateLimitExceeded$/i.test(reason) ? codedError('busy', 'Google wants a short break from saving files. Try again in a few minutes.') :
      codedError('server-error', 'Google Drive did not answer (' + code + '). Try again in a few minutes.');
  }
  err.status = code;
  return err;
}

/** meta: the file's details for Drive. The data goes out in base64 as it came in. It holds no hyphen and meta is one line of JSON, so nothing in them can end a part. */
function uploadPdf(method, url, meta, data) {
  return driveCall(method, url + '?uploadType=multipart&fields=' + encodeURIComponent('id,permissions(type,role)'), 'multipart/related; boundary=part',
    ['--part', 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(meta), '--part', 'Content-Type: application/pdf', 'Content-Transfer-Encoding: base64', '', data, '--part--', ''].join('\r\n'));
}

/** After every upload: an earlier one may have stopped before this. */
function shareFile(file) {
  if ((file.permissions || []).some(function (p) { return p.type === 'anyone' && p.role === 'reader'; })) return;
  driveCall('post', FILES_API + '/' + file.id + '/permissions?fields=id', 'application/json', JSON.stringify({ type: 'anyone', role: 'reader' }));
}

/** A person's files, the last one uploaded first: that is the one whose link is on the site. trashToo: also those in the trash. */
function resumeFiles(uid, trashToo) {
  var q = "appProperties has { key='uid' and value='" + uid.replace(/[\\']/g, '\\$&') + "' }" + (trashToo ? '' : ' and trashed = false');
  return driveCall('get', FILES_API + '?q=' + encodeURIComponent(q) + '&orderBy=' + encodeURIComponent('modifiedTime desc') + '&fields=' + encodeURIComponent('files(id,trashed)')).files || [];
}

/** The sharing ends first: until Google deletes it, a file in the trash still opens for everyone who has its link.
    -> whether there was anything to do: not for a file that was removed before. */
function takeAway(f) {
  var file = FILES_API + '/' + f.id, did = !f.trashed;
  (driveCall('get', file + '/permissions?fields=' + encodeURIComponent('permissions(id,type)')).permissions || []).forEach(function (p) {
    if (p.type === 'anyone') { driveCall('delete', file + '/permissions/' + p.id); did = true; }
  });
  if (!f.trashed) driveCall('patch', file + '?fields=id', 'application/json', JSON.stringify({ trashed: true }));
  return did;
}
/** For a file that is not what the member asked about: the next upload or Remove finds it again. */
function tryTakeAway(f) { try { takeAway(f); } catch (err) { console.warn('Regent resumes: one file could not be taken away yet.'); } }

/** The id of the folder "Resume bank". Made once, and again when it is gone or in the trash. */
function resumeFolder() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('resumeFolder'), had = null;
  if (id) {
    try { had = driveCall('get', FILES_API + '/' + id + '?fields=trashed'); } catch (err) { if (err.status !== 404) throw err; }
    if (had && !had.trashed) return id;
  }
  id = driveCall('post', FILES_API + '?fields=id', 'application/json', JSON.stringify({ name: 'Resume bank', mimeType: 'application/vnd.google-apps.folder' })).id;
  props.setProperty('resumeFolder', id);
  return id;
}

/** For setup: a line for the log. It makes the folder when there is none and uploads nothing. */
function checkResumes() {
  try { withResumeLock(resumeFolder); return 'Resumes: can be saved. The folder "Resume bank" is there.'; } catch (err) { return 'NOT COMPLETE: resumes cannot be saved. ' + ((err && err.message) || err); }
}
