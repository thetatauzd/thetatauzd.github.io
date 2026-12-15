/**
 * Layout check for the Brother Portal. Load it in a signed-in portal tab:
 *   var s=document.createElement('script'); s.src='/scripts/layout-check.js'; document.head.appendChild(s);
 * then PortalLayoutCheck.run(['index', 'standards-board'], 375).then(function (r) { window.__lc = r; });
 * Each page opens in a same-origin iframe, waits until the page is interactive and revealed
 * (polling, 40 s cap), then 4500 ms, and reports overflow, small inputs (font under 16px) and
 * small tap targets (under 44px; a 44px ::after hit area counts). A page that redirects to a
 * different portal page reports { redirectedTo: '<path>' }. Read-only: it never writes anything.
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

  function hitArea(win, el) {
    var a = win.getComputedStyle(el, '::after');
    return a.content !== 'none' && a.position === 'absolute' && parseFloat(a.width) >= 44 && parseFloat(a.height) >= 44;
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
    var tapEls = doc.querySelectorAll('button, a.btn, .btn-text, select, main a');
    for (i = 0; i < tapEls.length; i++) {
      el = tapEls[i];
      if (!visible(win, el)) continue;
      if (el.getBoundingClientRect().height < 44 && !hitArea(win, el)) add(taps, el);
    }
    return {
      scrollWidth: doc.documentElement.scrollWidth,
      overflow: list(over), smallInputs: list(inputs), smallTaps: list(taps)
    };
  }

  function check(page, width) {
    return new Promise(function (resolve) {
      var f = document.createElement('iframe'), done = false;
      f.style.cssText = 'position:fixed;left:0;top:0;border:0;opacity:0;pointer-events:none;width:' + width + 'px;height:800px;z-index:-1';
      function finish(out) {
        if (done) return;
        done = true;
        if (f.parentNode) f.parentNode.removeChild(f);
        resolve(out);
      }
      var want = page.split('?')[0], started = Date.now(), settling = false, redirected = '';
      function ready() {
        var d = f.contentDocument;
        if (!d || !d.body) return false;
        if (d.readyState !== 'interactive' && d.readyState !== 'complete') return false;
        var path = '';
        try { path = f.contentWindow.location.pathname; } catch (e) { return false; }
        if (path.indexOf('about:') === 0) return false;
        if (path.slice(-want.length) !== want && path.slice(-want.length - 5) !== want + '.html') {
          if (path.indexOf('/portal/') !== -1 && d.readyState === 'complete') { redirected = path; return true; }
          return false;
        }
        return !d.body.classList.contains('auth-pending');
      }
      // Poll instead of waiting for onload: the home page embeds a calendar that delays onload.
      var timer = setInterval(function () {
        if (done) { clearInterval(timer); return; }
        if (Date.now() - started > 40000) { clearInterval(timer); finish({ error: 'timeout' }); return; }
        if (settling || !ready()) return;
        settling = true;
        clearInterval(timer);
        if (redirected) { finish({ redirectedTo: redirected }); return; }
        setTimeout(function () {
          var out;
          try { out = inspect(f.contentWindow, width); } catch (e) { out = { error: String(e && e.message || e) }; }
          finish(out);
        }, 4500);
      }, 250);
      setTimeout(function () { finish({ error: 'timeout' }); }, 40000 + 4500 + 1000);
      f.src = '/portal/' + page + (page.indexOf('?') === -1 ? '?lc=1' : '&lc=1');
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
