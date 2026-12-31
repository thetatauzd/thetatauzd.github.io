/**
 * Portal Authentication – Google Sign-In, role check, persistent session.
 * Depends: firebase-config.js, Firebase Auth compat loaded in page.
 */
(function(global) {
  'use strict';

  const auth = typeof firebase !== 'undefined' ? firebase.auth() : null;
  const db = typeof firebase !== 'undefined' ? firebase.database() : null;

  if (!auth) {
    console.warn('Portal auth: Firebase Auth not loaded.');
    return;
  }

  // On phones and Safari the library first loads a hidden Google frame, and waits for it before it looks at who is signed
  // in. Only the sign-in window needs that frame, so every page but the sign-in page skips it. These are the library's own
  // private names (Firebase 9.22.0): if a new version renames them, the pages only load as slowly as before.
  if (pageName(global.location && global.location.pathname) !== 'login') {
    try {
      Object.defineProperty(auth._delegate._popupRedirectResolver, '_shouldInitProactively', { value: false });
    } catch (e) {}
  }

  // What the wall says while a page loads (js/wall.js, first in each page's head).
  var wall = global.PortalWall || { step: function () {}, stuck: function () {}, lock: function () {}, done: function () {}, watchReads: function () {} };

  /** @type {{ uid: string, email: string, name: string, role: string } | null } */
  let currentUserProfile = null;

  /**
   * Get current Firebase user. Persistence is set to LOCAL so brothers stay logged in.
   */
  function getAuth() {
    return auth;
  }

  /**
   * Ensure persistence is LOCAL (survives browser close).
   */
  function setPersistence() {
    if (auth && firebase.auth.Auth.Persistence) {
      auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function(err) {
        console.warn('setPersistence failed', err);
      });
    }
  }

  /**
   * Fetch user profile from Realtime Database. Returns { name, rollNumber, role, status, pledgedIn, ... } or null.
   * pledgedIn: the term a new brother pledged (OpsCore.pledgeRules), or null. status defaults to 'active' (or 'pending')
   * when the record has none; statusStored says whether the record itself holds one (the update takeover asks only those).
   * Rejects when the record could not be read.
   */
  function readUserProfile(uid) {
    if (!db || !uid) return Promise.resolve(null);
    return db.ref('users/' + uid).once('value').then(function(snap) {
      const val = snap.val();
      return val ? { name: val.name, rollNumber: val.rollNumber || '', role: val.role || 'pending', email: val.email,
        status: val.status || (val.role === 'pending' ? 'pending' : 'active'), statusStored: typeof val.status === 'string' && val.status !== '',
        pledgedIn: val.pledgedIn || null, positions: val.positions || {}, perms: val.perms || {} } : null;
    });
  }

  /**
   * Get current user's profile, always read fresh from the database so role changes (pending -> brother/admin) take
   * effect immediately. No record: 'pending'. Rejects when the record could not be read, which is not the same thing.
   */
  function getCurrentUserProfile() {
    const user = auth.currentUser;
    if (!user) {
      currentUserProfile = null;
      return Promise.resolve(null);
    }
    return readUserProfile(user.uid).then(function(profile) {
      if (profile) {
        currentUserProfile = {
          uid: user.uid, email: user.email, name: profile.name,
          rollNumber: profile.rollNumber || '', role: profile.role,
          status: profile.status, statusStored: profile.statusStored, pledgedIn: profile.pledgedIn, positions: profile.positions, perms: profile.perms
        };
      } else {
        currentUserProfile = {
          uid: user.uid, email: user.email, name: user.displayName || '',
          rollNumber: '', role: 'pending', status: 'pending', positions: {}, perms: {}
        };
      }
      return currentUserProfile;
    });
  }

  // ── While the wall is up ──

  var SILENT_MS = 6000;           // connected, but no answer for this long: the connection has gone silent
  var NO_CONNECTION_MS = 12000;   // no connection this long after sign-in (a weak line can need 9 s)
  var RETRY_MS = 1000;

  /**
   * The database library can wait on a silent connection for 30 seconds or for ever. While the profile is unanswered,
   * close it and open it again, once: the waiting reads are sent again on the new one. Returns the function that stops
   * the watch. Never used once the page is shown, where it would cut off a save or a vote.
   */
  function watchConnection() {
    var info = null, timer = null, used = false;
    function arm(ms) { clearTimeout(timer); if (!used) timer = setTimeout(reconnect, ms); }
    function reconnect() { used = true; try { db.goOffline(); db.goOnline(); } catch (e) {} }
    function onChange(snap) {
      if (snap.val() === true) wall.step('connected');
      arm(snap.val() === true ? SILENT_MS : NO_CONNECTION_MS);
    }
    arm(NO_CONNECTION_MS);
    try { info = db.ref('.info/connected'); info.on('value', onChange); } catch (e) {}
    return function () { used = true; clearTimeout(timer); try { info.off('value', onChange); } catch (e) {} };
  }

  /** read() with the watch above, and once more when it fails. Rejects when that fails too. */
  function readPatiently(read) {
    var stop = watchConnection();
    return read().catch(function() {
      return new Promise(function(resolve) { setTimeout(resolve, RETRY_MS); }).then(read);
    }).then(function(profile) { stop(); return profile; }, function(err) { stop(); throw err; });
  }

  /**
   * For the sign-in page: the account record, or null when there is none yet (a new sign-up). Rejects when it could not
   * be read, which is not the same thing.
   */
  function getUserProfile(uid) {
    return readPatiently(function() { return readUserProfile(uid); });
  }

  /**
   * The profile the wall opens for. When it cannot be read the wall stays up and says so (this never settles). It is not
   * taken for a pending sign-up.
   */
  function profileForWall() {
    return readPatiently(getCurrentUserProfile).then(function(profile) { wall.step('account'); return profile; }, function(err) {
      wall.stuck('account');
      return new Promise(function() {});
    });
  }

  // Pages that load ops-db.js but read the settings later, forced, or not at all.
  var NO_EARLY_SETTINGS = ['family-tree', 'settings', 'semester', 'site-admin'];
  var earlyWindows = null;

  /**
   * Sent together with the profile read instead of after it: the update windows (openUpdate uses this answer) and the
   * chapter settings (PortalOps keeps them). The rules refuse both to a pending sign-up, and nothing is shown before the
   * wall opens.
   */
  function askEarly() {
    var page = pageName(global.location.pathname), ops = global.PortalOps;
    if (UPDATE_EXEMPT_PAGES.indexOf(page) === -1) {
      earlyWindows = db.ref('updateWindows').once('value');
      earlyWindows.catch(function() {});
    }
    if (ops && ops.loadSettings && NO_EARLY_SETTINGS.indexOf(page) === -1) ops.loadSettings().catch(function() {});
  }

  /**
   * Require auth and non-pending. Resolve with profile or redirect to login/pending.
   * Then the semester update takeover (updateTakeover, below): a brother who must send this semester's update is
   * sent to the update page first, and the promise stays unresolved while the browser leaves.
   * The wall opens only when both sign-in and the profile have answered. While they have not, js/wall.js says so.
   */
  function requireAuth(opts) {
    opts = opts || {};
    installBfcacheGuard();
    // The voting pages are left alone: they open their own reads all evening.
    if (VOTING_PAGES.indexOf(pageName(global.location.pathname)) === -1) wall.watchReads(firebase.database.Query && firebase.database.Query.prototype);
    return new Promise(function(resolve, reject) {
      const unsub = auth.onAuthStateChanged(function(user) {
        unsub();
        if (!user) {
          if (opts.redirect !== false) {
            window.location.href = 'login?redirect=' + encodeURIComponent(window.location.pathname + window.location.search + window.location.hash);
          } else {
            resolve(null);
          }
          return;
        }
        wall.step('signin');
        setPersistence();
        var asked = profileForWall();
        askEarly();
        asked.then(function(profile) {
          if (!profile) {
            if (opts.redirect !== false) window.location.href = 'login';
            resolve(null);
            return;
          }
          if (profile.role === 'pending' && opts.page !== 'pending') window.location.href = 'pending';
          updateTakeover(profile).then(function (term) {
            if (!term) { resolve(profile); return; }
            var l = global.location;
            l.replace('/portal/update?return=' + encodeURIComponent(l.pathname + l.search + l.hash));
            // The wall stays up while the browser leaves; if it has not left after a while, the page loads anyway.
            setTimeout(function () { resolve(profile); }, LEAVE_WAIT_MS);
          });
        });
      });
    });
  }

  /**
   * Require admin role. Redirect to portal home if not admin. requireRegent and requireStandards (the Regent display and
   * Session control) are this same gate: those pages stay admin-only. Do not widen them without the owner.
   */
  function requireAdmin() {
    return requireAuth({ page: 'admin' }).then(function(profile) {
      if (profile && profile.role !== 'admin') {
        window.location.href = '/portal';
        return null;
      }
      return profile;
    });
  }

  /**
   * True when the profile may do `perm` (finance, attendance, standards,
   * service, pledges, settings). Admin may do everything.
   */
  function hasPerm(profile, perm) {
    if (!profile) return false;
    if (profile.role === 'admin') return true;
    return !!(profile.perms && profile.perms[perm]);
  }

  /**
   * Require any one of the listed capabilities (or admin). Redirects home otherwise.
   * requirePerm('finance') or requirePerm(['attendance', 'standards']).
   */
  function requirePerm(perms, opts) {
    var list = Array.isArray(perms) ? perms : [perms];
    return requireAuth(Object.assign({ page: list[0] }, opts || {})).then(function(profile) {
      if (!profile) return null;
      var ok = list.some(function(p) { return hasPerm(profile, p); });
      if (!ok) { window.location.href = '/portal'; return null; }
      return profile;
    });
  }

  /**
   * An officer is an admin, anyone holding a position (users/{uid}/positions
   * exists), or anyone with a capability set to true in users/{uid}/perms.
   * Officers see the Officer tools menu, their card on Home (home-officer.js) and Officer help; brothers do not.
   */
  function isOfficer(profile) {
    if (!profile) return false;
    if (profile.role === 'admin') return true;
    var pos = profile.positions || {}, perms = profile.perms || {};
    if (Object.keys(pos).length > 0) return true;
    return Object.keys(perms).some(function(k) { return perms[k] === true; });
  }

  /**
   * An approved member: every account that is not a pending sign-up (role or status 'pending'), pledges included;
   * admins always. The Resume bank's test (menu and page): every member may open it, pledges too (owner's decision,
   * December 2026).
   */
  function isMember(profile) {
    if (!profile) return false;
    if (profile.role === 'admin') return true;
    return profile.role !== 'pending' && profile.status !== 'pending';
  }

  /**
   * May send hours and excuse requests: Active brothers and pledges, as the database rules say, and admins. Co-op,
   * Abroad and Alumni members may not, so the menu, Home and Stats leave those forms out for them.
   */
  function canSubmit(profile) {
    if (!isMember(profile)) return false;
    var status = profile.status || 'active';
    return profile.role === 'admin' || status === 'active' || status === 'pnm';
  }

  /** May log PD hours: Active brothers, as the rules of pdHours/{term} say, and admins. Pledges owe none. */
  function canLogPd(profile) {
    return canSubmit(profile) && (profile.role === 'admin' || (profile.role !== 'pnm' && profile.status !== 'pnm'));
  }

  /** May read the chapter minutes: every approved member but a pledge, as the rules of minutes/{term} say, and admins. */
  function canReadMinutes(profile) {
    return isMember(profile) && (profile.role === 'admin' || (profile.role !== 'pnm' && profile.status !== 'pnm'));
  }

  /** A pledge: also with the old role alone. An admin is never treated as one. */
  function isPledge(profile) {
    return !!profile && profile.role !== 'admin' && (profile.role === 'pnm' || profile.status === 'pnm');
  }

  /** What a form says when someone who may not send opens it. what: 'send excuse requests'; label: his status's name; brothersOnly: pledges may not either. */
  function cannotSubmitText(what, label, brothersOnly) {
    return 'Only Active brothers ' + (brothersOnly ? '' : 'and pledges ') + 'can ' + what + '. You are listed as ' + label + '. If that is wrong, ask an admin to change your status.';
  }

  /**
   * Sign in with Google. Returns promise. Google always asks which account: many have a USC and a personal one, and
   * the last one used would be taken without a question.
   */
  function signInWithGoogle() {
    setPersistence();
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return auth.signInWithPopup(provider);
  }

  /**
   * Sign out.
   */
  function signOut() {
    clearSavedVotes();
    setOpenFor(null);
    return auth.signOut().then(function() {
      currentUserProfile = null;
    });
  }

  /**
   * Secret ballot on a shared phone: the Voting page keeps unsent picks and scorecard progress
   * on the phone (pending_*, quiz_*) and the joined session (voting_session), the Weekly form of a pledge
   * what has not been sent yet (pledge_week_*). Sign-out removes them so the next person who signs in never
   * sees them.
   */
  function clearSavedVotes() {
    try {
      var ls = window.localStorage, drop = [];
      for (var i = 0; i < ls.length; i++) {
        var k = ls.key(i);
        if (k && (k.indexOf('pending_') === 0 || k.indexOf('quiz_') === 0 || k.indexOf('pledge_week_') === 0 || k === 'voting_session')) drop.push(k);
      }
      drop.forEach(function(k) { ls.removeItem(k); });
    } catch (e) {}
  }

  /**
   * Register new brother (create/update user record with role pending). Call after Google sign-in.
   */
  function registerBrother(uid, email, name, rollNumber, requestedStatus) {
    if (!db) return Promise.reject(new Error('Database not loaded'));
    const ref = db.ref('users/' + uid);
    return ref.once('value').then(function(snap) {
      if (snap.exists() && snap.val().role !== 'pending') {
        return Promise.resolve(); // already approved
      }
      return ref.set({
        email: email || '',
        name: name || '',
        rollNumber: rollNumber || '',
        requestedStatus: (requestedStatus === 'pnm' || requestedStatus === 'alumnus') ? requestedStatus : 'active',
        role: 'pending',
        createdAt: new Date().toISOString()
      });
    });
  }

  /**
   * Remove the auth wall and show page content. Called automatically by initNav;
   * pages that skip initNav (e.g. pending.html) should call this explicitly.
   */
  function revealPage() {
    shownTo = auth.currentUser ? auth.currentUser.uid : null;
    setOpenFor(shownTo);
    wall.done();
    document.body.classList.remove('auth-pending');
    var sp = document.getElementById('auth-spinner');
    if (sp) sp.remove();
  }

  var shownTo = null;   // the uid this page was last shown to

  /**
   * Who the portal is open for in this browser, written when a page is shown and removed at sign-out. A page kept for
   * Back asks this, because its own memory still says who was signed in when it was left.
   */
  var OPEN_FOR = 'portalOpenFor';
  function setOpenFor(uid) { try { if (uid) window.localStorage.setItem(OPEN_FOR, uid); else window.localStorage.removeItem(OPEN_FOR); } catch (e) {} }
  function openFor() { try { return window.localStorage.getItem(OPEN_FOR); } catch (e) { return null; } }

  /**
   * An officer page's first load failed (network, rules, a bug): say so in its #page-status line at the top; the details
   * go to the console. Pass it to .catch as it is.
   */
  function loadFailed(err) {
    console.error('Page load failed', err);
    var el = document.getElementById('page-status');
    if (!el) return;
    el.textContent = 'Could not load this page. Reload, or check that you are signed in.';
    el.classList.remove('hidden');
  }

  /**
   * Re-lock the page behind the auth wall (used by bfcache guard).
   */
  function lockPage() {
    document.body.classList.add('auth-pending');
    if (!document.getElementById('auth-spinner')) {
      var sp = document.createElement('div');
      sp.className = 'auth-spinner';
      sp.id = 'auth-spinner';
      sp.innerHTML = '<div class="sp"></div>';
      document.body.insertBefore(sp, document.body.firstChild);
    }
    wall.lock();
  }

  /**
   * Phones: in a table.edit-table.row-fold each row shows only its .fold-keep cell until its Edit button (ROW_MORE)
   * is tapped (css/portal.css, "Edit table"). openRows(tbody) lists the open rows by their data-uid or data-key;
   * openRows(tbody, list) opens them again after the rows were redrawn.
   */
  var ROW_MORE = '<button type="button" class="btn-text row-more" aria-expanded="false">Edit</button>';
  function setRowOpen(tr, open) {
    var b = tr.querySelector('.row-more');
    tr.classList.toggle('is-open', open);
    if (b) { b.setAttribute('aria-expanded', String(open)); b.textContent = open ? 'Close' : 'Edit'; }
  }
  function openRows(tbody, list) {
    var id = function(tr) { return tr.getAttribute('data-uid') || tr.getAttribute('data-key'); };
    if (!list) return Array.prototype.map.call(tbody.querySelectorAll('tr.is-open'), id);
    Array.prototype.forEach.call(tbody.querySelectorAll('tr'), function(tr) { if (list.indexOf(id(tr)) !== -1) setRowOpen(tr, true); });
    return list;
  }
  if (global.document && global.document.addEventListener) global.document.addEventListener('click', function(e) {
    var b = e.target && e.target.closest ? e.target.closest('.row-more') : null;
    if (b) setRowOpen(b.closest('tr'), !b.closest('tr').classList.contains('is-open'));
  });

  var bfcacheGuardInstalled = false;

  /**
   * Guard against the browser back-button restoring a cached authenticated page.
   * On bfcache restore, re-lock the page and verify the user is still signed in. It opens again only for the person it
   * was shown to, while nobody has signed out since. Otherwise it starts over, as does a page that never opened (no
   * access, or it was left while loading).
   */
  function installBfcacheGuard() {
    if (bfcacheGuardInstalled) return;
    bfcacheGuardInstalled = true;
    window.addEventListener('pageshow', function(e) {
      if (!e.persisted) return;
      lockPage();
      if (!shownTo || openFor() !== shownTo) { window.location.reload(); return; }
      var unsub = auth.onAuthStateChanged(function(user) {
        unsub();
        if (user && user.uid === shownTo) {
          revealPage();
        } else if (user) {
          window.location.reload();
        } else {
          window.location.replace('login');
        }
      });
    });
  }

  /**
   * Every page of the portal, in one place. The header menus and Home (js/home-lists.js) are both drawn from this, so a new
   * page is added to both by adding one line here, and none can be in one and missing in the other (scripts/home-tests.js).
   *   me: his own things, under his name. chapter: the pages everybody shares. ops: Officer tools. admin: role 'admin' only.
   *   perm: shown to holders of any listed capability (admins always)
   *   roles: shown to those legacy roles
   *   officer: shown to officers only (see isOfficer)
   *   updateOpen: shown while a semester update window is open and he is asked (profile.updateTerm, set by the takeover)
   *   approved: not shown to a pending sign-up (isMember)
   *   sends: a form only Active brothers and pledges may send (canSubmit)
   *   pd: the PD hours form, Active brothers only (canLogPd)
   *   minutes: brothers only, no pledges (canReadMinutes)
   *   pledge: true for a page only pledges have, false for one they do not (isPledge)
   *   button: the id of its big button on Home, so the lists there leave it out (each page is on Home once)
   *   home: what the maroon card on Home calls it, when that says more than the label
   *   also: another page this entry stands for (the PD leaderboard, reached from the service one)
   *   section: a heading for the links after it, shown only when the person can see one of them
   */
  var NAV = {
    me: [
      { href: 'update', label: 'Semester update', button: 'qa-update', updateOpen: true },
      { href: 'pledge-week', label: 'Weekly form', button: 'qa-week', pledge: true },
      { href: 'tracker', label: 'Stats', button: 'open-stats' },
      { href: 'excuse', label: 'Request an excuse', button: 'qa-excuse', sends: true, pledge: false },
      { href: 'log-service', label: 'Log service hours', button: 'qa-service', sends: true },
      { href: 'log-pd', label: 'Log PD hours', button: 'qa-pd', pd: true }
    ],
    chapter: [
      { href: 'voting', label: 'Voting', button: 'qa-voting', pledge: false },
      { href: 'minutes', label: 'Chapter minutes', minutes: true },
      { href: 'service-board', label: 'Leaderboards', approved: true, also: 'pd-board' },
      { href: 'brothers', label: 'Brothers', approved: true },
      { href: 'family-tree', label: 'Family tree' },
      { href: 'resume-bank', label: 'Resume bank', approved: true }
    ],
    ops: [
      { section: 'Week to week' },
      { href: 'attendance', label: 'Attendance', home: 'Take attendance', perm: ['attendance', 'standards'] },
      { href: 'minutes-edit', label: 'Write minutes', perm: ['attendance'] },
      { href: 'email', label: 'Email the chapter', perm: ['members'] },
      { href: 'standards-board', label: 'Demerits', perm: ['standards', 'settings'] },
      { href: 'treasurer', label: 'Treasurer', home: 'Payment dashboard', perm: ['finance'] },
      { href: 'service', label: 'Review service hours', perm: ['service', 'standards'] },
      { href: 'pd-hours', label: 'Review PD hours', perm: ['pd'] },
      { href: 'timer', label: 'Event timer', roles: ['rush_chair', 'admin'] },
      { section: 'Voting' },
      { href: 'standards', label: 'Session control', roles: ['admin'] },
      { href: 'regent', label: 'Regent display', roles: ['admin'] },
      { href: 'history', label: 'Session history', roles: ['admin'] },
      { section: 'Pledges and members' },
      { href: 'marshal', label: 'Pledge dashboard', perm: ['pledges', 'standards'] },
      { href: 'brother-updates', label: 'Brother updates', perm: ['members'] },
      { section: 'Semester' },
      { href: 'semester', label: 'Semester setup', perm: ['settings', 'attendance'] },
      { href: 'settings', label: 'Chapter settings', perm: ['settings'] },
      { section: 'Help' },
      { href: 'help', label: 'Officer help', officer: true }
    ],
    admin: [
      { section: 'People' },
      { href: 'admin', label: 'User management' },
      { section: 'Site' },
      { href: 'site-admin', label: 'Website' },
      { href: 'newsletters-admin', label: 'Newsletters' },
      { href: 'portal-links', label: 'Portal links' }
    ]
  };
  var HOME = { href: '/portal', label: 'Home' }, PUBLIC_SITE = { href: '/', label: 'Back to site' };

  /** The NAV entries of one group this profile may see (sections included; a section with no link left under it is not). */
  function visibleNav(group, profile) {
    if (group === 'admin' && !(profile && profile.role === 'admin')) return [];
    return (NAV[group] || []).filter(function(it) {
      if (it.perm && !it.perm.some(function(p) { return hasPerm(profile, p); })) return false;
      if (it.roles && it.roles.indexOf((profile && profile.role) || '') === -1) return false;
      if (it.officer && !isOfficer(profile)) return false;
      if (it.updateOpen && !(profile && profile.updateTerm)) return false;
      if (it.approved && !isMember(profile)) return false;
      if (it.sends && !canSubmit(profile)) return false;
      if (it.pd && !canLogPd(profile)) return false;
      if (it.minutes && !canReadMinutes(profile)) return false;
      if (typeof it.pledge === 'boolean' && it.pledge !== isPledge(profile)) return false;
      return true;
    }).filter(function(it, i, seen) {
      return !it.section || !!(seen[i + 1] && seen[i + 1].href);
    });
  }

  /**
   * The pages of someone who runs one part of the site, for the card at the top of Home: the Officer tools his
   * capabilities open, and the Event timer for a Recruitment Chair. Empty for an admin, for anyone who rules on excuses
   * and for anyone with more than MAX_CHAIR_PAGES of them (exec, also one who misses a capability): they get
   * execPages and the list on the Officer tools card.
   */
  var MAX_CHAIR_PAGES = 4;
  function chairPages(profile) {
    if (!profile || hasPerm(profile, 'standards')) return [];
    var mine = visibleNav('ops', profile).filter(function(it) { return it.perm || it.roles; });
    return mine.length > MAX_CHAIR_PAGES ? [] : mine;
  }

  /**
   * The big buttons on Home for exec, who open most or all pages: only the ones that are that position's own job (owner's
   * decision, December 2026), and only with the capability the page asks for. This picks what Home shows, never who may
   * open a page. Anyone else with that many pages has the list alone. Excuse requests are a part of the Demerits page, so
   * they have no menu entry.
   */
  var EXEC_PAGES = {
    regent: ['standards-board#excuses', 'standards-board'],
    vice_regent: ['standards-board#excuses', 'standards-board'],
    standards_chair: ['standards-board#excuses', 'standards-board'],
    scribe: ['attendance'],
    treasurer: ['treasurer'],
    // The chairs who run a page have the card from chairPages. These are for a chair who is also an admin or on exec.
    community_service_chair: ['service'],
    professional_development_chair: ['pd-hours'],
    recruitment_chair: ['timer']
  };
  var EXCUSE_REQUESTS = { href: 'standards-board#excuses', label: 'Review excuses', perm: ['standards'] };
  function execPages(profile) {
    if (!profile || chairPages(profile).length) return [];
    var held = profile.positions || {}, mine = [];
    Object.keys(EXEC_PAGES).forEach(function(key) { if (held[key]) mine = mine.concat(EXEC_PAGES[key]); });
    return (hasPerm(profile, 'standards') ? [EXCUSE_REQUESTS] : []).concat(visibleNav('ops', profile))
      .filter(function(it) { return mine.indexOf(it.href) !== -1; });
  }

  /** Whether a menu entry is the page now open (index.html is Home; "Back to site" never is). */
  function isCurrentPage(it) {
    var here = pageName(global.location && global.location.pathname);
    return !!here && !!it.href && (pageName(it.href) === (here === 'index' ? 'portal' : here) || it.also === here);
  }

  /** Menu entries as HTML. Each heading and its links are one labelled group; id starts the headings' ids (one per menu). */
  function navItemsHtml(items, id) {
    var html = '', groups = 0;
    items.forEach(function(it) {
      if (it.section) {
        var label = id + '-' + (++groups);
        html += (groups > 1 ? '</div>' : '') + '<div class="dd-group" role="group" aria-labelledby="' + label + '">' +
          '<div class="dd-section-label" id="' + label + '">' + it.section + '</div>';
        return;
      }
      html += '<a href="' + it.href + '"' + (/^https:/.test(it.href) ? ' target="_blank" rel="noopener"' : '') +
        (isCurrentPage(it) ? ' aria-current="page"' : '') + '>' + it.label + '</a>';
    });
    return html + (groups ? '</div>' : '');
  }

  /** Text for innerHTML (a name is typed by the brother at registration). */
  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, function(c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /** One menu folded into the phone sheet: a button that opens its links in place. It starts open on a page it holds. */
  function navFoldHtml(key, label, items, html) {
    var open = items.some(isCurrentPage);
    return '<button type="button" class="nav-fold" aria-expanded="' + open + '" aria-controls="nav-fold-' + key + '">' + label + '</button>' +
      '<div class="nav-fold-panel" id="nav-fold-' + key + '"' + (open ? '' : ' hidden') + '>' + html + '</div>';
  }

  /**
   * The phone Menu sheet: the laptop bar in one list. Home, the person's own pages under their name, Chapter, then
   * Officer tools when it holds a page they can open, then Admin (admins only), Back to site and Sign out.
   * Officer tools and Admin fold (navFoldHtml), so an officer's own pages fit on one screen.
   */
  function navSheetHtml(profile) {
    var ops = visibleNav('ops', profile), admin = visibleNav('admin', profile);
    return navItemsHtml([HOME]) +
      '<div class="dd-section-label">' + escHtml(profile.name || profile.email || 'Brother') + '</div>' +
      navItemsHtml(visibleNav('me', profile), 'sheet-me') +
      navItemsHtml([{ section: 'Chapter' }].concat(visibleNav('chapter', profile)), 'sheet-chapter') +
      (ops.length ? navFoldHtml('ops', 'Officer tools', ops, navItemsHtml(ops, 'sheet-ops')) : '') +
      (admin.length ? navFoldHtml('admin', 'Admin', admin, navItemsHtml(admin, 'sheet-admin')) : '') +
      '<div class="dd-divider"></div>' + navItemsHtml([PUBLIC_SITE]) + '<button type="button" class="dd-signout">Sign out</button>';
  }

  function buildMenus(profile) {
    var meMenu = document.getElementById('dd-menu');
    if (meMenu) meMenu.innerHTML = navItemsHtml(visibleNav('me', profile), 'dd-me') + '<div class="dd-divider"></div>' + navItemsHtml([PUBLIC_SITE]) + '<button type="button" class="dd-signout" id="btn-signout">Sign out</button>';
    [['chapter', 'chapter-dd-menu'], ['ops', 'ops-dd-menu'], ['admin', 'admin-dd-menu']].forEach(function(m) {
      var menu = document.getElementById(m[1]);
      if (menu) menu.innerHTML = navItemsHtml(visibleNav(m[0], profile), 'dd-' + m[0]);
    });
    var sheet = document.getElementById('nav-sheet');
    if (sheet) sheet.innerHTML = navSheetHtml(profile);
  }

  /**
   * Laptops: Home and Chapter in the header, left of Officer tools, Admin and the name. Made here, so every page (the 5
   * voting pages included) has them without new markup. Once per page.
   */
  function makeBar() {
    var ops = document.getElementById('ops-dropdown');
    if (!ops || !ops.parentNode || document.getElementById('nav-home')) return;
    var home = document.createElement('a'), chapter = document.createElement('div');
    home.id = 'nav-home';
    home.className = 'nav-home';
    home.href = HOME.href;
    home.textContent = HOME.label;
    if (isCurrentPage(HOME)) home.setAttribute('aria-current', 'page');
    chapter.id = 'chapter-dropdown';
    chapter.className = 'nav-dropdown';
    chapter.innerHTML = '<button type="button" class="nav-dropdown-toggle">Chapter</button><div class="nav-dropdown-menu" id="chapter-dd-menu"></div>';
    ops.parentNode.insertBefore(home, ops);
    ops.parentNode.insertBefore(chapter, ops);
  }

  /**
   * Phones (768px and under, see portal.css): one Menu button in place of the laptop bar. It opens
   * #nav-sheet, a full-width list under the header. Both go inside the header, so the auth wall hides them
   * and the 5 voting pages need no new markup. Made once per page; buildMenus fills the list.
   * Closed by the button, Escape, a tap outside (a see-through backdrop) or a link in it. A fold button (Officer
   * tools, Admin) opens or closes its own links and leaves the sheet open.
   */
  function makeNavSheet() {
    var header = document.querySelector('.portal-header');
    var info = header && header.querySelector('.user-info');
    if (!info) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'nav-menu-btn';
    btn.className = 'nav-menu-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'nav-sheet');
    btn.innerHTML = 'Menu<span class="nav-menu-icon" aria-hidden="true"></span>';
    info.appendChild(btn);

    var backdrop = document.createElement('div');
    backdrop.className = 'nav-sheet-backdrop';
    header.appendChild(backdrop);

    var sheet = document.createElement('div');
    sheet.id = 'nav-sheet';
    sheet.className = 'nav-sheet';
    sheet.setAttribute('role', 'navigation');
    sheet.setAttribute('aria-label', 'Portal menu');
    header.appendChild(sheet);

    function isOpen() { return sheet.classList.contains('open'); }
    function setOpen(open, refocus) {
      sheet.classList.toggle('open', open);
      backdrop.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        var first = sheet.querySelector('a, button');
        if (first) first.focus();
      } else if (refocus) {
        btn.focus();
      }
    }
    btn.addEventListener('click', function() { setOpen(!isOpen(), true); });
    backdrop.addEventListener('click', function() { setOpen(false, true); });
    sheet.addEventListener('click', function(e) {
      var fold = e.target.closest && e.target.closest('.nav-fold');
      if (fold) {
        var opening = fold.getAttribute('aria-expanded') !== 'true', panel = document.getElementById(fold.getAttribute('aria-controls'));
        fold.setAttribute('aria-expanded', opening ? 'true' : 'false');
        if (panel) panel.hidden = !opening;
        return;
      }
      var link = e.target.closest && e.target.closest('a');
      // A link that opens a new tab leaves this page behind: put focus back on the Menu button
      if (link) setOpen(false, link.getAttribute('target') === '_blank');
    });
    document.addEventListener('keydown', function(e) {
      if (isOpen() && (e.key === 'Escape' || e.key === 'Esc')) setOpen(false, true);
    });
    // Focus stays in the open sheet: tabbing on to anything outside it (and the Menu button) closes it
    function onFocusOut(e) {
      var to = e.relatedTarget;
      if (!isOpen() || !to) return;
      if (to === btn || sheet.contains(to)) return;
      setOpen(false, false);
    }
    sheet.addEventListener('focusout', onFocusOut);
    btn.addEventListener('focusout', onFocusOut);
    // Turning a phone to landscape (past 768px) must not leave the sheet open behind the laptop menus
    var mq = global.matchMedia && global.matchMedia('(max-width: 768px)');
    if (mq) {
      var onMq = function() { setOpen(false, false); };
      if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
    }
  }

  /**
   * The laptop dropdowns: one open at a time, closed by its button, Escape (focus goes back to the button), a click
   * outside, or focus moving on. The buttons' aria is set here, so no page (the voting pages included) needs new markup.
   */
  function wireDropdowns() {
    var dropdowns = [].slice.call(document.querySelectorAll('.nav-dropdown')).filter(function(dd) { return dd.querySelector('.nav-dropdown-toggle'); });
    function setOpen(dd, open) {
      dd.classList.toggle('open', open);
      dd.querySelector('.nav-dropdown-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    dropdowns.forEach(function(dd) {
      var toggle = dd.querySelector('.nav-dropdown-toggle'), menu = dd.querySelector('.nav-dropdown-menu');
      setOpen(dd, false);
      if (menu && menu.id) toggle.setAttribute('aria-controls', menu.id);
      toggle.addEventListener('click', function(e) {
        e.stopPropagation();
        var open = !dd.classList.contains('open');
        dropdowns.forEach(function(other) { setOpen(other, other === dd && open); });
      });
      dd.addEventListener('focusout', function(e) {
        if (e.relatedTarget && !dd.contains(e.relatedTarget)) setOpen(dd, false);
      });
    });
    document.addEventListener('click', function(e) {
      dropdowns.forEach(function(dd) { if (!dd.contains(e.target)) setOpen(dd, false); });
    });
    document.addEventListener('keydown', function(e) {
      if (e.key !== 'Escape' && e.key !== 'Esc') return;
      dropdowns.forEach(function(dd) {
        if (!dd.classList.contains('open')) return;
        setOpen(dd, false);
        dd.querySelector('.nav-dropdown-toggle').focus();
      });
    });
  }

  /**
   * Initialize the portal nav: role-based visibility, dropdown toggles, sign-out.
   * Admins get a separate "Admin" dropdown holding every admin-only tool; the
   * Officer tools dropdown shows when the person can open any page in it.
   * Call after auth resolves with a profile.
   */
  /** The Help link beside the title of every officer page: Officer help with only what is about that page, in a new tab. */
  function addHelpLink(profile) {
    var head = document.querySelector('.page-head'), here = pageName(global.location && global.location.pathname);
    if (!head || here === 'help' || !isOfficer(profile) || head.querySelector('.page-help')) return;
    if (!NAV.ops.concat(NAV.admin).some(function(it) { return it.href === here; })) return;
    var a = document.createElement('a');
    a.className = 'page-help';
    a.href = 'help?for=' + here;
    a.textContent = 'Help';
    a.target = '_blank'; a.rel = 'noopener';   // what is typed on the page stays there
    a.setAttribute('aria-label', 'Help with this page');
    head.classList.add('has-help');
    head.appendChild(a);
  }

  function initNav(profile) {
    revealPage();
    if (!profile) return;
    var role = profile.role || '';

    var nameEl = document.getElementById('user-name');
    if (nameEl) nameEl.textContent = profile.name || profile.email || 'Brother';

    if (!document.getElementById('nav-sheet')) makeNavSheet();
    makeBar();
    buildMenus(profile);
    addHelpLink(profile);

    if (role === 'admin') {
      var adminDd = document.getElementById('admin-dropdown');
      if (adminDd) adminDd.classList.remove('hidden');
    }

    // Officer tools shows when the person holds any capability it links to.
    var opsDd = document.getElementById('ops-dropdown');
    if (opsDd) opsDd.classList.toggle('hidden', !opsDd.querySelector('a'));

    wireDropdowns();

    var sheetEl = document.getElementById('nav-sheet');
    [document.getElementById('btn-signout'), sheetEl && sheetEl.querySelector('.dd-signout')].forEach(function(signoutBtn) {
      if (!signoutBtn) return;
      signoutBtn.addEventListener('click', function() {
        signOut().then(function() { window.location.href = 'login'; });
      });
    });
  }

  // ── Semester update takeover ──
  // A brother (active, co-op, abroad) who has not sent this semester's update is sent to the update page before any other
  // portal page (OpsCore.mustSendUpdate). A pledge is asked too, but only by the button on his Home. It never locks anyone out: an exempt page (the update
  // page, sign-in, pending, the voting pages, the Event timer, Attendance and Officer help) is left alone before anything is
  // fetched, an account whose record holds no status is not asked, and a read that fails, is refused (the rules not
  // yet published), returns junk or takes longer than UPDATE_WAIT_MS lets the page load.
  // Times are the database server's (.info/serverTimeOffset): the rules judge his own send by that clock.

  var UPDATE_WAIT_MS = 4000;     // the longest the takeover holds a page
  var LEAVE_WAIT_MS = 10000;     // after location.replace, the page loads anyway if the browser has not left
  // The exempt pages, checked before ops-core.js loads, so the voting pages (which do not load it) fetch nothing.
  // OpsCore.isUpdateExempt is the rule and has the same list; scripts/takeover-tests.js keeps the two in step.
  var UPDATE_EXEMPT_PAGES = ['update', 'login', 'pending', 'voting', 'standards', 'regent', 'history', 'chapter-results', 'timer', 'attendance', 'help'];
  var VOTING_PAGES = ['voting', 'standards', 'regent', 'history', 'chapter-results'];
  var SKIP_KEY = 'updateSkip:';
  var SKIP_MS = 12 * 3600 * 1000;   // a let-through lasts this long, for its term only
  var opsCoreLoading = null;

  /** A page's name: the last path part, lower case, without .html, a query, a hash or a trailing slash. */
  function pageName(pathname) {
    var parts = String(pathname == null ? '' : pathname).split(/[?#]/)[0].toLowerCase().split('/').filter(Boolean);
    return (parts[parts.length - 1] || '').replace(/\.html$/, '');
  }

  /** The cache number on this page's own auth.js tag ('57'), so a script loaded on demand is the one the page would load. */
  function pageVersion() {
    var tags = document.getElementsByTagName('script');
    for (var i = 0; i < tags.length; i++) {
      var m = /(?:^|\/)js\/auth\.js\?v=(\d+)/.exec(tags[i].getAttribute('src') || '');
      if (m) return m[1];
    }
    return '';
  }

  /** OpsCore, loading /portal/js/ops-core.js on a page that does not load it. Rejects when it cannot be loaded. */
  function loadOpsCore() {
    if (global.OpsCore) return Promise.resolve(global.OpsCore);
    if (!opsCoreLoading) {
      opsCoreLoading = new Promise(function (resolve, reject) {
        var v = pageVersion(), s = document.createElement('script');
        s.src = '/portal/js/ops-core.js' + (v ? '?v=' + v : '');
        s.onload = function () { if (global.OpsCore) resolve(global.OpsCore); else reject(new Error('ops-core.js did not load.')); };
        s.onerror = function () { opsCoreLoading = null; reject(new Error('ops-core.js could not be loaded.')); };
        (document.head || document.body).appendChild(s);
      });
    }
    return opsCoreLoading;
  }

  /**
   * Tools from other sites that few visits need, so a page loads one only when it is used. hash: the browser runs the file
   * only when it is exactly this one (openssl dgst -sha384 -binary FILE | openssl base64 -A). standards.html has the zip
   * tool in the page (scripts/site-parts.js): keep the two in step.
   */
  var TOOLS = {
    xlsx: { name: 'Excel', puts: 'XLSX', src: 'https://cdn.sheetjs.com/xlsx-0.20.0/package/dist/xlsx.full.min.js', hash: 'sha384-7hwyYzxURfZMLwHgvEKrYEmM5tX+1DVWK5iDR4R69bOQeY90Q8B8n9Cobuyqybhw' },
    jszip: { name: 'zip', puts: 'JSZip', src: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', hash: 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG' },
    jsqr: { name: 'QR code', puts: 'jsQR', src: 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js', hash: 'sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx' }
  };

  /**
   * A tool, loaded the first time it is asked for: resolves with what the file puts on the page (XLSX, JSZip, jsQR). Rejects
   * with a sentence for the page, and can then be asked again. btn: the button that needs it, off and saying so until then.
   */
  function loadTool(key, btn) {
    var tool = TOOLS[key], label;
    function ready() { btn.disabled = false; btn.textContent = label; }
    if (global[tool.puts]) return Promise.resolve(global[tool.puts]);
    if (!tool.loading) tool.loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      function failed() { tool.loading = null; reject(new Error('The ' + tool.name + ' tool could not be loaded. Check your connection and try again.')); }
      s.src = tool.src; s.integrity = tool.hash; s.crossOrigin = 'anonymous';
      s.onload = function () { if (global[tool.puts]) resolve(global[tool.puts]); else failed(); };
      s.onerror = failed;
      document.head.appendChild(s);
    });
    if (btn) {
      label = btn.textContent; btn.disabled = true; btn.textContent = 'Loading…';
      tool.loading.then(ready, ready);
    }
    return tool.loading;
  }

  /** Now in ms by the database server's clock (the rules' now): this device's clock plus .info/serverTimeOffset. */
  function serverNow() {
    return db.ref('.info/serverTimeOffset').once('value').then(function (s) {
      var off = s.val();
      if (typeof off !== 'number' || !isFinite(off)) throw new Error('The server time could not be read.');
      return Date.now() + off;
    });
  }

  /**
   * The newest open update window by the server clock: { term, windowRec, nowMs }, term and windowRec null when none
   * is open. Rejects when a read fails (the takeover then lets the page load; the update page says it could not load
   * and lets him go on).
   */
  function openUpdate() {
    var asked = earlyWindows;   // sent with the profile (askEarly), used once
    earlyWindows = null;
    return loadOpsCore().then(function (C) {
      function ask() { return db.ref('updateWindows').once('value'); }
      return Promise.all([asked ? asked.catch(ask) : ask(), serverNow()]).then(function (r) {
        var windows = r[0].val(), nowMs = r[1], term = C.openUpdateTerm(windows, nowMs);
        return { term: term, windowRec: term ? windows[term] : null, nowMs: nowMs };
      });
    });
  }

  /**
   * The update page calls this when it cannot take his update (the database refused it, or the page could not
   * load): this tab is not sent back to it again for that term (term: the open term, or nothing when the page could
   * not tell it) for SKIP_MS, so a broken form never holds him and a tab left open for weeks is asked again. A new tab
   * asks again at once.
   */
  function letThroughUpdate(uid, term) {
    var t = typeof term === 'string' && /^[FS]\d{2}$/.test(term) ? term : null;
    try { global.sessionStorage.setItem(SKIP_KEY + uid, JSON.stringify({ term: t, at: Date.now() })); } catch (e) {}
  }
  /** True while this tab's let-through for uid holds for term: the same term (or one set with none), less than SKIP_MS old. */
  function letThrough(uid, term) {
    var f = null;
    try { f = JSON.parse(global.sessionStorage.getItem(SKIP_KEY + uid)); } catch (e) { return false; }
    if (!f || typeof f !== 'object' || typeof f.at !== 'number' || !isFinite(f.at)) return false;
    var age = Date.now() - f.at;
    return (f.term === null || f.term === term) && age >= 0 && age < SKIP_MS;
  }

  /**
   * Resolves the term this person must send an update for, or null (the page loads). Never rejects and never takes
   * longer than UPDATE_WAIT_MS. Sets profile.updateTerm while a window is open and he is asked (the menu link).
   */
  function updateTakeover(profile) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { finish(null); }, UPDATE_WAIT_MS);
      function finish(term) { if (done) return; done = true; clearTimeout(timer); resolve(term || null); }
      // An account whose record holds no status is not asked (a shared or half-made account; getUserProfile would call it active).
      if (!profile || profile.role === 'pending' || !profile.statusStored || UPDATE_EXEMPT_PAGES.indexOf(pageName(global.location.pathname)) !== -1) { finish(null); return; }
      openUpdate().then(function (open) {
        var C = global.OpsCore;
        if (done || !open.term || C.isUpdateExempt(global.location.pathname)) return null;
        if (!C.mustSendUpdate(profile, open.windowRec, null, open.nowMs)) return null;   // not asked (alumni)
        profile.updateTerm = open.term;
        if (profile.status === 'pnm' || letThrough(profile.uid, open.term)) return null;   // a pledge has the button on Home, nothing more
        return db.ref('updates/' + open.term + '/' + profile.uid).once('value').then(function (s) {
          return C.mustSendUpdate(profile, open.windowRec, s.val(), open.nowMs) ? open.term : null;
        });
      }).then(finish, function () { finish(null); });
    });
  }

  global.PortalAuth = {
    getAuth: getAuth,
    ROW_MORE: ROW_MORE,
    openRows: openRows,
    setPersistence: setPersistence,
    getUserProfile: getUserProfile,
    getCurrentUserProfile: getCurrentUserProfile,
    requireAuth: requireAuth,
    requireAdmin: requireAdmin,
    requireRegent: requireAdmin,
    requireStandards: requireAdmin,
    requirePerm: requirePerm,
    hasPerm: hasPerm,
    isOfficer: isOfficer,
    isMember: isMember,
    canSubmit: canSubmit,
    canLogPd: canLogPd,
    canReadMinutes: canReadMinutes,
    isPledge: isPledge,
    cannotSubmitText: cannotSubmitText,
    NAV: NAV,
    visibleNav: visibleNav,
    chairPages: chairPages,
    EXEC_PAGES: EXEC_PAGES,
    execPages: execPages,
    navSheetHtml: navSheetHtml,
    makeNavSheet: makeNavSheet,
    signInWithGoogle: signInWithGoogle,
    signOut: signOut,
    registerBrother: registerBrother,
    initNav: initNav,
    revealPage: revealPage,
    loadFailed: loadFailed,
    loadTool: loadTool,
    serverNow: serverNow,
    openUpdate: openUpdate,
    letThroughUpdate: letThroughUpdate
  };
})(typeof window !== 'undefined' ? window : this);
