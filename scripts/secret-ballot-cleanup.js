// One-time secret-ballot cleanup. For every poll that still holds who voted what:
//   live sessions/{sid}/polls/{pid}/votes  -> totals saved to .../aggregation, then the votes deleted
//   sessionHistory/{sid}/polls/{pid}/voters -> totals saved to .../aggregation (+ ballots, secret), voters deleted
// Totals are computed with PortalDb.computeAggregation, the same code the portal uses.
// Ran once on 2026-12-03 for the live sessions; the history step runs after the secret-ballot
// pages are live (the old history page read the voter records). Sessions never ended are skipped:
// End session saves their totals and deletes their ballots.
// --who-voted deletes the who-voted lists (hasVoted, progress) of ended sessions, as End session
// does since December 2026: nothing reads them after the end, and with one voter in a poll they
// show that brother's choice next to the totals.
// Needs the Firebase CLI logged in as a project Owner.
// Usage: node scripts/secret-ballot-cleanup.js [--sessions] [--history] [--who-voted] [--apply]
// Without --apply it only reports. Prints counts, never names or votes.
var cp = require('child_process'), fs = require('fs'), vm = require('vm'), path = require('path'), os = require('os');
var repo = path.join(__dirname, '..');
var apply = process.argv.indexOf('--apply') !== -1;
var doSessions = process.argv.indexOf('--sessions') !== -1;
var doHistory = process.argv.indexOf('--history') !== -1;
var doWhoVoted = process.argv.indexOf('--who-voted') !== -1;
var ONLY = process.env.ONLY || '';   // limit to session ids starting with this (a first test run)
if (!doSessions && !doHistory && !doWhoVoted) { console.log('Say --sessions, --history and/or --who-voted'); process.exit(1); }

function fb(args, input) {
  return cp.execFileSync('firebase', args.concat(['--project', 'thetatauzd-2ab25']),
    { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, input: input });
}
function get(p) { return JSON.parse(fb(['database:get', p]) || 'null'); }
function update(p, data) {
  var file = path.join(os.tmpdir(), 'secret-ballot-patch-' + process.pid + '.json');
  fs.writeFileSync(file, JSON.stringify(data));
  try { fb(['database:update', p, file, '--force']); } finally { fs.unlinkSync(file); }
}

var ctx = { console: console }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(repo, 'portal/js/db.js'), 'utf8'), ctx);
var D = ctx.PortalDb;
function plain(x) { return JSON.parse(JSON.stringify(x)); }

if (doSessions) {
  var sessions = get('/sessions') || {};
  var polls = 0, ballots = 0, sessionsTouched = 0, skipped = [], failed = [];
  Object.keys(sessions).forEach(function (sid) {
    if (ONLY && sid.indexOf(ONLY) !== 0) return;
    var s = sessions[sid] || {};
    var meta = s.meta || {};
    var held = 0;
    Object.keys(s.polls || {}).forEach(function (pid) { held += Object.keys(((s.polls[pid] || {}).votes) || {}).length; });
    // A session that was never ended can still be rejoined and its polls reopened, and the app
    // recounts from the ballots: leave it alone. End session saves its totals and deletes them.
    if (meta.status !== 'ended') {
      if (held) skipped.push(sid.slice(0, 8) + ' (' + (meta.status || 'no status') + ', started ' +
        (meta.createdAt ? new Date(meta.createdAt).toISOString().slice(0, 10) : '?') + ', ' + held + ' ballots)');
      return;
    }
    var patch = {};
    Object.keys(s.polls || {}).forEach(function (pid) {
      var p = s.polls[pid] || {};
      var votes = p.votes || {};
      var n = Object.keys(votes).length;
      if (!n) return;
      // A closed poll keeps the totals saved when it closed (as End session does): ballots that
      // landed after the close must not replace them.
      if (!(p.status === 'closed' && p.aggregation)) {
        patch['polls/' + pid + '/aggregation'] = plain(D.computeAggregation(p.type, votes, p.candidates));
      }
      patch['polls/' + pid + '/votes'] = null;
      polls++; ballots += n;
    });
    if (!Object.keys(patch).length) return;
    sessionsTouched++;
    if (apply) { try { update('/sessions/' + sid, patch); } catch (e) { failed.push(sid.slice(0, 8) + ': ' + String(e.message).split('\n')[0]); } }
  });
  console.log('Live sessions: ' + (apply ? 'cleaned ' : 'would clean ') + polls + ' polls in ' + sessionsTouched +
    ' ended sessions, ' + ballots + ' ballots ' + (apply ? 'deleted' : 'to delete') + '.');
  if (skipped.length) console.log('Left alone (never ended): ' + skipped.join('; '));
  if (failed.length) console.log('FAILED: ' + failed.join('; '));
  if (apply) {
    var left = 0, after = get('/sessions') || {};
    Object.keys(after).forEach(function (sid) { Object.keys((after[sid] || {}).polls || {}).forEach(function (pid) { left += Object.keys(((after[sid].polls[pid] || {}).votes) || {}).length; }); });
    var leftEnded = 0;
    Object.keys(after).forEach(function (sid) { if (((after[sid] || {}).meta || {}).status !== 'ended') return;
      Object.keys(after[sid].polls || {}).forEach(function (pid) { leftEnded += Object.keys(((after[sid].polls[pid] || {}).votes) || {}).length; }); });
    console.log('Check: ' + leftEnded + ' ballots left in ended sessions (' + left + ' in all sessions, counting ones never ended).');
  }
}

if (doHistory) {
  var hist = get('/sessionHistory') || {};
  var hp = 0, hv = 0, ht = 0, hfailed = [];
  Object.keys(hist).forEach(function (sid) {
    if (ONLY && sid.indexOf(ONLY) !== 0) return;
    var s = hist[sid] || {};
    var patch = {};
    Object.keys(s.polls || {}).forEach(function (pid) {
      var p = s.polls[pid] || {};
      var voters = p.voters || {};
      var n = Object.keys(voters).length;
      if (!n) return;
      patch['polls/' + pid + '/aggregation'] = plain(D.computeAggregation(p.type, voters, p.candidates));
      patch['polls/' + pid + '/ballots'] = n;
      patch['polls/' + pid + '/secret'] = true;
      patch['polls/' + pid + '/voters'] = null;
      hp++; hv += n;
    });
    if (!Object.keys(patch).length) return;
    ht++;
    if (apply) { try { update('/sessionHistory/' + sid, patch); } catch (e) { hfailed.push(sid.slice(0, 8) + ': ' + String(e.message).split('\n')[0]); } }
  });
  if (hfailed.length) console.log('FAILED: ' + hfailed.join('; '));
  console.log('Session History: ' + (apply ? 'cleaned ' : 'would clean ') + hp + ' polls in ' + ht + ' sessions, ' + hv +
    ' who-voted-what records ' + (apply ? 'deleted' : 'to delete') + '.');
  if (apply) {
    var after2 = get('/sessionHistory') || {}, left2 = 0;
    Object.keys(after2).forEach(function (sid) { Object.keys((after2[sid] || {}).polls || {}).forEach(function (pid) { left2 += Object.keys(((after2[sid].polls[pid] || {}).voters) || {}).length; }); });
    console.log('Check: ' + left2 + ' who-voted-what records left in Session History.');
  }
}

if (doWhoVoted) {
  var all = get('/sessions') || {};
  var wl = 0, wp = 0, ws = 0, wfailed = [];
  Object.keys(all).forEach(function (sid) {
    if (ONLY && sid.indexOf(ONLY) !== 0) return;
    var s = all[sid] || {};
    if ((s.meta || {}).status !== 'ended') return;   // a live session still needs them
    var patch = {};
    Object.keys(s.polls || {}).forEach(function (pid) {
      var p = s.polls[pid] || {};
      var n = Object.keys(p.hasVoted || {}).length + Object.keys(p.progress || {}).length;
      if (!n) return;
      patch['polls/' + pid + '/hasVoted'] = null;
      patch['polls/' + pid + '/progress'] = null;
      wp++; wl += n;
    });
    if (!Object.keys(patch).length) return;
    ws++;
    if (apply) { try { update('/sessions/' + sid, patch); } catch (e) { wfailed.push(sid.slice(0, 8) + ': ' + String(e.message).split('\n')[0]); } }
  });
  if (wfailed.length) console.log('FAILED: ' + wfailed.join('; '));
  console.log('Who voted: ' + (apply ? 'cleaned ' : 'would clean ') + wp + ' polls in ' + ws + ' ended sessions, ' + wl +
    ' entries ' + (apply ? 'deleted' : 'to delete') + '.');
  if (apply) {
    var after3 = get('/sessions') || {}, left3 = 0;
    Object.keys(after3).forEach(function (sid) { if (((after3[sid] || {}).meta || {}).status !== 'ended') return;
      Object.keys(after3[sid].polls || {}).forEach(function (pid) { var p = after3[sid].polls[pid] || {};
        left3 += Object.keys(p.hasVoted || {}).length + Object.keys(p.progress || {}).length; }); });
    console.log('Check: ' + left3 + ' who-voted entries left in ended sessions.');
  }
}
