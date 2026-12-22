/**
 * Every OpsCore name a portal page or script uses must be one ops-core.js exports: a missing one only throws when that
 * line runs, so a page can look fine until someone presses the button.
 * Usage: node scripts/core-names-tests.js   (exit 0 = every name exists)
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var portal = path.join(__dirname, '..', 'portal'), box = { console: console };
box.window = box;
vm.runInNewContext(fs.readFileSync(path.join(portal, 'js', 'ops-core.js'), 'utf8'), box, { filename: 'ops-core.js' });
var files = fs.readdirSync(path.join(portal, 'js')).filter(function (f) { return /\.js$/.test(f) && f !== 'ops-core.js'; }).map(function (f) { return path.join('js', f); })
  .concat(fs.readdirSync(portal).filter(function (f) { return /\.html$/.test(f); }));
var uses = 0, missing = [];
files.forEach(function (f) {
  var text = fs.readFileSync(path.join(portal, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
  var short = /\bC = (?:global\.|window\.)?OpsCore\b/.test(text) ? '(?:OpsCore|C)' : 'OpsCore';
  var re = new RegExp('(?:^|[^.\\w$])(?:window\\.|global\\.)?' + short + '\\.([A-Za-z_$][\\w$]*)', 'g'), m;
  while ((m = re.exec(text))) { uses++; if (!(m[1] in box.OpsCore) && missing.indexOf(f + ': ' + m[1]) === -1) missing.push(f + ': ' + m[1]); }
});
missing.forEach(function (x) { console.log('FAIL: ' + x + ' is not exported by ops-core.js'); });
if (uses < 200) { console.log('FAIL: only ' + uses + ' uses found, so the check itself is broken'); process.exit(1); }
console.log(missing.length ? missing.length + ' names missing.' : 'OK: ' + uses + ' uses in ' + files.length + ' files, every name exists.');
process.exit(missing.length ? 1 : 0);
