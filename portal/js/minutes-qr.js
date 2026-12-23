/**
 * MinutesQr: the QR codes on pictures of slides, read in this browser (nothing is sent anywhere).
 *   read(pictures, found)   pictures: [{ page, url }]; found(page, { data, x, y }) for each code, its middle from 0 to 1.
 *                           Resolves to { codes, unread }: how many were found, how many pictures could not be opened.
 * jsQR (Apache 2.0) comes from the CDN the first time it is needed, and only if it is the exact file named here.
 */
(function (global) {
  'use strict';
  var SRC = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js', HASH = 'sha384-b5Ya4Bq3qCyz39m2ISh+4DxjAIljdeFwK/BsXLuj9gugaNwAcj/ia15fxNZL9Nlx';
  var WAIT = 15000, ALL = 45000;   // for one picture, and for all of them: the page waits for this
  var MOST = 4;   // codes on one slide
  var loading = null;

  function library() {
    if (global.jsQR) return Promise.resolve(global.jsQR);
    if (!loading) loading = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = SRC; s.integrity = HASH; s.crossOrigin = 'anonymous';
      s.onload = function () { if (global.jsQR) ok(global.jsQR); else no(new Error('jsQR')); };
      s.onerror = function () { loading = null; no(new Error('jsQR')); };
      document.head.appendChild(s);
    });
    return loading;
  }
  function picture(url) {
    return new Promise(function (ok, no) {
      var img = new Image(), t = setTimeout(function () { no(new Error('slow')); }, WAIT);
      img.crossOrigin = 'anonymous';
      img.onload = function () { clearTimeout(t); ok(img); }; img.onerror = function () { clearTimeout(t); no(new Error('picture')); };
      img.src = url;
    });
  }
  /** Every code on one picture: jsQR gives one at a time, so each one found is painted over. */
  function codes(jsQR, img) {
    var c = document.createElement('canvas'), g, out = [], w = c.width = img.naturalWidth, h = c.height = img.naturalHeight;
    g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    while (out.length < MOST) {
      var hit = jsQR(g.getImageData(0, 0, w, h).data, w, h); if (!hit) break;
      var p = [hit.location.topLeftCorner, hit.location.topRightCorner, hit.location.bottomRightCorner, hit.location.bottomLeftCorner], x = 0, y = 0;
      p.forEach(function (q) { x += q.x / 4; y += q.y / 4; });
      out.push({ data: hit.data, x: x / w, y: y / h });
      g.fillStyle = '#fff'; g.beginPath(); p.forEach(function (q, i) { if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); g.closePath(); g.fill();
      g.lineWidth = Math.max(8, w / 100); g.strokeStyle = '#fff'; g.stroke();
    }
    return out;
  }
  function read(pictures, found) {
    var sum = { codes: 0, unread: 0 }, end = new Date().getTime() + ALL;
    if (!pictures.length) return Promise.resolve(sum);
    return library().then(function (jsQR) {
      // One after another: a phone has little memory for big pictures.
      return pictures.reduce(function (before, p) {
        return before.then(function () { if (new Date().getTime() > end) throw new Error('slow'); return picture(p.url); }).then(function (img) { codes(jsQR, img).forEach(function (c) { sum.codes++; found(p.page, c); }); }).catch(function () { sum.unread++; });
      }, Promise.resolve());
    }).then(function () { return sum; });
  }
  global.MinutesQr = { read: read };
})(window);
