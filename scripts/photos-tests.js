#!/usr/bin/env node
/**
 * Runs the real portal/js/ops-photos.js (PortalPhotos) against a tiny fake DOM and a fake Firebase read.
 * Checks that the photo buttons escape every attribute (a photo id is written by the brother, so it can hold
 * a quote or a tag), and that a stored photo is shown only when it is a plain JPEG data URL, through an <img>
 * built with createElement (never innerHTML). Never touches the live database.
 * Usage: node scripts/photos-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

// ── A tiny DOM: enough for buttonsHtml, wire and view ──
function FakeEl(tag) {
  this.tagName = String(tag).toUpperCase();
  this.children = [];
  this.attrs = {};
  this.listeners = {};
  this.className = '';
  this.disabled = false;
  this.title = '';
  this.src = '';
  this.alt = '';
  this._text = '';
  var self = this;
  this.classList = {
    add: function (c) { if ((' ' + self.className + ' ').indexOf(' ' + c + ' ') === -1) self.className = (self.className + ' ' + c).trim(); },
    remove: function (c) { self.className = (' ' + self.className + ' ').replace(' ' + c + ' ', ' ').trim(); },
    contains: function (c) { return (' ' + self.className + ' ').indexOf(' ' + c + ' ') !== -1; }
  };
}
Object.defineProperty(FakeEl.prototype, 'textContent', {
  get: function () { return this.children.length ? this.children.map(function (c) { return c.textContent; }).join('') : this._text; },
  set: function (v) { this.children = []; this._text = v === null || v === undefined ? '' : String(v); }
});
Object.defineProperty(FakeEl.prototype, 'innerHTML', {
  get: function () { return this.textContent; },
  set: function (v) {
    // Markup with data in it must never be written: the page builds photos with createElement.
    if (v !== '') throw new Error('innerHTML was set to markup: ' + String(v).slice(0, 80));
    this.children = []; this._text = '';
  }
});
FakeEl.prototype.appendChild = function (c) { c.parentNode = this; this.children.push(c); return c; };
FakeEl.prototype.remove = function () { var p = this.parentNode; if (p) p.children.splice(p.children.indexOf(this), 1); this.parentNode = null; };
FakeEl.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
FakeEl.prototype.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; };
FakeEl.prototype.addEventListener = function (type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); };
FakeEl.prototype.click = function () { var self = this; (this.listeners.click || []).forEach(function (fn) { fn.call(self, { type: 'click' }); }); };
FakeEl.prototype.querySelectorAll = function (sel) {
  // Only '.photo-btn' and '.photo-btn:not(.photo-btn--loaded)' are asked for.
  var m = /^\.([\w-]+)(?::not\(\.([\w-]+)\))?$/.exec(sel);
  if (!m) throw new Error('Unsupported selector ' + sel);
  var out = [];
  (function walk(n) { n.children.forEach(function (c) { if (c.classList.contains(m[1]) && !(m[2] && c.classList.contains(m[2]))) out.push(c); walk(c); }); })(this);
  return out;
};

var body = new FakeEl('body');
var listeners = {};
var document = {
  body: body,
  createElement: function (t) { return new FakeEl(t); },
  addEventListener: function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
  removeEventListener: function () {}
};

// ── A fake Firebase: proof/... reads come from `stored` ──
var stored = {};
var firebase = {
  database: function () {
    return { ref: function (p) { return { once: function () { return Promise.resolve({ val: function () { return stored[p] === undefined ? null : stored[p]; } }); } }; } };
  }
};

var sandbox = { console: console, document: document, firebase: firebase, Promise: Promise, JSON: JSON, String: String, Math: Math, Array: Array, Object: Object, RegExp: RegExp };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'portal/js/ops-photos.js'), 'utf8'), sandbox, { filename: 'portal/js/ops-photos.js' });
var P = sandbox.PortalPhotos;

var GOOD = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

// ── buttonsHtml escapes every attribute ──
var quoteId = 'a"b';
var tagId = '"><img src=x onerror=alert(1)>';
var html = P.buttonsHtml('service', 'S27', 'uid1', [quoteId, tagId]);
eq('buttonsHtml: an id with a quote comes out escaped', html.indexOf('data-id="a&quot;b"') !== -1, true);
eq('buttonsHtml: a "><img onerror> id cannot open a tag', [html.indexOf('<img'), html.indexOf('"><img'), html.split('<button').length - 1, html.indexOf('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;') !== -1], [-1, -1, 2, true]);
var html2 = P.buttonsHtml('ex"cuse', 'F2<6', 'u"><script>', ['ok']);
eq('buttonsHtml: kind, term and uid are escaped too', [html2.indexOf('data-kind="ex&quot;cuse"') !== -1, html2.indexOf('data-term="F2&lt;6"') !== -1, html2.indexOf('<script>'), html2.indexOf('data-uid="u&quot;&gt;&lt;script&gt;"') !== -1], [true, true, -1, true]);
eq('buttonsHtml: no ids gives no buttons', [P.buttonsHtml('service', 'S27', 'u', []), P.buttonsHtml('service', 'S27', 'u', null)], ['', '']);
eq('buttonsHtml: a photoIds value that is not an array is no photos', [P.buttonsHtml('service', 'S27', 'u', 'abc'), P.buttonsHtml('service', 'S27', 'u', { a: 1 }), P.buttonsHtml('service', 'S27', 'u', 5)], ['', '', '']);
var htmlBad = P.buttonsHtml('service', 'S27', 'u1', ['a.b', 'a#b', 'a$b', 'a[b', 'a]b', 'a/b', 7, 'ok']);
eq('buttonsHtml: ids with . # $ [ ] / (or not a string) are skipped, and the rest are numbered from 1', [htmlBad.split('<button').length - 1, htmlBad.indexOf('data-id="ok">Photo 1<') !== -1], [1, true]);
eq('buttonsHtml: a plain id is unchanged', P.buttonsHtml('service', 'S27', 'u1', ['-Nabc_1']), '<div class="photo-row"><button type="button" class="photo-btn" data-kind="service" data-term="S27" data-uid="u1" data-id="-Nabc_1">Photo 1</button></div>');
eq('photoIdList: skips null, empty and unsafe ids, keeps the rest', P.photoIdList([null, '', 'ok', 'a.b', 7]), ['ok']);
eq('photoIdList: a value that is not an array is an empty list', [P.photoIdList('abc'), P.photoIdList({ a: 1 }), P.photoIdList(null), P.photoIdList(undefined)], [[], [], [], []]);
eq('buttonsHtml: null and empty holes are skipped and the rest numbered from 1', P.buttonsHtml('service', 'S27', 'u', [null, '', 'ok']).indexOf('data-id="ok">Photo 1<') !== -1, true);

// ── isPhotoData: only a plain JPEG data URL ──
eq('isPhotoData: a JPEG data URL is accepted', P.isPhotoData(GOOD), true);
eq('isPhotoData: refuses a quote, a space, another type, a non-string and empty data',
  [P.isPhotoData('data:image/jpeg;base64,x" onerror="alert(1)'), P.isPhotoData('data:image/jpeg;base64,ab cd'), P.isPhotoData('data:image/svg+xml;base64,PHN2Zz4='),
    P.isPhotoData('javascript:alert(1)'), P.isPhotoData(null), P.isPhotoData({}), P.isPhotoData('data:image/jpeg;base64,')],
  [false, false, false, false, false, false, false]);

// ── wire: the button loads the photo and builds the <img> with createElement ──
function button(id) {
  var box = new FakeEl('div');
  var b = new FakeEl('button');
  b.className = 'photo-btn';
  b.setAttribute('data-kind', 'service'); b.setAttribute('data-term', 'S27'); b.setAttribute('data-uid', 'u1'); b.setAttribute('data-id', id);
  box.appendChild(b);
  P.wire(box);
  return { box: box, btn: b };
}
function settle() { return new Promise(function (r) { setTimeout(r, 0); }); }

stored['proof/service/S27/u1/good'] = { data: GOOD };
stored['proof/service/S27/u1/bad'] = { data: 'data:image/jpeg;base64,x" onerror="alert(1)' };
stored['proof/service/S27/u1/svg'] = { data: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+' };

var good = button('good'), bad = button('bad'), svg = button('svg'), gone = button('missing');
P.loadAll(good.box); P.loadAll(bad.box); P.loadAll(svg.box); P.loadAll(gone.box);
settle().then(function () {
  var img = good.btn.children[0];
  eq('wire: a good photo becomes one <img> child with that src', [good.btn.children.length, img && img.tagName, img && img.src, img && img.alt, good.btn.classList.contains('photo-btn--loaded')], [1, 'IMG', GOOD, 'Attached photo', true]);
  eq('wire: a data string that is not a plain JPEG is refused', [bad.btn.children.length, bad.btn.textContent, bad.btn.classList.contains('photo-btn--loaded'), bad.btn._img === undefined], [0, 'This photo could not be shown.', false, true]);
  eq('wire: an SVG data URL is refused', [svg.btn.children.length, svg.btn.textContent], [0, 'This photo could not be shown.']);
  eq('wire: a missing photo says so', gone.btn.textContent, 'Photo removed');

  // ── view: the overlay shows the photo, or a message for bad data ──
  P.view(GOOD);
  var o = body.children[body.children.length - 1];
  eq('view: a good photo opens in an overlay as an <img>', [o.className, o.children.length, o.children[0].tagName, o.children[0].src], ['photo-overlay', 1, 'IMG', GOOD]);
  o.click();
  eq('view: a click closes the overlay', body.children.indexOf(o), -1);
  P.view('data:image/jpeg;base64,x" onerror="alert(1)');
  var o2 = body.children[body.children.length - 1];
  eq('view: bad data shows a message and no <img>', [o2.children.length, o2.children[0].tagName, o2.textContent], [1, 'P', 'This photo could not be shown.']);
  o2.click();

  // A second press on a loaded button opens the overlay with the same photo.
  good.btn.click();
  var o3 = body.children[body.children.length - 1];
  eq('wire: pressing a loaded photo opens it', [o3.className, o3.children[0].tagName, o3.children[0].src], ['photo-overlay', 'IMG', GOOD]);

  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
