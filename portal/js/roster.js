/**
 * The roster Apps Script gateway (portal/apps-script/RosterGateway.gs), bound to the
 * brother list spreadsheet.
 *
 * Sign-up autofill: a brother types his roll number or his name and the other fills
 * itself in, so roll numbers in the portal match the chapter roll instead of being
 * typed from memory. That lookup only ever returns a name and a roll number (never
 * phone or email), one exact match per call. Registration still creates a PENDING
 * account: this makes sign-up accurate, it does not grant access. An admin still
 * approves.
 *
 * The Brother List sync (gateway version 2), for the Brother updates screen:
 * version(), rowsFor(rolls) and updateRows(rows). The gateway answers those only for
 * admins and members holders (exec), and rowsFor is the one call that returns contact
 * details. Every failure is an Error with a code: 'network', 'bad-reply', 'old-script'
 * (the live script predates version 2: the owner redeploys it), or the gateway's own
 * ('not-allowed', 'busy', 'bad-request', 'no-sheet', 'server-error', ...).
 */
(function (global) {
  'use strict';

  var ROSTER_GATEWAY_URL = 'https://script.google.com/macros/s/AKfycby4NdzBTPbi4xyT7Y8kE-xucpT5wulMt9EhAaznOt5uOICht9OrrG8lRseihKf-c9Y4/exec';

  function isConfigured() {
    return !!ROSTER_GATEWAY_URL;
  }

  /**
   * Apps Script does not answer CORS preflight, so this goes out as a plain-text
   * body to stay a "simple" request. The gateway parses it as JSON.
   */
  function call(payload) {
    var user = firebase.auth().currentUser;
    if (!user) return Promise.reject(new Error('Sign in first.'));

    return user.getIdToken().then(function (idToken) {
      var body = JSON.stringify(Object.assign({ idToken: idToken, action: 'lookup' }, payload));
      return fetch(ROSTER_GATEWAY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: body
      });
    }).then(function (res) {
      return res.json();
    }).then(function (data) {
      if (!data || data.ok === false) {
        throw new Error((data && data.error) || 'Lookup failed.');
      }
      return data;
    });
  }

  // The portal keeps its own roster (roster/{roll} and rosterByName/{key}),
  // written whenever an admin saves a member. Look there first; the Apps
  // Script gateway is only a fallback for names not saved there yet.
  function rollKey(v) { var m = String(v == null ? '' : v).match(/\d+/); return m ? String(parseInt(m[0], 10)) : ''; }
  function nameKey(v) { return String(v == null ? '' : v).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''); }

  function fromDb(path) {
    try {
      return firebase.database().ref(path).once('value').then(function (s) { return s.val(); });
    } catch (e) { return Promise.resolve(null); }
  }

  function byRollNumber(rollNumber) {
    var rk = rollKey(rollNumber);
    if (!rk) return Promise.resolve({ found: false });
    return fromDb('roster/' + rk).then(function (v) {
      if (v && v.name) return { ok: true, found: true, rollNumber: rk, rollAsListed: rk, name: v.name };
      return isConfigured() ? call({ rollNumber: rollNumber }) : { found: false };
    }).catch(function () { return isConfigured() ? call({ rollNumber: rollNumber }) : { found: false }; });
  }

  function byName(name) {
    var nk = nameKey(name);
    if (!nk) return Promise.resolve({ found: false });
    return fromDb('rosterByName/' + nk).then(function (v) {
      if (v && v.roll) return { ok: true, found: true, rollNumber: v.roll, rollAsListed: v.roll, name: v.name || name };
      return isConfigured() ? call({ name: name }) : { found: false };
    }).catch(function () { return isConfigured() ? call({ name: name }) : { found: false }; });
  }

  /**
   * Wire two inputs together. Filling one looks up the other and fills it in,
   * but never overwrites something already typed: a brother who goes by a
   * different name than the roll lists keeps what they entered.
   * Returns a function that drops the lookup that is still running: its answer
   * is not for the form any more (another account signed in).
   */
  function attachAutofill(opts) {
    var nameInput = opts.nameInput;
    var rollInput = opts.rollInput;
    var statusEl = opts.statusEl;
    if (!nameInput || !rollInput || !isConfigured()) return function () {};

    var busy = false, run = 0;

    function say(msg, kind) {
      if (!statusEl) return;
      statusEl.textContent = msg || '';
      statusEl.style.color = kind === 'error' ? 'var(--bad)'
        : (kind === 'ok' ? 'var(--good)' : 'var(--muted)');
      statusEl.classList.toggle('hidden', !msg);
    }

    function norm(v) {
      return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function lookup(fromRoll) {
      if (busy) return;
      var query = fromRoll ? rollInput.value : nameInput.value;
      var target = fromRoll ? nameInput : rollInput;
      if (!String(query || '').trim()) return;

      busy = true;
      var mine = ++run;
      say('Checking the chapter roll…');

      (fromRoll ? byRollNumber(query) : byName(query))
        .then(function (res) {
          if (mine !== run) return;
          if (res.found) {
            var incoming = fromRoll ? res.name : res.rollNumber;
            var existing = String(target.value || '').trim();

            if (!existing) {
              target.value = incoming;
              say('Matched ' + res.name + ' (roll #' + res.rollNumber + ').', 'ok');
            } else if (norm(existing) === norm(incoming)) {
              say('Matched ' + res.name + ' (roll #' + res.rollNumber + ').', 'ok');
            } else {
              // Google pre-fills the name box, and a brother may go by something
              // other than what the roll lists. Say what the roll has rather than
              // overwriting what they typed.
              say('Roll #' + res.rollNumber + ' is listed as ' + res.name +
                  '. Keep what you entered if that is you.', 'ok');
            }
          } else if (res.ambiguous) {
            say('More than one brother has that name. Enter your roll number instead.', 'error');
          } else {
            say(fromRoll
              ? "That roll number isn't on the chapter roll. Check it, or just type your name."
              : "Couldn't find that name on the roll. Enter your roll number instead.", 'error');
          }
        })
        .catch(function (err) {
          // Autofill is a convenience; never block someone from registering.
          console.warn('Roster lookup failed', err);
          if (mine === run) say('');
        })
        .finally(function () { busy = false; });
    }

    rollInput.addEventListener('blur', function () { lookup(true); });
    nameInput.addEventListener('blur', function () { lookup(false); });
    rollInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); rollInput.blur(); }
    });
    return function () { run++; busy = false; };
  }

  // ── Brother List sync (RosterGateway version 2: admins and members holders) ──

  var OLD_SCRIPT = 'The Brother List script needs the new version (owner step).';
  var LIST_MAX = 200;   // the script's MAX_ROWS: a longer list goes in parts of this many

  function rosterError(message, code) {
    var err = new Error(message);
    err.code = code;
    return err;
  }

  /**
   * One POST, the same plain-text JSON body as call() (Apps Script cannot answer a CORS preflight). The sign-in token
   * goes in the body, never the URL, and only when withToken. Resolves with the reply when it says ok: true.
   */
  function post(payload, withToken) {
    if (!isConfigured()) return Promise.reject(rosterError('The Brother List script is not set up.', 'not-deployed'));
    var user = withToken ? firebase.auth().currentUser : null;
    if (withToken && !user) return Promise.reject(rosterError('You are signed out. Sign in again.', 'signed-out'));
    return (withToken ? user.getIdToken() : Promise.resolve('')).then(function (idToken) {
      var body = {};
      Object.keys(payload).forEach(function (k) { body[k] = payload[k]; });
      if (idToken) body.idToken = idToken;
      return fetch(ROSTER_GATEWAY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body)
      }).then(null, function () {
        throw rosterError('Could not reach the Brother List script. Check your connection and try again.', 'network');
      });
    }).then(function (res) {
      return res.json().then(null, function () {
        throw rosterError('The Brother List script sent back something unexpected. Try again.', 'bad-reply');
      });
    }).then(function (data) {
      if (data && data.ok === true) return data;
      var msg = (data && typeof data.error === 'string' && data.error) || 'The Brother List script turned that down.';
      // Version 1 answers an action it does not know with "Unknown action: ..." and no code.
      if (data && !data.code && /^Unknown action/.test(msg)) throw rosterError(OLD_SCRIPT, 'old-script');
      throw rosterError(msg, (data && data.code) || 'error');
    });
  }

  /** The live script's version (no sign-in). Version 1 did not say, so a reply without a number is 1. */
  function version() {
    return post({ action: 'ping' }, false).then(function (d) {
      return typeof d.version === 'number' ? d.version : 1;
    });
  }

  /**
   * The Brother List rows for these roll numbers: one answer per roll, in order (see RosterGateway.gs rowsFor). More
   * than LIST_MAX rolls are asked in parts, one after another; any part that fails fails the whole read.
   */
  function rowsFor(rolls) {
    var out = [];
    function part(i) {
      if (i >= rolls.length) return Promise.resolve(out);
      return post({ action: 'rowsFor', rolls: rolls.slice(i, i + LIST_MAX) }, true).then(function (d) {
        if (!Array.isArray(d.rows)) throw rosterError('The Brother List script sent back something unexpected. Try again.', 'bad-reply');
        out = out.concat(d.rows);
        return part(i + LIST_MAX);
      });
    }
    return part(0);
  }

  /**
   * Writes the ticked cells: rows [{ roll, name, fields: { field: { to, from } } }] -> one result per row, in order.
   * More than LIST_MAX rows go in parts, one after another. When a later part fails, the earlier parts were written:
   * it resolves with their results, the rows of the failed parts have none (the page says "no answer"), and the
   * array's error property holds the error of the part that failed (the page shows its message).
   */
  function updateRows(rows) {
    var out = [];
    function part(i) {
      if (i >= rows.length) return Promise.resolve(out);
      return post({ action: 'updateRows', rows: rows.slice(i, i + LIST_MAX) }, true).then(function (d) {
        if (!Array.isArray(d.results)) throw rosterError('The Brother List script sent back something unexpected. Check the Brother List again.', 'bad-reply');
        return d.results;
      }).then(function (results) {
        out = out.concat(results);
        return part(i + LIST_MAX);
      }, function (err) {
        if (!out.length) throw err;   // nothing written yet: the page shows the error
        out.error = err;
        return out;
      });
    }
    return part(0);
  }

  global.PortalRoster = {
    isConfigured: isConfigured,
    byRollNumber: byRollNumber,
    byName: byName,
    attachAutofill: attachAutofill,
    LIST_VERSION: 2,
    OLD_SCRIPT: OLD_SCRIPT,
    version: version,
    rowsFor: rowsFor,
    updateRows: updateRows
  };
})(typeof window !== 'undefined' ? window : this);
