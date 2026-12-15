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
   * pledgedIn: the term a new brother pledged (OpsCore.pledgeRules), or null.
   */
  function getUserProfile(uid) {
    return new Promise(function(resolve) {
      if (!db || !uid) {
        resolve(null);
        return;
      }
      db.ref('users/' + uid).once('value')
        .then(function(snap) {
          const val = snap.val();
          resolve(val ? { name: val.name, rollNumber: val.rollNumber || '', role: val.role || 'pending', email: val.email,
            status: val.status || (val.role === 'pending' ? 'pending' : 'active'), pledgedIn: val.pledgedIn || null,
            positions: val.positions || {}, perms: val.perms || {} } : null);
        })
        .catch(function() { resolve(null); });
    });
  }

  /**
   * Get current user's profile (cached for this page load). Fetches from DB if not yet loaded.
   */
  function getCurrentUserProfile() {
    return new Promise(function(resolve) {
      const user = auth.currentUser;
      if (!user) {
        currentUserProfile = null;
        resolve(null);
        return;
      }
      // Always fetch fresh from DB so role changes (e.g., pending -> brother/admin) take effect immediately.
      getUserProfile(user.uid).then(function(profile) {
        if (profile) {
          currentUserProfile = {
            uid: user.uid, email: user.email, name: profile.name,
            rollNumber: profile.rollNumber || '', role: profile.role,
            status: profile.status, pledgedIn: profile.pledgedIn, positions: profile.positions, perms: profile.perms
          };
        } else {
          currentUserProfile = {
            uid: user.uid, email: user.email, name: user.displayName || '',
            rollNumber: '', role: 'pending', status: 'pending', positions: {}, perms: {}
          };
        }
        resolve(currentUserProfile);
      });
    });
  }

  /**
   * Redirect based on role: pending -> pending.html, admin -> admin.html, regent/standards -> can go to regent/standards, brother -> portal index.
   */
  function redirectByRole(role, opts) {
    opts = opts || {};
    const allowQuery = opts.allowQuery || false;
    const page = opts.page || '';
    if (role === 'pending') {
      if (page !== 'pending' && page !== 'login') {
        window.location.href = 'pending';
      }
      return;
    }
    // For non-pending roles, we only redirect explicitly on pages that require
    // a role (admin/regent/standards) via requireAdmin/requireRegent/requireStandards.
    // Admins are allowed to view portal home and other views without being forced
    // back to the admin panel here.
  }

  /**
   * Require auth and non-pending. Resolve with profile or redirect to login/pending.
   */
  function requireAuth(opts) {
    opts = opts || {};
    installBfcacheGuard();
    var authTimeout = setTimeout(function() { revealPage(); }, 8000);
    return new Promise(function(resolve, reject) {
      const unsub = auth.onAuthStateChanged(function(user) {
        unsub();
        clearTimeout(authTimeout);
        if (!user) {
          if (opts.redirect !== false) {
            window.location.href = 'login?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
          } else {
            resolve(null);
          }
          return;
        }
        setPersistence();
        getCurrentUserProfile().then(function(profile) {
          if (!profile) {
            if (opts.redirect !== false) window.location.href = 'login';
            resolve(null);
            return;
          }
          const page = opts.page || '';
          redirectByRole(profile.role, {
            page: page,
            allowQuery: true,
            forcePortalHome: opts.forcePortalHome === true
          });
          resolve(profile);
        });
      });
    });
  }

  /**
   * Require admin role. Redirect to portal home if not admin.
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

  // The voting pages (Regent View, Standards) stay admin-only, exactly as on the
  // live site before Chapter Ops. Do not widen these without the owner.
  function requireRegent() {
    return requireAuth({ page: 'regent' }).then(function(profile) {
      if (profile && profile.role !== 'admin') {
        window.location.href = '/portal';
        return null;
      }
      return profile;
    });
  }

  function requireStandards() {
    return requireAuth({ page: 'standards' }).then(function(profile) {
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
   * Officers see the Chapter Ops menu, the Officer tools card on Home and the Officer guide link; brothers do not.
   */
  function isOfficer(profile) {
    if (!profile) return false;
    if (profile.role === 'admin') return true;
    var pos = profile.positions || {}, perms = profile.perms || {};
    if (Object.keys(pos).length > 0) return true;
    return Object.keys(perms).some(function(k) { return perms[k] === true; });
  }

  /**
   * Sign in with Google. Returns promise.
   */
  function signInWithGoogle() {
    setPersistence();
    const provider = new firebase.auth.GoogleAuthProvider();
    return auth.signInWithPopup(provider);
  }

  /**
   * Sign out.
   */
  function signOut() {
    clearSavedVotes();
    return auth.signOut().then(function() {
      currentUserProfile = null;
    });
  }

  /**
   * Secret ballot on a shared phone: the Voting page keeps unsent picks and scorecard progress
   * on the phone (pending_*, quiz_*) and the joined session (voting_session). Sign-out removes
   * them so the next person who signs in never sees them.
   */
  function clearSavedVotes() {
    try {
      var ls = window.localStorage, drop = [];
      for (var i = 0; i < ls.length; i++) {
        var k = ls.key(i);
        if (k && (k.indexOf('pending_') === 0 || k.indexOf('quiz_') === 0 || k === 'voting_session')) drop.push(k);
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
    document.body.classList.remove('auth-pending');
    var sp = document.getElementById('auth-spinner');
    if (sp) sp.remove();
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
  }

  var bfcacheGuardInstalled = false;

  /**
   * Guard against the browser back-button restoring a cached authenticated page.
   * On bfcache restore, re-lock the page and verify the user is still signed in.
   */
  function installBfcacheGuard() {
    if (bfcacheGuardInstalled) return;
    bfcacheGuardInstalled = true;
    window.addEventListener('pageshow', function(e) {
      if (!e.persisted) return;
      lockPage();
      var unsub = auth.onAuthStateChanged(function(user) {
        unsub();
        if (user) {
          revealPage();
        } else {
          window.location.replace('login');
        }
      });
    });
  }

  /**
   * The three header menus, in one place. Every page ships the same empty
   * shells (#dd-menu, #ops-dd-menu, #admin-dd-menu); this fills them, so a new
   * page is added to the site's navigation by adding one line here.
   *   perm: shown to holders of any listed capability (admins always)
   *   roles: shown to those legacy roles
   *   officer: shown to officers only (see isOfficer)
   */
  var NAV = {
    me: [
      { href: '/portal', label: 'Portal home' },
      { href: 'voting', label: 'Voting' },
      { href: 'tracker', label: 'Theta Tau Tracker' },
      { href: 'excuse', label: 'Request an excuse' },
      { href: 'log-service', label: 'Log service hours' },
      { href: 'family-tree', label: 'Family Tree' },
      { href: 'timer', label: 'Event Timer', roles: ['rush_chair', 'admin'] },
      { href: '/', label: 'Back to Site' }
    ],
    ops: [
      { href: 'attendance', label: 'Attendance', perm: ['attendance', 'standards'] },
      { href: 'standards-board', label: 'Demerits', perm: ['standards', 'settings'] },
      { href: 'treasurer', label: 'Treasurer', perm: ['finance'] },
      { href: 'service', label: 'Service Hours', perm: ['service', 'standards'] },
      { href: 'marshal', label: 'Marshal', perm: ['pledges', 'standards'] },
      { href: 'semester', label: 'Semester Setup', perm: ['settings', 'attendance'] },
      { href: 'settings', label: 'Chapter Settings', perm: ['settings'] },
      { href: 'https://github.com/thetatauzd/thetatauzd.github.io/blob/main/portal/docs/officer-guide.md', label: 'Officer guide', officer: true }
    ],
    admin: [
      { href: 'admin', label: 'User Management' },
      { href: 'portal-links', label: 'Portal Links' },
      { href: 'newsletters-admin', label: 'Newsletters' },
      { href: 'site-admin', label: 'Website' },
      { section: 'Voting' },
      { href: 'standards', label: 'Standards' },
      { href: 'regent', label: 'Regent View' },
      { href: 'history', label: 'Session History' }
    ]
  };

  /** The NAV entries of one group this profile may see (sections included). */
  function visibleNav(group, profile) {
    return (NAV[group] || []).filter(function(it) {
      if (it.perm && !it.perm.some(function(p) { return hasPerm(profile, p); })) return false;
      if (it.roles && it.roles.indexOf((profile && profile.role) || '') === -1) return false;
      if (it.officer && !isOfficer(profile)) return false;
      return true;
    });
  }

  function navItemsHtml(items) {
    return items.map(function(it) {
      if (it.section) return '<div class="dd-section-label">' + it.section + '</div>';
      return '<a href="' + it.href + '"' +
        (/^https:/.test(it.href) ? ' target="_blank" rel="noopener"' : '') + '>' + it.label + '</a>';
    }).join('');
  }

  /** Text for innerHTML (a name is typed by the brother at registration). */
  function escHtml(s) {
    return String(s).replace(/[&<>"']/g, function(c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /**
   * The phone Menu sheet: the laptop menus in one list. The person's own pages under their name, then
   * Chapter Ops when it holds a page they can open, then Admin only for role 'admin' (visibleNav('admin')
   * has no filter of its own; on laptops the Admin dropdown stays hidden for everyone else), then Sign out.
   */
  function navSheetHtml(profile) {
    var html = '<div class="dd-section-label">' + escHtml(profile.name || profile.email || 'Brother') + '</div>' +
      navItemsHtml(visibleNav('me', profile));
    var ops = visibleNav('ops', profile);
    if (ops.some(function(it) { return it.href; })) html += '<div class="dd-section-label">Chapter Ops</div>' + navItemsHtml(ops);
    if (profile.role === 'admin') html += '<div class="dd-section-label">Admin</div>' + navItemsHtml(visibleNav('admin', profile));
    return html + '<div class="dd-divider"></div><button type="button" class="dd-signout">Sign out</button>';
  }

  function buildMenus(profile) {
    var meMenu = document.getElementById('dd-menu');
    if (meMenu) meMenu.innerHTML = navItemsHtml(visibleNav('me', profile)) + '<div class="dd-divider"></div><button type="button" class="dd-signout" id="btn-signout">Sign out</button>';
    var opsMenu = document.getElementById('ops-dd-menu');
    if (opsMenu) opsMenu.innerHTML = navItemsHtml(visibleNav('ops', profile));
    var adminMenu = document.getElementById('admin-dd-menu');
    if (adminMenu) adminMenu.innerHTML = navItemsHtml(visibleNav('admin', profile));
    var sheet = document.getElementById('nav-sheet');
    if (sheet) sheet.innerHTML = navSheetHtml(profile);
  }

  /**
   * Phones (768px and under, see portal.css): one Menu button in place of the three dropdowns. It opens
   * #nav-sheet, a full-width list under the header. Both go inside the header, so the auth wall hides them
   * and the 5 voting pages need no new markup. Made once per page; buildMenus fills the list.
   * Closed by the button, Escape, a tap outside (a see-through backdrop) or a link in it.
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
   * Initialize the portal nav: role-based visibility, dropdown toggles, sign-out.
   * Admins get a separate "Admin" dropdown holding every admin-only tool; the
   * Chapter Ops dropdown shows when the person can open any page in it.
   * Call after auth resolves with a profile.
   */
  function initNav(profile) {
    revealPage();
    if (!profile) return;
    var role = profile.role || '';

    var nameEl = document.getElementById('user-name');
    if (nameEl) nameEl.textContent = profile.name || profile.email || 'Brother';

    if (!document.getElementById('nav-sheet')) makeNavSheet();
    buildMenus(profile);

    if (role === 'admin') {
      var adminDd = document.getElementById('admin-dropdown');
      if (adminDd) adminDd.classList.remove('hidden');
    }

    // Chapter Ops menu shows when the person holds any capability it links to.
    var opsDd = document.getElementById('ops-dropdown');
    if (opsDd) opsDd.classList.toggle('hidden', !opsDd.querySelector('a'));

    var dropdowns = [].slice.call(document.querySelectorAll('.nav-dropdown'));
    dropdowns.forEach(function(dd) {
      var toggle = dd.querySelector('.nav-dropdown-toggle');
      if (!toggle) return;
      toggle.addEventListener('click', function(e) {
        e.stopPropagation();
        dropdowns.forEach(function(other) {
          if (other !== dd) other.classList.remove('open');
        });
        dd.classList.toggle('open');
      });
    });
    document.addEventListener('click', function(e) {
      dropdowns.forEach(function(dd) {
        if (!dd.contains(e.target)) dd.classList.remove('open');
      });
    });

    var sheetEl = document.getElementById('nav-sheet');
    [document.getElementById('btn-signout'), sheetEl && sheetEl.querySelector('.dd-signout')].forEach(function(signoutBtn) {
      if (!signoutBtn) return;
      signoutBtn.addEventListener('click', function() {
        signOut().then(function() { window.location.href = 'login'; });
      });
    });
  }

  global.PortalAuth = {
    getAuth: getAuth,
    setPersistence: setPersistence,
    getUserProfile: getUserProfile,
    getCurrentUserProfile: getCurrentUserProfile,
    requireAuth: requireAuth,
    requireAdmin: requireAdmin,
    requireRegent: requireRegent,
    requireStandards: requireStandards,
    requirePerm: requirePerm,
    hasPerm: hasPerm,
    isOfficer: isOfficer,
    visibleNav: visibleNav,
    navSheetHtml: navSheetHtml,
    makeNavSheet: makeNavSheet,
    signInWithGoogle: signInWithGoogle,
    signOut: signOut,
    registerBrother: registerBrother,
    initNav: initNav,
    revealPage: revealPage
  };
})(typeof window !== 'undefined' ? window : this);
