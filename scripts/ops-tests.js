#!/usr/bin/env node
/**
 * Runs portal/ops-tests.html in node: loads ops-core.js and family-tree-core.js into a sandbox with no
 * Firebase and a stub document, runs the page's inline test script, prints every result line and the summary,
 * and exits 1 on any failure.  Usage: node scripts/ops-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var html = fs.readFileSync(path.join(root, 'portal', 'ops-tests.html'), 'utf8');
var m = html.match(/<script id="ops-tests">([\s\S]*?)<\/script>/);
if (!m) { console.error('No <script id="ops-tests"> block in portal/ops-tests.html'); process.exit(2); }

var elements = {};
function el(id) { return elements[id] || (elements[id] = { id: id, innerHTML: '', textContent: '', className: '' }); }
var sandbox = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt };
sandbox.window = sandbox;
var context = vm.createContext(sandbox);

function load(rel) { vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), context, { filename: rel }); }
load('portal/js/ops-core.js');
load('portal/js/family-tree-core.js');

sandbox.document = { getElementById: el };
vm.runInContext(m[1], context, { filename: 'portal/ops-tests.html#ops-tests' });

var r = sandbox.__opsTests;
if (!r) { console.error('The tests did not report results.'); process.exit(2); }

function text(s) {
  return s.replace(/<pre>([\s\S]*?)<\/pre>/g, function (_, p) { return '\n' + p; })
    .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
var lis = el('results').innerHTML.match(/<li[\s\S]*?<\/li>/g) || [];
lis.forEach(function (li) { console.log(text(li)); });
console.log('');
console.log(el('summary').textContent);
process.exit(r.fail ? 1 : 0);
