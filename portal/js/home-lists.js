/**
 * The page lists on Home: Officer tools, Chapter and Admin. They are the header menus again (NAV in auth.js), with the same
 * names, headings and order, so a page cannot be in the menu and missing here. A page with a big button of its own on Home
 * (NAV: button) is left out of the lists, and showButtons shows that button to whoever has the page in his menu.
 */
(function (global) {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

  /** The rows of one group under its headings: [{ title, links }]. Links before the first heading have no title. */
  function parts(group, profile) {
    var out = [];
    global.PortalAuth.visibleNav(group, profile).forEach(function (it) {
      if (it.section || !out.length) out.push({ title: it.section || '', links: [] });
      if (it.href && !it.button) out[out.length - 1].links.push(it);
    });
    return out.filter(function (p) { return p.links.length; });
  }

  /** Fills one card, or leaves it hidden when he can open none of it. */
  function draw(card, group, profile) {
    var list = parts(group, profile), box = $(card + '-links');
    box.textContent = '';
    list.forEach(function (p) {
      var div = el('div', 'link-list nav-part');
      if (p.title) div.appendChild(el('h3', '', p.title));
      p.links.forEach(function (it) {
        var a = el('a'), name = el('span', '', it.label);
        a.href = it.href;
        a.appendChild(name);
        div.appendChild(a);
      });
      box.appendChild(div);
    });
    box.className = list.length > 1 ? 'nav-parts' : '';   // two columns of headings on a laptop
    $(card + '-card').classList.toggle('hidden', !list.length);
  }

  function showButtons(profile) {
    ['me', 'chapter'].forEach(function (group) {
      global.PortalAuth.visibleNav(group, profile).forEach(function (it) { if (it.button) $(it.button).classList.remove('hidden'); });
    });
  }

  function render(profile) {
    showButtons(profile);
    // A chair who runs a page or two has them on the maroon card (home-officer.js), the guide too.
    if (!(global.PortalAuth.isOfficer(profile) && global.PortalAuth.chairPages(profile).length)) draw('officer', 'ops', profile);
    draw('chapter', 'chapter', profile);
    draw('admin', 'admin', profile);
  }

  global.PortalHomeLists = { render: render };
})(typeof window !== 'undefined' ? window : this);
