/**
 * Layout check for the Brother Portal. Load it in a signed-in portal tab:
 *   var s=document.createElement('script'); s.src='/scripts/layout-check.js'; document.head.appendChild(s);
 * then PortalLayoutCheck.run(['index', 'standards-board'], 375).then(function (r) { window.__lc = r; });
 * Each page opens in a same-origin iframe, waits for load plus 4500 ms, and reports overflow, small inputs
 * (font under 16px) and small tap targets (under 44px). Read-only: it never writes anything.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') {
    console.log('layout-check.js runs in a signed-in browser tab. Load it with a script tag, then call PortalLayoutCheck.run(["index"], 375).');
    process.exit(0);
  }

  function label(el) {
    var cls = (typeof el.className === 'string' ? el.className : '').trim().split(/\s+/).filter(Boolean).join('.');
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '');
  }
  function visible(win, el) {
    var cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function clipped(win, el) {
    for (var p = el.parentElement; p; p = p.parentElement) {
      var ox = win.getComputedStyle(p).overflowX;
      if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return true;
    }
    return false;
  }
  function add(map, el) {
    var k = label(el);
    map[k] = (map[k] || 0) + 1;
  }
  function list(map) {
    return Object.keys(map).map(function (k) { return map[k] > 1 ? k + ' x' + map[k] : k; });
  }

  function inspect(win, width) {
    var doc = win.document, over = {}, inputs = {}, taps = {};
    var all = doc.querySelectorAll('body *');
    var i, el, r;
    for (i = 0; i < all.length; i++) {
      el = all[i];
      if (!visible(win, el)) continue;
      r = el.getBoundingClientRect();
      if (r.right > width + 1 && !clipped(win, el)) add(over, el);
    }
    var fields = doc.querySelectorAll('input, select, textarea');
    for (i = 0; i < fields.length; i++) {
      el = fields[i];
      var t = (el.getAttribute('type') || '').toLowerCase();
      if (el.tagName === 'INPUT' && /^(checkbox|radio|range|file|hidden)$/.test(t)) continue;
      if (!visible(win, el)) continue;
      if (parseFloat(win.getComputedStyle(el).fontSize) < 16) add(inputs, el);
    }
    var tapEls = doc.querySelectorAll('button, a.btn, .btn-text, select');
    for (i = 0; i < tapEls.length; i++) {
      el = tapEls[i];
      if (!visible(win, el)) continue;
      if (el.getBoundingClientRect().height < 44) add(taps, el);
    }
    return {
      scrollWidth: doc.documentElement.scrollWidth,
      overflow: list(over), smallInputs: list(inputs), smallTaps: list(taps)
    };
  }

  function check(page, width) {
    return new Promise(function (resolve) {
      var f = document.createElement('iframe'), done = false, loaded = false;
      f.style.cssText = 'position:fixed;left:0;top:0;border:0;opacity:0;pointer-events:none;width:' + width + 'px;height:800px;z-index:-1';
      function finish(out) {
        if (done) return;
        done = true;
        if (f.parentNode) f.parentNode.removeChild(f);
        resolve(out);
      }
      f.onload = function () {
        if (loaded) return; // a redirect fires onload again: ignore it
        loaded = true;
        setTimeout(function () {
          var out;
          try { out = inspect(f.contentWindow, width); } catch (e) { out = { error: String(e && e.message || e) }; }
          finish(out);
        }, 4500);
      };
      setTimeout(function () { finish({ error: 'timeout' }); }, 15000);
      f.src = '/portal/' + page + '?lc=1';
      document.body.appendChild(f);
    });
  }

  /** run(['index', ...], 375) -> Promise of { page: { scrollWidth, overflow[], smallInputs[], smallTaps[] } } */
  function run(pages, width) {
    var out = {};
    return pages.reduce(function (p, page) {
      return p.then(function () { return check(page, width || 375).then(function (r) { out[page] = r; }); });
    }, Promise.resolve()).then(function () { return out; });
  }

  window.PortalLayoutCheck = { run: run };
})();
