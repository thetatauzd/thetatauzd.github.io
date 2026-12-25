/**
 * Weekly emails of regent@: what changed on a brother's own record, and the reminders
 * ====================================================================================
 * BUILT, NOT LIVE (December 2026). It is not part of the script that runs as regent@ today: only
 * `node scripts/regent-script.js --weekly` prints it, together with RegentGateway.gs, whose helpers it uses. The steps to
 * switch it on, and to stop it, are in portal/apps-script/README.md, "Weekly emails".
 *
 * WHAT IT DOES
 *   weeklyRun, once a day around 6 pm: reads the database, lets MailCore.plan (portal/js/mail-core.js) decide who hears
 *   what, sends it, and remembers for each brother what he was told. It never writes to the database.
 *   settings/weeklyEmails = { mode, kinds: { changes: false, ... } } is the switch. mode 'on': to the brothers. 'test': the
 *   same emails, all of them to regent@, with a memory of their own. Anything else, or nothing there: off.
 *
 * HOW IT READS
 *   As regent@ itself, who needs the read-only role Firebase Realtime Database Viewer. The database rules do not apply to
 *   that role, so what may be in an email is decided in mail-core.js alone: never why an excuse was asked for.
 *
 * WHAT IT REMEMBERS (script properties)
 *   weekly:{mode}:{uid}   what he was told, as plan() gave it back
 *   weeklyState:{mode}    { changes: day of the last changes run that finished, late: { uid: 1 } who was not reached }
 *   A run in one mode forgets what the other one remembered, so test and on both start clean. Off forgets nothing.
 *
 * BY HAND: weeklyPreview (sends and stores nothing), weeklyInstall, weeklyRemove. Tests: scripts/weekly-email-tests.js.
 */

var WEEKLY_HOUR = 18;              // Google starts it some time within that hour
var WEEKLY_KEEP = 200;             // emails a day left for the minutes and the email page
var WEEKLY_MAX = 250;              // more in one run is a mistake
var WEEKLY_TEST_MAX = 10;
var WEEKLY_TIME_MS = 270000;       // Google stops a run after 6 minutes
var WEEKLY_WAIT_MS = 30000;
var WEEKLY_ONE = 9000;             // a property holds 9 KB,
var WEEKLY_ALL = 480000;           // all of them together 500 KB
var WEEKLY_NODES = ['events', 'attendance', 'excuses', 'adjustments', 'rollover', 'ledger', 'service', 'pdHours', 'standing'];

// -- The daily run --------------------------------------------------------------

function weeklyRun() {
  try {
    weeklyAsRegent();
    var start = Date.now(), cfg = weeklySwitch();
    if (cfg.mode === 'off') return console.log('Weekly emails: off.');
    var lock = LockService.getScriptLock();   // the same one sendMinutes takes
    if (!lock.tryLock(WEEKLY_WAIT_MS)) return console.warn('Weekly emails: other emails are going out right now. Nothing was sent. The next run makes up for it, except a Friday reminder, which waits a week.');
    try { weeklySend(cfg, start); } finally { lock.releaseLock(); }
  } catch (err) {
    console.error('Weekly emails: stopped. ' + weeklyClean(err));
    throw new Error('The weekly emails stopped. The log of this run says why.');   // so it counts as failed, and Google tells regent@
  }
}

function weeklySend(cfg, start) {
  var quota = MailApp.getRemainingDailyQuota();
  if (quota <= WEEKLY_KEEP) return console.warn('Weekly emails: nothing sent. regent@ has ' + quota + ' emails left today, and ' + WEEKLY_KEEP + ' are kept for the minutes and the email page.');
  var p = weeklyPlan(cfg, new Date(start)), todo = p.mails, total = todo.length, left = [], late = {}, sent = 0, inARow = 0, why = '', m;
  if (total > WEEKLY_MAX) {
    var text = 'Today\'s run would send ' + total + ' emails, which cannot be right, so nothing was sent. Look at what changed in the portal, then run weeklyPreview in the regent@ script. It tries again tomorrow.';
    send(REGENT_ADDRESS, { subject: 'The weekly emails stopped: too many', text: text, html: '<p>' + text + '</p>' });
    return console.error('Weekly emails: ' + total + ' in one run cannot be right. Nothing was sent.');
  }
  if (p.size > WEEKLY_ALL) throw new Error('The script properties are nearly full (' + p.size + ' characters). Nothing was sent.');

  p.drop.forEach(function (k) { p.props.deleteProperty(k); });
  if (Object.keys(p.start).length) p.props.setProperties(p.start);   // adds to what is there

  while (todo.length && !why) {
    if (Date.now() - start > WEEKLY_TIME_MS) { why = 'the time is up'; break; }
    if (cfg.mode === 'test' && sent >= WEEKLY_TEST_MAX) { why = 'a test sends ' + WEEKLY_TEST_MAX + ' a run'; break; }
    if (MailApp.getRemainingDailyQuota() <= WEEKLY_KEEP) { why = 'down to the ' + WEEKLY_KEEP + ' emails kept for other things'; break; }
    m = todo.shift();
    try {
      send(cfg.mode === 'on' ? m.to : REGENT_ADDRESS, cfg.mode === 'on' ? m : { subject: 'Test for ' + p.nameOf(m.uid) + ': ' + m.subject, text: m.text, html: m.html });
    } catch (err) {
      left.push(m);
      if (isQuotaError(err)) why = 'no emails left today';
      else if (++inARow >= MAX_REFUSALS_IN_A_ROW) why = inARow + ' refusals in a row';
      console.warn('Weekly emails: not sent to ' + m.uid + ': ' + weeklyClean(err));
      continue;
    }
    sent++; inARow = 0;
    p.props.setProperty(p.key + m.uid, JSON.stringify(m.told));   // after every one: a run that dies repeats at most one
  }
  left = left.concat(todo);
  left.forEach(function (x) { if (x.kinds.indexOf('changes') !== -1) late[x.uid] = 1; });
  p.props.setProperty('weeklyState:' + cfg.mode, JSON.stringify({ changes: p.due ? p.today : p.state.changes, late: late }));
  console.log('Weekly emails (' + cfg.mode + '): ' + sent + ' of ' + total + ' sent' + (left.length ? ', ' + left.length + ' not' + (why ? ' (' + why + ')' : '') + ', ' + left.filter(function (x) { return x.kinds.join() !== 'waiting'; }).length + ' of them tried again tomorrow' : '') + '. New starting points: ' + Object.keys(p.start).length + '.');
}

// -- What today would bring -----------------------------------------------------

/** The switch as it is in the database now. Only exactly 'on' and 'test' count, and a kind is on unless something else than true is there. */
function weeklySwitch() {
  var path = 'settings/weeklyEmails', x = weeklyRead([path])[path], kinds = {};
  x = x && typeof x === 'object' ? x : {};
  MailCore.KINDS.forEach(function (k) {
    var v = x.kinds == null ? true : typeof x.kinds === 'object' ? x.kinds[k] : false;
    kinds[k] = v == null || v === true;
  });
  return { mode: x.mode === 'on' || x.mode === 'test' ? x.mode : 'off', kinds: kinds };
}

/** Everything a run needs, and nothing sent or stored yet. In mode off: what 'on' would do, for weeklyPreview. */
function weeklyPlan(cfg, now) {
  var mode = cfg.mode === 'test' ? 'test' : 'on', other = mode === 'on' ? 'test' : 'on', key = 'weekly:' + mode + ':', today = OpsCore.ymd(now), base = weeklyRead(['settings', 'updateWindows']);
  var s = base.settings || {}, term = s.currentTerm, before = OpsCore.prevTerm(term), windows = base.updateWindows || {}, asks = OpsCore.openUpdateTerm(windows, now.getTime());
  if (!OpsCore.TERM_RE.test(String(term))) throw new Error('settings/currentTerm is not a semester.');
  var db = weeklyRead(['users', 'terms/' + term + '/policy'].concat(WEEKLY_NODES.map(function (n) { return n + '/' + term; }),
    before ? ['service/' + before, 'pdHours/' + before] : [], asks ? ['updates/' + asks] : []));
  var users = db.users || {}, all = { term: term, settings: weeklySettings(s, term, db['terms/' + term + '/policy']), users: db.users, updateWindows: windows, updates: {},
    before: { service: db['service/' + before] || {}, pdHours: db['pdHours/' + before] || {} } };
  WEEKLY_NODES.forEach(function (n) { all[n] = db[n + '/' + term] || {}; });
  if (asks) all.updates[asks] = db['updates/' + asks] || {};

  var props = PropertiesService.getScriptProperties(), had = props.getProperties(), told = {}, drop = [], late = {}, start = {}, size = 0;
  Object.keys(had).forEach(function (k) {
    var mine = k.indexOf(key) === 0, uid = k.slice(key.length), u = users[uid];
    // Gone or alumni: forgotten. So is what the other mode remembered, or going back to it would tell old news.
    if (mine ? !u || u.status === 'alumnus' : k.indexOf('weekly:' + other + ':') === 0 || k === 'weeklyState:' + other) return drop.push(k);
    if (mine) told[uid] = weeklyJson(had[k]);
    size += k.length + had[k].length;
  });

  // The day of the changes email, or the first run after one that was missed: then it is that day for everyone.
  var state = weeklyJson(had['weeklyState:' + mode]), back = (now.getDay() - MailCore.DAYS.changes + 7) % 7;
  var day = OpsCore.ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - back)), due = !state || !(state.changes >= day);
  if (!state) state = { changes: today };
  else if (due) Object.keys(users).forEach(function (uid) { late[uid] = true; });
  else late = state.late || {};

  var r = MailCore.plan(all, today, now.getTime(), told, cfg.kinds, late), odd = [];
  function fits(uid, t) {
    var text = JSON.stringify(t);
    if (text.length > WEEKLY_ONE) { odd.push(uid); return false; }   // could not be remembered, so it would go out again every time
    size += text.length + (told[uid] ? -had[key + uid].length : key.length + uid.length);
    return true;
  }
  Object.keys(r.start).forEach(function (uid) { if (fits(uid, r.start[uid])) start[key + uid] = JSON.stringify(r.start[uid]); });
  var mails = r.mails.filter(function (m) { if (MessageCore.goodEmail(m.to)) return fits(m.uid, m.told); odd.push(m.uid); return false; });
  if (odd.length) console.warn('Weekly emails: left out, no usable address or too much to remember: ' + odd.join(', ') + '.');
  return { term: term, today: today, key: key, props: props, mails: mails, start: start, drop: drop, state: state, due: due, size: size,
    nameOf: function (uid) { return String((users[uid] || {}).name || 'a brother').replace(/\s+/g, ' ').trim().slice(0, 60); } };
}

/** The numbers Stats would use for that term: settingsFor of RegentGateway.gs, from what is already read. */
function weeklySettings(s, term, policy) {
  var full = OpsCore.withDefaults({ positions: s.positions, statuses: s.statuses, eventTypes: s.eventTypes, policy: s.policy, pdKinds: s.pdKinds });
  full.sheetPolicy = s.sheetPolicy || null;
  return OpsCore.termSettings(full, term, policy);
}

/** path -> what is there. Only ever reads. The key of regent@ goes in the header, so no address holds it. Of the semester updates only who sent one, not what. */
function weeklyRead(paths) {
  var out = {}, token = ScriptApp.getOAuthToken();
  UrlFetchApp.fetchAll(paths.map(function (p) {
    return { url: FIREBASE_DB_URL + '/' + p + '.json' + (/^updates\//.test(p) ? '?shallow=true' : ''), headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
  })).forEach(function (res, i) {
    var code = res.getResponseCode();
    if (code === 401 || code === 403) throw new Error('regent@ may not read the database (' + paths[i] + ', ' + code + '). It needs the role Firebase Realtime Database Viewer and the permissions of the --weekly manifest.');
    if (code !== 200) throw new Error('The database did not answer (' + paths[i] + ', ' + code + ').');
    out[paths[i]] = JSON.parse(res.getContentText() || 'null');
  });
  return out;
}

function weeklyJson(text) { try { return JSON.parse(text || 'null'); } catch (e) { return null; } }
function weeklyClean(err) { return withoutAddresses(redact((err && err.message) || err)); }

// -- By hand, in the script editor ------------------------------------------------

/** What a run would do now. Sends nothing, stores nothing. */
function weeklyPreview() {
  try {
    var quota = MailApp.getRemainingDailyQuota();
    console.log('Emails left today: ' + quota + (quota > WEEKLY_KEEP ? '.' : '. That is too few: it only sends while more than ' + WEEKLY_KEEP + ' are left.'));
    var cfg = weeklySwitch(), p = weeklyPlan(cfg, new Date()), n = {};
    p.mails.forEach(function (m) { m.kinds.forEach(function (k) { n[k] = (n[k] || 0) + 1; }); });
    console.log('The database can be read. Semester: ' + p.term + '. Mode: ' + cfg.mode + '.');
    console.log((cfg.mode === 'off' ? 'If it were on, ' : '') + p.today + ': ' + p.mails.length + ' emails' + (p.mails.length ? ' (' + Object.keys(n).map(function (k) { return k + ' ' + n[k]; }).join(', ') + ')' : '') +
      ', and a starting point without an email for ' + Object.keys(p.start).length + '. Nothing was sent or stored.');
  } catch (err) { console.error('Weekly emails: ' + weeklyClean(err)); }
}

function weeklyTriggers() { return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'weeklyRun'; }); }

/** A run sends as whoever started it or made its trigger, and Google shows nobody the triggers of somebody else. */
function weeklyAsRegent() { if (Session.getEffectiveUser().getEmail() !== REGENT_ADDRESS) throw new Error('Sign in as regent@ first.'); }

/** Exactly one daily trigger, however often it is run. */
function weeklyInstall() {
  weeklyAsRegent();
  var have = weeklyTriggers();
  have.slice(1).forEach(function (t) { ScriptApp.deleteTrigger(t); });
  if (!have.length) ScriptApp.newTrigger('weeklyRun').timeBased().atHour(WEEKLY_HOUR).everyDays(1).inTimezone('America/New_York').create();
  console.log('weeklyRun starts once a day. What it does is up to settings/weeklyEmails: mode ' + weeklySwitch().mode + ' now.');
}

function weeklyRemove() {
  weeklyAsRegent();
  var have = weeklyTriggers();
  have.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  console.log(have.length ? 'Removed: ' + have.length + '. weeklyRun does not start by itself any more.' : 'There was no trigger to remove.');
}
