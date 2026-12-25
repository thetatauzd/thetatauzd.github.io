/**
 * The emails exec writes on Email the chapter: who gets one, what is wrong with it, and the email itself. Pure: no DOM, no
 * Firebase, no sending. The page (js/email.js) and the regent@ script (apps-script/RegentGateway.gs) both run this file,
 * so the count and the look on the screen are what goes out. After a change the script has to be pasted again.
 * What is typed is text, never markup. A pending sign-up or an alumnus is in no group.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, M = global.MinutesCore;
  var MAX_SUBJECT = 120, MAX_TEXT = 5000, MAX_BYTES = 8000;   // the script keeps each email in one property of 9 KB

  function pledge(u) { return u.status === 'pnm' || u.role === 'pnm'; }
  function brother(u) { return !!M.MAIL_TO[u.status] && !pledge(u); }
  function holds(u, settings, only) {
    var defs = C.withDefaults(settings).positions;
    return brother(u) && Object.keys(u.positions || {}).some(function (p) { return u.positions[p] && defs[p] && (!only || C.positionGroup(defs[p]) === only); });
  }
  /** to: how the email itself names them, after "Sent by ... to". */
  var GROUPS = [
    { key: 'brothers', label: 'Every brother (Active, Co-op and Abroad)', to: 'every brother', has: brother },
    { key: 'active', label: 'Active brothers', to: 'every Active brother', has: function (u) { return brother(u) && u.status === 'active'; } },
    { key: 'away', label: 'Brothers on co-op or abroad', to: 'every brother on co-op or abroad', has: function (u) { return brother(u) && u.status !== 'active'; } },
    { key: 'everyone', label: 'Every brother and pledge', to: 'every brother and pledge', has: function (u) { return brother(u) || pledge(u); } },
    { key: 'pledges', label: 'Pledges', to: 'every pledge', has: pledge },
    { key: 'officers', label: 'Everyone with a position', to: 'everyone with a position', has: function (u, s) { return holds(u, s); } },
    { key: 'exec', label: 'Exec', to: 'exec', has: function (u, s) { return holds(u, s, 'officer'); } }
  ];
  function group(key) { return GROUPS.filter(function (g) { return g.key === key; })[0] || null; }

  function goodEmail(v) { return typeof v === 'string' && v.length <= 254 && /^[^\s@<>",;:()\\]+@[^\s@<>",;:()\\]+\.[^\s@<>",;:()\\]+$/.test(v); }

  /** users: the users node. -> [{ uid, to }], one for each inbox, in an order that stays the same from day to day. */
  function recipients(users, key, settings) {
    var g = group(key), seen = {};
    if (!g) return [];
    return Object.keys(users || {}).sort().map(function (uid) {
      var u = users[uid] || {};
      return { uid: uid, to: typeof u.email === 'string' ? u.email.trim() : '', in: u.role !== 'pending' && g.has(u, settings) };
    }).filter(function (p) {
      var low = p.to.toLowerCase();
      if (!p.in || !goodEmail(p.to) || seen[low]) return false;
      return (seen[low] = true);
    }).map(function (p) { return { uid: p.uid, to: p.to }; });
  }

  /** The three things a person fills in, tidied. The subject is one line: a line break there could add headers. */
  function clean(m) {
    m = m || {};
    function str(v) { return typeof v === 'string' ? v : ''; }
    return { group: str(m.group), subject: str(m.subject).replace(/\s+/g, ' ').trim(), text: str(m.text).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim() };
  }
  /** Its size as stored: an emoji is two halves of 2 bytes each. */
  function bytes(s) { var n = 0, i, c; for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); n += c < 128 ? 1 : c < 2048 || (c >= 0xD800 && c < 0xE000) ? 2 : 3; } return n; }

  /** What has to be fixed before it can go out, in plain words. */
  function problems(raw) {
    var m = clean(raw), out = [];
    if (!group(m.group)) out.push('Pick who gets it.');
    if (!m.subject) out.push('Give it a subject.');
    if (m.subject.length > MAX_SUBJECT) out.push('The subject is too long: ' + m.subject.length + ' of ' + MAX_SUBJECT + ' characters.');
    if (!m.text) out.push('Write the message.');
    if (m.text.length > MAX_TEXT) out.push('The message is too long: ' + m.text.length + ' of ' + MAX_TEXT + ' characters. Put the rest in a document and link to it.');
    else if (bytes(JSON.stringify(m.subject + m.text)) > MAX_BYTES) out.push('The message is too long for its many emoji or special characters. Shorten it.');
    return out;
  }

  /** What may not belong in an email, as on Write minutes: 'a phone number', 'ritual or a password'. Only a warning. */
  function warnings(raw) {
    var m = clean(raw);
    return M.warnings({ sections: { regent: m.subject + '\n' + m.text } }).map(function (w) { return w.what; });
  }

  /** The sender as brothers know them: 'Sam Example, Scribe'. The first position in the order of Chapter Settings. */
  function sender(user, settings) {
    var defs = C.withDefaults(settings).positions, held = (user && user.positions) || {};
    var first = Object.keys(held).filter(function (p) { return held[p] && defs[p]; }).sort(function (a, b) { return (defs[a].order || 0) - (defs[b].order || 0); })[0];
    return (clean({ subject: user && user.name }).subject || 'An officer') + (first ? ', ' + defs[first].label : '');
  }

  /** { subject, text, html }. from: what sender() gives. Mail programs drop style sheets, so every style is on its element. */
  function email(raw, from) {
    var m = clean(raw), g = group(m.group), foot = 'Sent by ' + from + ', to ' + (g ? g.to : 'the chapter') + '. Replies go to regent@thetatauzd.org.';
    var FONT = 'font-family:Arial,Helvetica,sans-serif;color:#2b2320;word-break:break-word;overflow-wrap:anywhere;', P = '<p style="' + FONT + 'margin:0;font-size:15px;line-height:1.5;">';
    var body = m.text.split(/\n{2,}/).map(function (part) {
      return '<div style="margin:0 0 14px;">' + M.textHtml(part).replace(/<p>/g, P).replace(/<ul>/g, '<ul style="margin:0;padding-left:22px;">')
        .replace(/<li>/g, '<li style="' + FONT + 'margin:0 0 4px;font-size:15px;line-height:1.5;">').replace(/<a href=/g, '<a style="color:#8b0000;" href=') + '</div>';
    }).join('');
    return { subject: m.subject, text: m.text + '\n\n' + foot,
      html: '<div style="max-width:600px;margin:0 auto;padding:8px 4px;">' + body + '<div style="margin-top:22px;padding-top:12px;border-top:1px solid #ddd3c8;"><p style="' + FONT + 'margin:0;font-size:13px;line-height:1.5;color:#5f5550;">' + C.esc(foot) + '</p></div></div>' };
  }

  global.MessageCore = { GROUPS: GROUPS, MAX_SUBJECT: MAX_SUBJECT, MAX_TEXT: MAX_TEXT, group: group, goodEmail: goodEmail, recipients: recipients, clean: clean, problems: problems, warnings: warnings, sender: sender, email: email };
})(typeof window !== 'undefined' ? window : this);
