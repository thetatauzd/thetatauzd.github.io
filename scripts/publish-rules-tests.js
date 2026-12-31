#!/usr/bin/env node
/**
 * scripts/publish-rules.sh with a pretended firebase command, in a folder of its own: it stops before a live node would lose its
 * rules, but lets the rules of a retired node (RETIRED in the script) go once nothing is left in it. It never reaches the real
 * firebase command or the live database. Needs bash and python3, as the script does.
 * Usage: node scripts/publish-rules-tests.js
 */
'use strict';
var fs = require('fs'), os = require('os'), path = require('path'), run = require('child_process').spawnSync;
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }

var SH = fs.readFileSync(path.join(__dirname, 'publish-rules.sh'), 'utf8'), LIST = /^RETIRED="([^"]*)"/m;
var GUARD = "auth != null && newData.child('role').val() === 'pending'", NONE = { '.read': false };
/** Runs it. live, file: top-level nodes of the rules; data: what is left in the live nodes; answers y. -> what it did */
function publish(live, file, data, allow, answer) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-rules-')), at = function (f) { return path.join(dir, f); };
  function rules(nodes) { return JSON.stringify({ rules: Object.assign({ '.read': false, users: { $uid: { '.validate': GUARD } } }, nodes) }); }
  fs.mkdirSync(at('scripts')); fs.mkdirSync(at('bin')); fs.mkdirSync(at('data')); fs.mkdirSync(at('tmp'));
  fs.writeFileSync(at('scripts/publish-rules.sh'), SH.replace(LIST, 'RETIRED="oldList oldNames oldReports"'));   // so this holds whatever the list says
  fs.writeFileSync(at('firebase.json'), '{}'); fs.writeFileSync(at('firebase-database.rules.json'), rules(file)); fs.writeFileSync(at('live.json'), rules(live));
  Object.keys(data || {}).forEach(function (n) { fs.writeFileSync(at('data/' + n), data[n]); });
  fs.writeFileSync(at('bin/firebase'), ['#!/bin/bash', 'cd "' + dir + '"', '[ -e busy ] && echo "two at once" >> log', 'touch busy', 'echo "$*" >> log', 'code=0',
    'if [ "$1" = deploy ]; then cp firebase-database.rules.json live.json',
    'elif [ "$2" = /.settings/rules ]; then cat live.json',
    'elif [ -e "data$2" ]; then cat "data$2"; [ "$(cat "data$2")" = broken ] && code=1',
    'else echo null; fi', 'rm busy', 'exit $code', ''].join('\n'), { mode: 493 });   // 493: 0755
  var r = run('bash', [at('scripts/publish-rules.sh')].concat(allow ? [allow] : []), { input: (answer || 'y') + '\n', encoding: 'utf8', env: { PATH: at('bin') + ':' + process.env.PATH, TMPDIR: at('tmp') } });
  var log = fs.readFileSync(at('log'), 'utf8').split('\n').filter(Boolean), out = r.stdout + r.stderr;
  fs.rmSync(dir, { recursive: true });
  return { published: log.indexOf('deploy --only database') !== -1, asked: log.filter(function (l) { return /--shallow/.test(l); }), once: log.indexOf('two at once') === -1, code: r.status, out: out };
}
function did(r) { return [r.published, r.asked, r.code === 0]; }
var ALL = { events: NONE, oldList: NONE, oldNames: NONE, oldReports: NONE }, LEFT = { events: NONE };
var Q = ['database:get /oldList --shallow', 'database:get /oldNames --shallow', 'database:get /oldReports --shallow'], r;

r = publish(ALL, LEFT);
eq('the retired nodes are empty: asked about one at a time, and published', [did(r), r.once, /Live rules match the file: True/.test(r.out)], [[true, Q, true], true, true]);
r = publish(ALL, LEFT, { oldList: '{"501":true}' });
eq('one of them still holds data: nothing is published, and it says which', [did(r), /\/oldList still holds data/.test(r.out), /STOP: the file would remove live nodes: \['oldList'\]/.test(r.out)], [[false, Q, false], true, true]);
['oldNames', 'oldReports'].forEach(function (n) { var d = {}; d[n] = '{"x":true}'; eq('the same for ' + n, did(publish(ALL, LEFT, d)), [false, Q, false]); });
eq('no answer about the data: nothing is published', did(publish(ALL, LEFT, { oldList: 'broken' })), [false, [Q[0]], false]);
eq('an answer that is not null, whatever it is, is data', did(publish(ALL, LEFT, { oldReports: '' }))[0], false);
r = publish(ALL, { oldList: NONE, oldNames: NONE, oldReports: NONE });
eq('any other live node still stops it, and is not asked about', [did(r), /remove live nodes: \['events'\]/.test(r.out)], [[false, [], false], true]);
eq('naming it on the command line does not help', did(publish(ALL, { oldList: NONE, oldNames: NONE, oldReports: NONE }, {}, 'events')), [false, [], false]);
eq('nothing changes: published, and nothing is asked about', did(publish(LEFT, LEFT)), [true, [], true]);
eq('the answer no: nothing is published', did(publish(ALL, LEFT, {}, '', 'n')), [false, Q, false]);
eq('a changed node not named still stops it', did(publish(ALL, { events: { '.read': true } })), [false, Q, false]);
eq('named: published', did(publish(ALL, { events: { '.read': true } }, {}, 'events')), [true, Q, true]);
eq('the names are the ones whose rules are gone from the file', (function () { var R = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase-database.rules.json'), 'utf8')).rules;
  return LIST.exec(SH)[1].split(' ').filter(function (n) { return n in R; }); })(), []);

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
