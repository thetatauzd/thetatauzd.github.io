/**
 * The votes this computer opened and that have not ended, so whoever closed Session control gets a button back in, there
 * and on Home. Only the session ids are kept here (localStorage, shared by all tabs, the newest first). Whether a vote still
 * runs, its name and its code come from the database every time, so one that was ended on another computer is not offered.
 *   save(sid): when Session control opens a session. clear(sid): when that session has ended.
 *   find(db, sid) -> a promise of { sid, code, type, options, title } of that vote, or without sid of the newest one that
 *     still runs; null when there is none. It rejects when the database cannot be read, and forgets nothing then.
 */
(function (global) {
  'use strict';

  var KEY = 'running_votes';

  function kept() {
    try { var list = JSON.parse(global.localStorage.getItem(KEY)); return Array.isArray(list) ? list : []; } catch (e) { return []; }
  }
  function keep(list) {
    try { if (list.length) global.localStorage.setItem(KEY, JSON.stringify(list)); else global.localStorage.removeItem(KEY); } catch (e) {}
  }
  function others(sid) { return kept().filter(function (k) { return k !== sid; }); }

  function save(sid) { keep([sid].concat(others(sid))); }
  function clear(sid) { keep(others(sid)); }

  function find(db, sid) {
    var list = sid ? [sid] : kept();
    function next(i) {
      if (i >= list.length) return Promise.resolve(null);
      return db.ref('sessions/' + list[i] + '/meta').once('value').then(function (snap) {
        var meta = snap.val();
        if (!meta || meta.status === 'ended') { clear(list[i]); return next(i + 1); }
        return { sid: list[i], code: meta.accessCode || '', type: meta.sessionType, options: meta.voteOptions, title: meta.sessionTitle || '' };
      });
    }
    return next(0);
  }

  /** What the line says: A vote is still running: Fall bids (code ABCD). */
  function text(vote) {
    return 'A vote is still running' + (vote.title ? ': ' + vote.title : '') + (vote.code ? ' (code ' + vote.code + ')' : '') + '.';
  }

  global.PortalRunningVote = { save: save, clear: clear, find: find, text: text };
})(typeof window !== 'undefined' ? window : this);
