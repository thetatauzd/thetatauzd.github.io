#!/usr/bin/env node
/**
 * Id audit for the portal pages. For every portal/*.html it reads the page scripts the page loads (and the
 * inline <script> blocks), collects the element ids they look up, and reports any id that exists neither in the
 * page nor in an id written by those scripts. A missing id after a markup change blanks a whole page.
 *
 * Looked up: $('x'), getElementById('x'), querySelector('#x...'), and the first argument of a helper that the
 * script itself declares (any function whose body calls getElementById or $ on its first parameter, found
 * automatically: setStatus, setTile, show, showCard, setNote, setBusy, showEditor, showOffer, wirePicker, ...). Ids built from variables
 * (string concatenation) cannot be checked statically and are skipped.
 * Counted as present: id="x" / id='x' / id: 'x' / .id = 'x' anywhere in the page or its scripts, and the ids
 * auth.js builds. Scripts a page loads from another script (a ?v= file name in a string) are read too.
 * Optional lookups are listed in OPTIONAL with the guard that makes each harmless.
 * Usage: node scripts/ids-check.js     (exit 1 when an id is missing; no dependencies)
 */
'use strict';
var fs = require('fs');
var path = require('path');

var portal = path.join(__dirname, '..', 'portal');

// Lookups that are intentionally optional or that belong to another page's entry point.
// Each rule: file (script), optional page, test(id) -> true when the lookup may be missing, and the reason.
var OPTIONAL = [
  { file: 'js/auth.js', test: function (id) { return /^(dd-menu|ops-dd-menu|admin-dd-menu|user-name|admin-dropdown|ops-dropdown)$/.test(id); },
    why: 'auth.js buildMenus and initNav guard each one: if (meMenu), if (opsMenu), if (adminMenu), if (nameEl), if (adminDd), if (opsDd); login, pending and site-admin carry only some of the menus' },
  { file: 'js/auth.js', test: function (id) { return id === 'page-status'; },
    why: 'PortalAuth.loadFailed guards it (if (!el) return); nav-tests.js checks that every page whose script uses loadFailed has the element' },
  { file: 'js/newsletters.js', test: function (id) { return id === 'nl-photo'; },
    why: 'the select is made by photoSelect(DEFAULT_PHOTO, "nl-photo") at runtime; both lookups guard it: photoEl ? photoEl.value : "" and if (!select || !img) return' },
  { file: 'js/ops-tracker.js', page: 'index.html', test: function (id) { return !/^(stat-|qa-)/.test(id); },
    why: 'the home page calls only renderHomeStats (stat-* and qa-* ids); the other lookups belong to the tracker page init()' },
  { file: 'js/ops-tracker.js', page: 'tracker.html', test: function (id) { return /^(stat-|qa-|greeting-term$)/.test(id); },
    why: 'the tracker page runs init(), never renderHomeStats (the home page card, which also fills greeting-term)' }
];

function isOptional(page, u) {
  return OPTIONAL.some(function (r) { return r.file === u.file && (!r.page || r.page === page) && r.test(u.id); });
}

function read(p) { return fs.readFileSync(p, 'utf8'); }

function lineOf(text, index) { return text.slice(0, index).split('\n').length; }

// Mask comments so a commented-out lookup is not counted (keeps offsets and line numbers).
function maskComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, function (m) { return m.replace(/[^\n]/g, ' '); })
    .replace(/(^|[^:'"\\])\/\/[^\n]*/g, function (m, p) { return p + m.slice(p.length).replace(/[^\n]/g, ' '); });
}

// Names of local helpers (function NAME(p, ...) or var NAME = function (p, ...)) whose body passes their first
// parameter to getElementById or $. Calls such as NAME('some-id') are then audited like any other lookup.
// Helpers that guard the lookup (if (!el) return) are still audited: list the harmless ones in OPTIONAL.
function idHelpers(code) {
  var names = [], m;
  var re = /(?:function\s+([\w$]+)|(?:var|let|const)\s+([\w$]+)\s*=\s*function\s*[\w$]*)\s*\(\s*([\w$]+)/g;
  while ((m = re.exec(code))) {
    var name = m[1] || m[2], param = m[3];
    if (name === '$') continue; // already covered by the $('x') pattern
    var open = code.indexOf('{', m.index + m[0].length);
    if (open < 0) continue;
    var depth = 0, i = open;
    for (; i < code.length; i++) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}' && --depth === 0) break;
    }
    var body = code.slice(open, i);
    var p = param.replace(/\$/g, '\\$');
    if (new RegExp('getElementById\\(\\s*' + p + '\\s*\\)|(?:^|[^\\w$.])\\$\\(\\s*' + p + '\\s*[,)]').test(body) && names.indexOf(name) < 0) names.push(name);
  }
  return names;
}

function lookups(src, file) {
  var out = [];
  var code = maskComments(src);
  var res = [
    /(?:^|[^\w$.])\$\(\s*(['"])([^'"]+)\1\s*[,)]/g,
    /getElementById\(\s*(['"])([^'"]+)\1\s*\)/g,
    /querySelector(?:All)?\(\s*(['"])#([\w-]+)[^'"]*\1\s*\)/g
  ];
  // helpers declared as function NAME(p ...) whose body looks an element up by its first parameter
  idHelpers(code).forEach(function (name) {
    res.push(new RegExp('(?:^|[^\\w$.])' + name + '\\(\\s*([\'"])([^\'"]+)\\1\\s*[,)]', 'g'));
  });
  res.forEach(function (re) {
    var m;
    while ((m = re.exec(code))) out.push({ id: m[2], line: lineOf(code, m.index), file: file });
  });
  return out;
}

function written(src) {
  var ids = {};
  var res = [
    /\bid=\\?(["'])([^"'\\]+)\\?\1/g,
    /\bid\s*:\s*(['"])([^'"]+)\1/g,
    /\.id\s*=\s*(['"])([^'"]+)\1/g,
    /setAttribute\(\s*['"]id['"]\s*,\s*(['"])([^'"]+)\1/g
  ];
  res.forEach(function (re) {
    var m;
    while ((m = re.exec(src))) ids[m[2]] = true;
  });
  return ids;
}

// Every script file a page needs: the <script src> tags, plus files those scripts load by name.
function scriptsFor(html) {
  var seen = {}, list = [];
  function add(name) {
    var p = path.join(portal, 'js', name);
    if (seen[name] || !fs.existsSync(p)) return;
    seen[name] = true;
    list.push(name);
    var src = read(p), m, re = /([\w-]+\.js)\?v=/g;
    while ((m = re.exec(src))) add(m[1]);
  }
  var m, re = /<script[^>]+src="js\/([\w-]+\.js)(?:\?[^"]*)?"/g;
  while ((m = re.exec(html))) add(m[1]);
  return list;
}

function inlineScripts(html) {
  var out = [], m, re = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g;
  while ((m = re.exec(html))) out.push({ text: m[1], offset: m.index + m[0].indexOf(m[1]) });
  return out;
}

var pages = fs.readdirSync(portal).filter(function (f) { return /\.html$/.test(f); }).sort();
var problems = 0, checked = 0, skippedDynamic = 0;

pages.forEach(function (page) {
  var html = read(path.join(portal, page));
  var files = scriptsFor(html);
  if (!files.length && !inlineScripts(html).length) return;
  var present = written(html);
  var uses = [];
  files.forEach(function (f) {
    var src = read(path.join(portal, 'js', f));
    var w = written(src);
    Object.keys(w).forEach(function (k) { present[k] = true; });
    uses = uses.concat(lookups(src, 'js/' + f));
  });
  inlineScripts(html).forEach(function (s) {
    uses = uses.concat(lookups(s.text, page).map(function (u) {
      u.line += lineOf(html, s.offset) - 1;
      return u;
    }));
  });
  var reported = {};
  uses.forEach(function (u) {
    checked++;
    if (present[u.id]) return;
    if (isOptional(page, u)) return;
    var key = u.id + '@' + u.file + ':' + u.line;
    if (reported[key]) return;
    reported[key] = true;
    problems++;
    console.log(page + ': missing #' + u.id + ' (' + u.file + ':' + u.line + ')');
  });
});

console.log((problems ? 'FAIL' : 'OK') + ' — ' + pages.length + ' pages, ' + checked + ' lookups checked, ' + problems + ' missing');
process.exit(problems ? 1 : 0);
