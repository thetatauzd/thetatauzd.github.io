/**
 * PortalLinks: the links on portal Home that leave the portal (forms, bylaws, CMT), editable by admins at
 * portal-links (no code change needed to add, rename, reorder or hide a link). The portal's own pages are not kept
 * here: Home and the menus take them from NAV in auth.js, and one saved here is left out (isPortalPage).
 *
 *   portalLinks/sections/{id} = { title, order, links: { {id}: { label, url, order, audience, hidden } } }
 *   portalLinks/calendarUrl   = Google Calendar embed URL (optional); the add buttons on Home follow it (calendarLinks)
 *
 * audience: all | active (everyone but PNMs) | pnm | officers (admin, any position, or any capability:
 *           the same rule as PortalAuth.isOfficer) | admin
 * url: https://… Anything else is refused, so a pasted javascript: link can never run.
 * DEFAULT is what shows until an admin saves the first change.
 */
(function (global) {
  'use strict';

  var DEFAULT = {
    "reports": {
        "title": "Suggestions and reports",
        "order": 1,
        "links": {
            "suggest": {
                "label": "Suggestion Box",
                "url": "https://docs.google.com/forms/d/e/1FAIpQLSfvbJzLSBKPayUsSaG1Dr1lERnt1-7K3ablwRSXN2W-YjPCWQ/viewform",
                "order": 1,
                "audience": "all"
            },
            "concern": {
                "label": "Standards Concern (just to let us know)",
                "url": "https://docs.google.com/forms/d/e/1FAIpQLSfbwoY0e7h2slOlKGDLEFR8z7KMkugI1UjUTsyzL-jRcm_y4Q/viewform",
                "order": 2,
                "audience": "all"
            },
            "report": {
                "label": "Standards Report (can start an investigation)",
                "url": "https://docs.google.com/forms/d/e/1FAIpQLScPvTnJthI6PcW2G4gBAaDsFy24g2PWcb61JGjSEHgaKnQfCw/viewform",
                "order": 3,
                "audience": "all"
            }
        }
    },
    "resources": {
        "title": "Resources",
        "order": 2,
        "links": {
            "bylaws": {
                "label": "Chapter Bylaws",
                "url": "https://drive.google.com/drive/folders/1OJ0HuAlmpGd72VOEMt4jf1Di9PP612bP?usp=sharing",
                "order": 1,
                "audience": "all"
            },
            "cmt": {
                "label": "CMT (Chapter Management Tool)",
                "url": "https://cmt.thetatau.org/",
                "order": 2,
                "audience": "all"
            }
        }
    }
};

  var AUDIENCES = { all: 'Everyone', active: 'Brothers (not PNMs)', pnm: 'PNMs only', officers: 'Officers, chairs and directors', admin: 'Admins only' };

  function safeUrl(url) {
    var u = String(url == null ? '' : url).trim();
    return /^https:\/\/[^\s]+$/i.test(u) ? u : '';
  }
  function isExternal(url) { return /^https:/i.test(url); }

  /** The name in the menu when this address is a page of the portal that is already there and on Home, else ''. */
  function isPortalPage(url) {
    var nav = global.PortalAuth && global.PortalAuth.NAV, u = String(url || '').trim().toLowerCase().replace(/^https:\/\/(?:www\.)?thetatauzd\.org\/portal\/?/, '').replace(/[?#].*$/, '').replace(/\.html$|\/$/, ''), name = '';
    Object.keys(nav || {}).forEach(function (group) { nav[group].forEach(function (it) { if (it.href && (it.href === u || it.also === u)) name = it.label; }); });
    return name;
  }

  function canSee(link, profile) {
    var a = link.audience || 'all', p = profile || {};
    if (p.role === 'admin') return true;
    if (a === 'all') return true;
    if (a === 'active') return p.status !== 'pnm' && p.role !== 'pnm';
    if (a === 'pnm') return p.status === 'pnm' || p.role === 'pnm';
    if (a === 'officers') {
      if (Object.keys(p.positions || {}).length > 0) return true;
      return Object.keys(p.perms || {}).some(function (k) { return p.perms[k] === true; });
    }
    return false;
  }

  function sorted(obj) {
    return Object.keys(obj || {}).map(function (k) { var v = Object.assign({}, obj[k]); v.key = k; return v; })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0) || String(a.label || a.title || '').localeCompare(String(b.label || b.title || '')); });
  }

  function load() {
    return firebase.database().ref('portalLinks').once('value').then(function (s) {
      var v = s.val() || {};
      return { sections: v.sections || DEFAULT, calendarUrl: v.calendarUrl || '', isDefault: !v.sections };
    }).catch(function () { return { sections: DEFAULT, calendarUrl: '', isDefault: true }; });
  }

  /** The chapter calendar, owned by regent@: what Home shows and Semester Setup reads, unless the Portal Links page names another one. */
  var CALENDAR = 'https://calendar.google.com/calendar/embed?height=600&wkst=1&ctz=America%2FNew_York&showPrint=0&title=Theta%20Tau%20Zeta%20Delta%20Calendar&src=c_e3cd2f2a09d31783e746aed225811361d871d8527283c4056172c572e4cf7fc3%40group.calendar.google.com&src=ZW4udXNhI2hvbGlkYXlAZ3JvdXAudi5jYWxlbmRhci5nb29nbGUuY29t&color=%238B0000&color=%230b8043';
  /** The embed address of the calendar in use. cfg: what load() gave. */
  function calendarUrl(cfg) { return /^https:\/\/calendar\.google\.com\//.test(cfg.calendarUrl) ? cfg.calendarUrl : CALENDAR; }

  /**
   * The links that put the calendar of an embed address on someone's own calendar. It is the first one in the address that is
   * not one of Google's own lists (holidays: their ids have a #). Google writes the id plainly or in base64. null without one.
   *   google   Google Calendar asks whether to add it (in a browser: Google's phone app cannot add a calendar)
   *   apple    Calendar on an iPhone, iPad or Mac asks whether to subscribe
   *   address  what Outlook and other apps ask for
   */
  function calendarLinks(embedUrl) {
    var id = '';
    String(embedUrl || '').replace(/&amp;/g, '&').split(/[?&]/).forEach(function (part) {
      if (id || part.indexOf('src=') !== 0) return;
      var v = '';
      try {
        v = decodeURIComponent(part.slice(4));
        if (v.indexOf('@') === -1) v = global.atob(v.replace(/-/g, '+').replace(/_/g, '/'));
      } catch (e) { return; }
      if (/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]+$/i.test(v)) id = v;
    });
    if (!id) return null;
    var feed = 'calendar.google.com/calendar/ical/' + encodeURIComponent(id) + '/public/basic.ics';
    return { id: id, google: 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(id), apple: 'webcal://' + feed, address: 'https://' + feed };
  }

  /** Build the home page cards: one row per link, an arrow at the right. Text goes in with textContent. */
  function render(container, sections, profile) {
    container.innerHTML = '';
    sorted(sections).forEach(function (sec) {
      var links = sorted(sec.links).filter(function (l) { return !l.hidden && safeUrl(l.url) && !isPortalPage(l.url) && canSee(l, profile); });
      if (!links.length) return;
      var card = document.createElement('div'); card.className = 'portal-card';
      var h = document.createElement('h2'); h.textContent = sec.title || ''; card.appendChild(h);
      var grid = document.createElement('div'); grid.className = 'link-list';
      links.forEach(function (l) {
        var a = document.createElement('a');
        a.href = safeUrl(l.url);
        if (isExternal(a.getAttribute('href'))) { a.target = '_blank'; a.rel = 'noopener'; }
        var span = document.createElement('span'); span.textContent = l.label || ''; a.appendChild(span);
        if (a.target) { var tab = document.createElement('span'); tab.className = 'visually-hidden'; tab.textContent = ' (opens in a new tab)'; span.appendChild(tab); }
        grid.appendChild(a);
      });
      card.appendChild(grid); container.appendChild(card);
    });
  }

  global.PortalLinks = { DEFAULT: DEFAULT, AUDIENCES: AUDIENCES, safeUrl: safeUrl, isExternal: isExternal, isPortalPage: isPortalPage, canSee: canSee, sorted: sorted, load: load, calendarUrl: calendarUrl, calendarLinks: calendarLinks, render: render };
})(typeof window !== 'undefined' ? window : this);
