/**
 * A small tree DOM for the page tests (brother-updates-tests.js, minutes-edit-tests.js): elements and text, ids, classes,
 * attributes, innerHTML both ways, events that bubble, and the value a textarea or a select starts with.
 */
'use strict';
var VOID = { input: 1, img: 1, br: 1, meta: 1, link: 1, hr: 1, source: 1 };
function decode(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); }
function encText(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function encAttr(s) { return encText(s).replace(/"/g, '&quot;'); }

function Text(t) { this.nodeType = 3; this.data = t; this.parentNode = null; }
function El(doc, tag, attrs) {
  this.ownerDocument = doc; this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = attrs || {};
  this.childNodes = []; this.parentNode = null; this.listeners = {};
  this.value = this.attrs.value || ''; this.checked = 'checked' in this.attrs; this.disabled = 'disabled' in this.attrs;
  this.validity = { badInput: false }; this.style = {}; this.scrolls = [];
}
El.prototype = {
  get id() { return this.attrs.id || ''; }, set id(v) { this.attrs.id = String(v); },
  get className() { return this.attrs['class'] || ''; }, set className(v) { this.attrs['class'] = String(v); },
  get type() { return (this.attrs.type || '').toLowerCase(); }, set type(v) { this.attrs.type = String(v); },
  get name() { return this.attrs.name || ''; },
  get src() { return this.attrs.src || ''; }, set src(v) { this.attrs.src = String(v); },
  get href() { return this.attrs.href || ''; }, set href(v) { this.attrs.href = String(v); },
  get textContent() { return this.childNodes.map(function (n) { return n.nodeType === 3 ? n.data : n.textContent; }).join(''); },
  set textContent(v) { this.childNodes = []; if (v !== '' && v != null) this.appendChild(new Text(String(v))); },
  get innerHTML() { return this.childNodes.map(serialize).join(''); },
  set innerHTML(html) { var self = this; this.childNodes = []; parseInto(this.ownerDocument, self, String(html)); },
  get classList() {
    var self = this;
    function list() { return self.className.split(/\s+/).filter(Boolean); }
    function set(a) { self.className = a.join(' '); }
    return {
      contains: function (c) { return list().indexOf(c) !== -1; },
      add: function (c) { var a = list(); if (a.indexOf(c) === -1) a.push(c); set(a); },
      remove: function (c) { set(list().filter(function (x) { return x !== c; })); },
      toggle: function (c, on) { var has = list().indexOf(c) !== -1; if (on === undefined) on = !has; if (on) this.add(c); else this.remove(c); return on; }
    };
  },
  getAttribute: function (a) { return Object.prototype.hasOwnProperty.call(this.attrs, a) ? this.attrs[a] : null; },
  setAttribute: function (a, v) { this.attrs[a] = String(v); },
  removeAttribute: function (a) { delete this.attrs[a]; },
  hasAttribute: function (a) { return Object.prototype.hasOwnProperty.call(this.attrs, a); },
  get nextElementSibling() { var k = this.parentNode ? this.parentNode.children : []; return k[k.indexOf(this) + 1] || null; },
  get previousElementSibling() { var k = this.parentNode ? this.parentNode.children : []; return k[k.indexOf(this) - 1] || null; },
  click: function () { if (!this.disabled) this.fire('click'); },
  insertAdjacentHTML: function (where, html) { if (where !== 'beforeend') throw new Error('tiny-dom knows only beforeend'); parseInto(this.ownerDocument, this, String(html)); },
  appendChild: function (c) { c.parentNode = this; this.childNodes.push(c); return c; },
  removeChild: function (c) { this.childNodes.splice(this.childNodes.indexOf(c), 1); c.parentNode = null; return c; },
  replaceChild: function (c, old) { c.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(old), 1, c); old.parentNode = null; return old; },
  remove: function () { if (this.parentNode) this.parentNode.removeChild(this); },
  get firstChild() { return this.childNodes[0] || null; },
  insertBefore: function (c, before) { c.parentNode = this; this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, c); return c; },
  get options() { return queryAll(this, 'option'); },
  set options(v) { Object.defineProperty(this, 'options', { value: v, writable: true, configurable: true }); },   // a test may give its own
  get children() { return this.childNodes.filter(function (n) { return n.nodeType === 1; }); },
  contains: function (n) { for (; n; n = n.parentNode) if (n === this) return true; return false; },
  closest: function (sel) { for (var e = this; e && e.nodeType === 1; e = e.parentNode) if (matchSimple(e, sel)) return e; return null; },
  querySelectorAll: function (sel) { return queryAll(this, sel); },
  querySelector: function (sel) { return queryAll(this, sel)[0] || null; },
  addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
  fire: function (t, extra) {
    var ev = { type: t, target: this, preventDefault: function () {} };
    Object.keys(extra || {}).forEach(function (k) { ev[k] = extra[k]; });
    for (var e = this; e; e = e.parentNode) (e.listeners[t] || []).slice().forEach(function (fn) { fn.call(e, ev); });
  },
  focus: function () { this.ownerDocument.activeElement = this; },
  scrollIntoView: function (o) { this.scrolls.push(o === undefined ? null : o); }
};
function serialize(n) {
  if (n.nodeType === 3) return encText(n.data);
  var tag = n.tagName.toLowerCase();
  var a = Object.keys(n.attrs).map(function (k) { return ' ' + k + '="' + encAttr(n.attrs[k]) + '"'; }).join('');
  return '<' + tag + a + '>' + (VOID[tag] ? '' : n.childNodes.map(serialize).join('') + '</' + tag + '>');
}
function descendants(node, out) {
  node.childNodes.forEach(function (c) { if (c.nodeType === 1) { out.push(c); descendants(c, out); } });
  return out;
}
function matchSimple(el, sel) {
  var not = /^(.+):not\(([^()]+)\)$/.exec(sel.trim());
  if (not) return matchSimple(el, not[1]) && !matchSimple(el, not[2]);
  var m = /^([a-z0-9]*)((?:#[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]|:checked)*)$/i.exec(sel.trim());
  if (!m) throw new Error('selector not supported by the test DOM: ' + sel);
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  var parts = m[2].match(/#[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]|:checked/g) || [];
  return parts.every(function (p) {
    if (p[0] === '#') return el.id === p.slice(1);
    if (p[0] === '.') return el.classList.contains(p.slice(1));
    if (p === ':checked') return !!el.checked;
    var a = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(p);
    return a[2] === undefined ? el.getAttribute(a[1]) !== null : el.getAttribute(a[1]) === a[2];
  });
}
function queryAll(scope, sel) {
  var lists = sel.split(',').map(function (s) { return s.trim().split(/\s+/); });
  return descendants(scope, []).filter(function (el) {
    return lists.some(function (parts) {
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      var i = parts.length - 2;
      for (var a = el.parentNode; a && i >= 0 && a.nodeType === 1; a = a.parentNode) if (matchSimple(a, parts[i])) i--;
      return i < 0;
    });
  });
}
function parseInto(doc, top0, html) {
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  var stack = [top0], re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g, m;
  while ((m = re.exec(html))) {
    var top = stack[stack.length - 1];
    if (m[4] !== undefined) { if (m[4].trim()) top.appendChild(new Text(decode(m[4]))); if (top.tagName === 'TEXTAREA') top.value = decode(m[4]); continue; }
    var tag = m[2].toLowerCase();
    if (m[1]) { for (var i = stack.length - 1; i > 0; i--) if (stack[i].tagName === tag.toUpperCase()) { stack.length = i; break; } continue; }
    var attrs = {}, a, are = /([\w:-]+)(?:="([^"]*)")?/g;
    while ((a = are.exec(m[3]))) attrs[a[1]] = a[2] === undefined ? '' : decode(a[2]);
    var el = new El(doc, tag, attrs);
    top.appendChild(el);
    var sel = tag === 'option' && el.closest('select');   // the first option, or the selected one
    if (sel && (!sel.started || 'selected' in attrs)) { sel.started = true; sel.value = attrs.value || ''; }
    if (!VOID[tag] && !/\/$/.test(m[3])) stack.push(el);
  }
}

module.exports = { El: El, descendants: descendants, parseInto: parseInto, queryAll: queryAll };
