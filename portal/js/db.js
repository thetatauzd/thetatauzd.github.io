/**
 * Realtime Database helpers for sessions, polls, votes, aggregation.
 *
 * Poll types:
 *   rush_prelim  — ranked scorecard (+2/+1/0/-1/-2) over a list of candidates
 *   rush_bid     — Yes/No/Abstain, 75% threshold
 *   motion       — Yes/No/Abstain, adjustable threshold
 *   pnm_vote     — Yes/No/Abstain, 75% threshold, flags outliers
 *   pnm_depledge — Yes/No only, 50% threshold
 *
 * Structure:
 *   sessionByCode/{code} = sessionId
 *   sessions/{sessionId}/meta = { accessCode, createdBy, createdAt, status }
 *   sessions/{sessionId}/currentPollIndex = number
 *   sessions/{sessionId}/pollOrder = [ pollId0, pollId1, ... ]
 *   sessions/{sessionId}/polls/{pollId} = { name, type, status, threshold?, minimumScore?, candidates? }
 *   sessions/{sessionId}/polls/{pollId}/votes/{uid} = { vote, votedAt }
 *     - rush_prelim vote is object { candidateName: score }
 *     - all others vote is a string ('yes'/'no'/'abstain')
 *   sessions/{sessionId}/polls/{pollId}/hasVoted/{uid} = true
 *   sessions/{sessionId}/polls/{pollId}/aggregation
 *     - rush_prelim: { candidateScores: { safeKey: { name, total, count, dist: { s2, s1, s0, 's-1', 's-2' } } }, totalVoters }
 *       (keys are ballotKey(name) so they are legal Firebase keys; use
 *       decodeAggregation() before displaying)
 *     - yes/no types: { yes, no, abstain, totalVoters }
 *   Election sessions (meta.sessionType 'election'): one 'regular' poll per position with
 *     { options: [names..., 'Abstain'], election: true, position, electionRound }. optionCounts are
 *     keyed by ballotKey(name); read them with electionTally(). Ballots are deleted at session end.
 *   sessions/{sessionId}/connectedBrothers/{uid} = timestamp (presence)
 *   sessionHistory/{sessionId} = snapshot saved when session ends: { sessionTitle?, label?, polls: {
 *     pollId: { name, type, aggregation, result, ballots, secret: true, ... } } }
 *   Secret ballot (every vote): ballots are deleted when the session ends, and history keeps the
 *     totals and the ballot count, never who voted what. Read saved results with savedTotals(),
 *     ballotCount() and candidateTotals().
 *   timers/active = { startedAt, duration, status, ... }
 */
(function(global) {
  'use strict';

  const db = typeof firebase !== 'undefined' ? firebase.database() : null;

  const POLL_TYPES = {
    RANKED: 'ranked',
    REGULAR: 'regular',
    RUSH_PRELIM: 'rush_prelim',
    RUSH_BID: 'rush_bid',
    MOTION: 'motion',
    PNM_VOTE: 'pnm_vote',
    PNM_DEPLEDGE: 'pnm_depledge'
  };

  function getDb() {
    return db;
  }

  function sessionByCodeRef(code) {
    return db && code ? db.ref('sessionByCode/' + code.toUpperCase().replace(/\s/g, '')) : null;
  }

  function sessionRef(sessionId) {
    return db && sessionId ? db.ref('sessions/' + sessionId) : null;
  }

  function sessionMetaRef(sessionId) {
    var r = sessionRef(sessionId);
    return r ? r.child('meta') : null;
  }

  function sessionPollOrderRef(sessionId) {
    var r = sessionRef(sessionId);
    return r ? r.child('pollOrder') : null;
  }

  function sessionCurrentPollIndexRef(sessionId) {
    var r = sessionRef(sessionId);
    return r ? r.child('currentPollIndex') : null;
  }

  function pollRef(sessionId, pollId) {
    var r = sessionRef(sessionId);
    return r && pollId ? r.child('polls').child(pollId) : null;
  }

  function votesRef(sessionId, pollId) {
    var p = pollRef(sessionId, pollId);
    return p ? p.child('votes') : null;
  }

  function hasVotedRef(sessionId, pollId) {
    var p = pollRef(sessionId, pollId);
    return p ? p.child('hasVoted') : null;
  }

  function aggregationRef(sessionId, pollId) {
    var p = pollRef(sessionId, pollId);
    return p ? p.child('aggregation') : null;
  }

  function connectedBrothersRef(sessionId) {
    var r = sessionRef(sessionId);
    return r ? r.child('connectedBrothers') : null;
  }

  /**
   * Roster of candidates parsed from an uploaded slide deck, stored once per
   * session (not per poll) so the photos are only written and downloaded once.
   * sessions/{sessionId}/roster/{index} = { number, name, photo, gpa, ... }
   */
  function rosterRef(sessionId) {
    var r = sessionRef(sessionId);
    return r ? r.child('roster') : null;
  }

  /**
   * Write a roster in small batches. Photo thumbnails make the full payload
   * ~1-2MB, which is fine in total but should not go up as one write.
   */
  function saveRoster(sessionId, candidates, onProgress) {
    var ref = rosterRef(sessionId);
    if (!ref) return Promise.reject(new Error('Invalid session'));
    var list = candidates || [];
    var BATCH = 8;
    var chain = Promise.resolve();
    var done = 0;

    for (var start = 0; start < list.length; start += BATCH) {
      (function(from) {
        chain = chain.then(function() {
          var updates = {};
          for (var i = from; i < Math.min(from + BATCH, list.length); i++) {
            updates[String(i)] = list[i];
          }
          return ref.update(updates).then(function() {
            done = Math.min(from + BATCH, list.length);
            if (onProgress) onProgress(done, list.length);
          });
        });
      })(start);
    }
    return chain;
  }

  function getRoster(sessionId) {
    var ref = rosterRef(sessionId);
    if (!ref) return Promise.resolve([]);
    return ref.once('value').then(function(snap) {
      var val = snap.val();
      if (!val) return [];
      // Firebase returns a sparse object or an array depending on the keys.
      if (Array.isArray(val)) return val.filter(Boolean);
      return Object.keys(val)
        .sort(function(a, b) { return Number(a) - Number(b); })
        .map(function(k) { return val[k]; });
    });
  }

  function getSessionIdByCode(code) {
    return new Promise(function(resolve, reject) {
      var ref = sessionByCodeRef(code);
      if (!ref) {
        resolve(null);
        return;
      }
      ref.once('value')
        .then(function(snap) {
          resolve(snap.val() || null);
        })
        .catch(reject);
    });
  }

  function getCurrentPoll(sessionId) {
    return new Promise(function(resolve, reject) {
      var idxRef = sessionCurrentPollIndexRef(sessionId);
      var orderRef = sessionPollOrderRef(sessionId);
      if (!idxRef || !orderRef) {
        resolve(null);
        return;
      }
      Promise.all([idxRef.once('value'), orderRef.once('value')])
        .then(function(results) {
          var idx = results[0].val();
          var order = results[1].val();
          if (typeof idx !== 'number' || !Array.isArray(order) || !order[idx]) {
            resolve(null);
            return;
          }
          var pollId = order[idx];
          return pollRef(sessionId, pollId).once('value').then(function(snap) {
            var p = snap.val();
            if (!p) {
              resolve(null);
              return;
            }
            resolve({
              pollId: pollId,
              name: p.name,
              type: p.type,
              candidates: p.candidates || [],
              threshold: p.threshold != null ? p.threshold : 75,
              minimumScore: p.minimumScore != null ? p.minimumScore : 0,
              status: p.status || 'open'
            });
          });
        })
        .then(function(r) {
          if (r !== undefined) resolve(r);
        })
        .catch(reject);
    });
  }

  function onCurrentPoll(sessionId, callback) {
    var orderRef = sessionPollOrderRef(sessionId);
    var idxRef = sessionCurrentPollIndexRef(sessionId);
    if (!orderRef || !idxRef) return function() {};

    var orderSnap, idxSnap;
    function update() {
      if (orderSnap == null || idxSnap == null) return;
      var order = orderSnap.val();
      var idx = idxSnap.val();
      if (!Array.isArray(order) || typeof idx !== 'number' || !order[idx]) {
        callback(null);
        return;
      }
      var pollId = order[idx];
      pollRef(sessionId, pollId).once('value').then(function(snap) {
        var p = snap.val();
        callback(p ? {
          pollId: pollId, name: p.name, type: p.type,
          candidates: p.candidates || [],
          threshold: p.threshold != null ? p.threshold : 75,
          minimumScore: p.minimumScore != null ? p.minimumScore : 0,
          status: p.status || 'open'
        } : null);
      });
    }
    var offOrder = orderRef.on('value', function(s) {
      orderSnap = s;
      update();
    });
    var offIdx = idxRef.on('value', function(s) {
      idxSnap = s;
      update();
    });
    return function() {
      offOrder();
      offIdx();
    };
  }

  function submitVote(sessionId, pollId, uid, vote) {
    var vRef = votesRef(sessionId, pollId);
    var hRef = hasVotedRef(sessionId, pollId);
    if (!vRef || !hRef) return Promise.reject(new Error('Invalid session or poll'));
    var payload = { vote: vote, votedAt: firebase.database.ServerValue.TIMESTAMP };
    var updates = {};
    updates['sessions/' + sessionId + '/polls/' + pollId + '/votes/' + uid] = payload;
    updates['sessions/' + sessionId + '/polls/' + pollId + '/hasVoted/' + uid] = true;
    return db.ref().update(updates);
  }

  function getMyVote(sessionId, pollId, uid) {
    var ref = votesRef(sessionId, pollId);
    if (!ref) return Promise.resolve(null);
    return ref.child(uid).once('value').then(function(s) {
      return s.val();
    });
  }

  function onHasVoted(sessionId, pollId, callback) {
    var ref = hasVotedRef(sessionId, pollId);
    if (!ref) return function() {};
    return ref.on('value', function(snap) {
      callback(snap.val() || {});
    });
  }

  function onAggregation(sessionId, pollId, callback) {
    var ref = aggregationRef(sessionId, pollId);
    if (!ref) return function() {};
    return ref.on('value', function(snap) {
      callback(snap.val() || {});
    });
  }

  function setConnected(sessionId, uid, connected) {
    var ref = connectedBrothersRef(sessionId);
    if (!ref) return Promise.resolve();
    if (connected) {
      return ref.child(uid).set(firebase.database.ServerValue.TIMESTAMP);
    } else {
      return ref.child(uid).remove();
    }
  }

  function onConnectedBrothers(sessionId, callback) {
    var ref = connectedBrothersRef(sessionId);
    if (!ref) return function() {};
    return ref.on('value', function(snap) {
      var val = snap.val() || {};
      callback(Object.keys(val).length, val);
    });
  }

  /**
   * Scorecard ballots are stored as { candidate: score }. Firebase forbids
   * . # $ [ ] / in keys, so a candidate like "Sam Rivera Jr." made the
   * write throw synchronously and left every phone stuck on "Submitting…".
   * Ballots are written under a safe key and decoded back to the real name
   * wherever they are read. A name with none of those characters is its own
   * key, so ballots stored before this change decode unchanged.
   */
  function ballotKey(name) {
    return String(name == null ? '' : name).replace(/[.#$\[\]\/]/g, '_');
  }

  function decodeBallot(ballot, candidates) {
    if (!ballot || typeof ballot !== 'object') return ballot;
    var byKey = {};
    (candidates || []).forEach(function(c) { byKey[ballotKey(c)] = c; });
    var out = {};
    Object.keys(ballot).forEach(function(k) {
      out[byKey[k] || k] = ballot[k];
    });
    return out;
  }

  /**
   * Returns a copy of a ranked aggregation whose candidateScores are keyed by
   * the real candidate name, for display and export. Works on both the new
   * safe-keyed shape (entries carry .name) and aggregations stored before
   * this change (keyed by plain names, which were already legal keys).
   */
  function decodeAggregation(agg, candidates) {
    if (!agg || typeof agg !== 'object') return agg || {};
    if (!agg.candidateScores && !agg.candidateOptions) return agg;
    var byKey = {};
    (candidates || []).forEach(function(c) { byKey[ballotKey(c)] = c; });
    function decodeMap(map) {
      var out = {};
      Object.keys(map).forEach(function(k) {
        var entry = map[k] || {};
        out[entry.name || byKey[k] || k] = entry;
      });
      return out;
    }
    var copy = {};
    Object.keys(agg).forEach(function(k) { copy[k] = agg[k]; });
    if (agg.candidateScores) copy.candidateScores = decodeMap(agg.candidateScores);
    if (agg.candidateOptions) copy.candidateOptions = decodeMap(agg.candidateOptions);
    return copy;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function(ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch];
    });
  }

  /**
   * Rows for a self-paced regular quiz result: one per candidate, with the
   * count for every option and a % Yes when the options include Yes and No.
   * Sorted by % Yes (desc) when that exists, otherwise in candidate order.
   */
  function candidateOptionRows(agg, candidates, options) {
    var decoded = decodeAggregation(agg, candidates);
    var co = (decoded && decoded.candidateOptions) || {};
    var opts = (options || []).slice();
    var optByKey = {};
    opts.forEach(function(o) { optByKey[ballotKey(o)] = o; });
    // Counts are keyed by ballotKey(option) (older totals by the option itself): read them by option.
    function countsByOption(raw) {
      var out = {};
      Object.keys(raw || {}).forEach(function(k) {
        var o = Object.prototype.hasOwnProperty.call(optByKey, k) ? optByKey[k] : k;
        out[o] = (out[o] || 0) + (Number(raw[k]) || 0);
      });
      return out;
    }
    Object.keys(co).forEach(function(name) {
      Object.keys(countsByOption(co[name].counts)).forEach(function(o) {
        if (opts.indexOf(o) === -1) opts.push(o);
      });
    });
    var lower = opts.map(function(o) { return String(o).toLowerCase(); });
    var yesIdx = lower.indexOf('yes'), noIdx = lower.indexOf('no');
    var hasYesNo = yesIdx !== -1 && noIdx !== -1;

    var order = (candidates || []).slice();
    Object.keys(co).forEach(function(n) { if (order.indexOf(n) === -1) order.push(n); });

    var rows = order.map(function(name, i) {
      var counts = countsByOption(co[name] && co[name].counts);
      var voters = 0;
      opts.forEach(function(o) { voters += counts[o] || 0; });
      var yesPct = null;
      if (hasYesNo) {
        var y = counts[opts[yesIdx]] || 0, n = counts[opts[noIdx]] || 0;
        yesPct = (y + n) ? Math.round(100 * y / (y + n)) : 0;
      }
      return { name: name, counts: counts, voters: voters, yesPct: yesPct, order: i };
    });
    if (hasYesNo) {
      rows.sort(function(a, b) { return (b.yesPct - a.yesPct) || (a.order - b.order); });
    }
    return { options: opts, hasYesNo: hasYesNo, rows: rows };
  }

  /** HTML table for candidateOptionRows(); tableClass picks the page's styling. */
  function candidateOptionTableHtml(agg, candidates, options, tableClass) {
    var data = candidateOptionRows(agg, candidates, options);
    var html = '<table class="' + (tableClass || 'leaderboard-table') + '"><thead><tr><th>#</th><th>Name</th>';
    data.options.forEach(function(o) { html += '<th>' + escapeHtml(o) + '</th>'; });
    if (data.hasYesNo) html += '<th>% Yes</th>';
    html += '</tr></thead><tbody>';
    data.rows.forEach(function(r, i) {
      html += '<tr><td>' + (i + 1) + '</td><td>' + escapeHtml(r.name) + '</td>';
      data.options.forEach(function(o) { html += '<td>' + (r.counts[o] || 0) + '</td>'; });
      if (data.hasYesNo) html += '<td><strong>' + r.yesPct + '%</strong></td>';
      html += '</tr>';
    });
    html += '</tbody></table>';
    return html;
  }

  /**
   * Compute aggregation from votes snapshot.
   * ranked / rush_prelim: vote is { candidateName: score }, sums scores per candidate.
   * regular: counts votes per option string.
   * rush_bid / motion / pnm_vote / pnm_depledge: counts yes/no/abstain.
   */
  function computeAggregation(pollType, votesObj, candidates) {
    var votes = votesObj || {};
    var uids = Object.keys(votes);

    if (pollType === POLL_TYPES.RANKED || pollType === POLL_TYPES.RUSH_PRELIM) {
      // This object is written straight into Firebase by closePoll(), so it
      // must be keyed by the storage-safe key (a name like "Sam Rivera Jr."
      // contains a "." and is an illegal key). The real name rides along in
      // each entry; decodeAggregation() restores name-keyed data for display.
      // dist counts how many ballots gave each score (scoreKey: 's2' ... 's-2'), so a
      // secret-ballot history can still show the spread after the ballots are deleted.
      var candidateScores = {};
      (candidates || []).forEach(function(c) {
        candidateScores[ballotKey(c)] = { name: c, total: 0, count: 0, dist: {} };
      });
      uids.forEach(function(uid) {
        var ballot = votes[uid].vote;
        if (typeof ballot === 'object' && ballot !== null) {
          Object.keys(ballot).forEach(function(rawKey) {
            var key = ballotKey(rawKey);
            if (!candidateScores[key]) candidateScores[key] = { name: rawKey, total: 0, count: 0, dist: {} };
            var score = Number(ballot[rawKey]) || 0;
            if (!isFinite(score)) score = 0;
            candidateScores[key].total += score;
            candidateScores[key].count++;
            // Only a real scorecard step gets a spread key: 's1.5' would be an illegal Firebase key
            // and would stop the poll from closing (ballots are not validated by the rules).
            if (SCORE_STEPS.indexOf(score) !== -1) {
              var sk = scoreKey(score);
              candidateScores[key].dist[sk] = (candidateScores[key].dist[sk] || 0) + 1;
            }
          });
        }
      });
      return { candidateScores: candidateScores, totalVoters: uids.length };
    }

    if (pollType === POLL_TYPES.REGULAR) {
      // Plain regular poll: each vote is one option string.
      // Self-paced quiz over a slide deck: each vote is { candidateKey: option },
      // aggregated per candidate under candidateOptions (safe keys, real name
      // inside each entry, same convention as candidateScores).
      var optionCounts = {};
      var candidateOptions = null;
      (candidates || []).forEach(function(c) {
        if (!candidateOptions) candidateOptions = {};
        candidateOptions[ballotKey(c)] = { name: c, counts: {} };
      });
      uids.forEach(function(uid) {
        var v = votes[uid].vote;
        if (typeof v === 'string') {
          // Keyed by ballotKey: closePoll() writes this object into Firebase, and an
          // election choice like "Sam Rivera Jr." is not a legal key. Yes, No and
          // the other plain options are their own key, so nothing else changes.
          var ok = ballotKey(v);
          optionCounts[ok] = (optionCounts[ok] || 0) + 1;
        } else if (v && typeof v === 'object') {
          if (!candidateOptions) candidateOptions = {};
          Object.keys(v).forEach(function(rawKey) {
            var key = ballotKey(rawKey);
            if (!candidateOptions[key]) candidateOptions[key] = { name: rawKey, counts: {} };
            // Keyed by ballotKey too: a custom option like "N/A" is not a legal Firebase key.
            var choice = ballotKey(String(v[rawKey]));
            candidateOptions[key].counts[choice] = (candidateOptions[key].counts[choice] || 0) + 1;
          });
        }
      });
      var regularAgg = { optionCounts: optionCounts, totalVoters: uids.length };
      if (candidateOptions) regularAgg.candidateOptions = candidateOptions;
      return regularAgg;
    }

    // yes/no/abstain vote types
    var yes = 0, no = 0, abstain = 0;
    uids.forEach(function(uid) {
      var v = votes[uid].vote;
      if (v === 'yes') yes++;
      else if (v === 'no') no++;
      else if (v === 'abstain') abstain++;
    });

    if (pollType === POLL_TYPES.PNM_DEPLEDGE) {
      return { yes: yes, no: no, abstain: 0 };
    }

    return { yes: yes, no: no, abstain: abstain };
  }

  // ── Elections ──
  // An election session (Standards → Election) holds one 'regular' poll per position, with
  // election: true and that position's names as its options. Abstain is the last option when
  // the Standards Chair keeps it on.

  var ABSTAIN = 'Abstain';
  var SLATE_NAME_MAX = 80;
  var SLATE_CHOICES_MAX = 20;

  function cleanSlateText(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, SLATE_NAME_MAX);
  }

  /**
   * The ballot list as typed: one position per line, "Regent vote: Alex Smith, Jordan Lee".
   * Names are split by commas or semicolons, repeats and blank names dropped, and a typed
   * "Abstain" is left out because withAbstain adds it at the end.
   * Returns { positions: [{ name, options }], errors: ['Line 2: ...'] }.
   */
  function parseSlate(text, withAbstain) {
    var positions = [], errors = [];
    String(text == null ? '' : text).split(/\r?\n/).forEach(function (line, i) {
      line = line.trim();
      if (!line) return;
      var at = line.indexOf(':');
      if (at < 1) {
        errors.push('Line ' + (i + 1) + ': put a colon after the position, like "Regent vote: Alex Smith, Jordan Lee".');
        return;
      }
      var name = cleanSlateText(line.slice(0, at));
      var seen = {}, names = [];
      line.slice(at + 1).split(/[,;]/).forEach(function (n) {
        n = cleanSlateText(n);
        var k = n.toLowerCase();
        if (!n || k === ABSTAIN.toLowerCase() || seen[k]) return;
        seen[k] = true;
        names.push(n);
      });
      if (!names.length) {
        errors.push('Line ' + (i + 1) + ': no names after "' + name + ':".');
        return;
      }
      if (names.length > SLATE_CHOICES_MAX) {
        errors.push('Line ' + (i + 1) + ': at most ' + SLATE_CHOICES_MAX + ' names per position.');
        return;
      }
      positions.push({ name: name, options: withAbstain ? names.concat([ABSTAIN]) : names });
    });
    return { positions: positions, errors: errors };
  }

  /**
   * An election poll's count. Bylaws, Article III Section 2: an officer is elected by an
   * absolute majority secret vote of the members present, so a name needs MORE than half of
   * all ballots cast, Abstain ballots included. If nobody has that, the chapter holds a runoff.
   * Returns { rows: [{ name, votes, pct, abstain }], cast, needed, winner (name or null) },
   * rows sorted by votes, Abstain last.
   */
  function electionTally(options, agg) {
    var oc = (agg && agg.optionCounts) || {};
    var left = {};
    Object.keys(oc).forEach(function (k) { left[k] = Number(oc[k]) || 0; });
    var rows = [];
    (options || []).forEach(function (o) {
      var k = ballotKey(o);
      rows.push({ name: o, votes: left[k] || 0, abstain: o === ABSTAIN });
      delete left[k];
    });
    // A ballot for a name no longer on the list still counts toward the total.
    Object.keys(left).forEach(function (k) { rows.push({ name: k, votes: left[k], abstain: false }); });
    var cast = rows.reduce(function (t, r) { return t + r.votes; }, 0);
    rows.forEach(function (r) { r.pct = cast ? Math.round(100 * r.votes / cast) : 0; });
    rows.sort(function (a, b) {
      if (a.abstain !== b.abstain) return a.abstain ? 1 : -1;
      return b.votes - a.votes;
    });
    var needed = Math.floor(cast / 2) + 1;
    var winner = null;
    rows.forEach(function (r) { if (!r.abstain && cast > 0 && r.votes >= needed) winner = r.name; });
    return { rows: rows, cast: cast, needed: needed, winner: winner };
  }

  /** Who goes on a runoff: the top two names, plus anyone tied with second place. */
  function runoffChoices(tally) {
    var names = (tally && tally.rows || []).filter(function (r) { return !r.abstain; });
    if (names.length <= 2) return names.map(function (r) { return r.name; });
    var cut = names[1].votes;
    return names.filter(function (r, i) { return i < 2 || r.votes === cut; }).map(function (r) { return r.name; });
  }

  // ── Secret ballot ──
  // Every vote is a secret ballot: the portal keeps totals, never who voted what. Each ballot is
  // deleted when the session ends; history keeps the poll's totals (aggregation) and its ballot
  // count. These read a saved poll's results from its totals alone.

  var SCORE_STEPS = [2, 1, 0, -1, -2];

  /** Key for one scorecard score in a ranked aggregation's dist ('s2' ... 's-2'). */
  function scoreKey(n) {
    return 's' + (Number(n) || 0);
  }

  function hasOwn(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  /**
   * A saved poll's totals. History saved before the secret ballot still has per-voter records
   * (p.voters); they are only counted here, never shown.
   */
  function savedTotals(p) {
    var voters = (p && p.voters) || {};
    if (Object.keys(voters).length) return computeAggregation(p.type, voters, p.candidates);
    return (p && p.aggregation) || {};
  }

  /** How many ballots a poll got (live votes, a saved count, or from its totals). */
  function ballotCount(p, agg) {
    if (p && typeof p.ballots === 'number') return p.ballots;
    var n = Object.keys((p && (p.voters || p.votes)) || {}).length;
    if (n) return n;
    agg = agg || {};
    if (typeof agg.totalVoters === 'number') return agg.totalVoters;
    var oc = agg.optionCounts;
    if (oc) return Object.keys(oc).reduce(function (t, k) { return t + (Number(oc[k]) || 0); }, 0);
    return (Number(agg.yes) || 0) + (Number(agg.no) || 0) + (Number(agg.abstain) || 0);
  }

  /**
   * Each option's share of the ballots, in the poll's option order, then any other choice:
   * { total, rows: [{ option, votes, pct }] }. Counts may be keyed by ballotKey(option).
   */
  function optionShares(counts, options) {
    counts = counts || {};
    var byKey = {}, merged = {}, order = [];
    (options || []).forEach(function (o) {
      byKey[ballotKey(o)] = o;
      if (!hasOwn(merged, o)) { merged[o] = 0; order.push(o); }
    });
    Object.keys(counts).forEach(function (k) {
      var name = hasOwn(byKey, k) ? byKey[k] : k;
      if (!hasOwn(merged, name)) { merged[name] = 0; order.push(name); }
      merged[name] += Number(counts[k]) || 0;
    });
    var total = order.reduce(function (t, o) { return t + merged[o]; }, 0);
    return {
      total: total,
      rows: order.map(function (o) {
        return { option: o, votes: merged[o], pct: total ? Math.round(100 * merged[o] / total) : 0 };
      })
    };
  }

  /**
   * One candidate's result in a saved poll, from its totals only:
   *   scorecard (ranked / rush_prelim): { kind: 'score', total, count, avg, dist: { '2': n, ..., '-2': n } | null }
   *   any other poll:                   { kind: 'options', counts: { option: n }, options: [...] }
   * Works for a poll about one candidate and for a self-paced quiz with every candidate in one poll.
   */
  function candidateTotals(p, agg, name) {
    p = p || {};
    agg = agg || {};
    if (p.type === POLL_TYPES.RANKED || p.type === POLL_TYPES.RUSH_PRELIM) {
      var cs = (decodeAggregation(agg, p.candidates).candidateScores || {})[name] || {};
      var count = Number(cs.count) || 0, total = Number(cs.total) || 0, dist = null;
      if (cs.dist) {
        dist = {};
        SCORE_STEPS.forEach(function (s) { dist[String(s)] = Number(cs.dist[scoreKey(s)]) || 0; });
      }
      return { kind: 'score', total: total, count: count, avg: count ? total / count : 0, dist: dist };
    }
    // A poll with a candidate list carries candidateOptions even when its ballots were plain
    // options (counted in optionCounts), so take whichever one actually holds this candidate's votes.
    var co = agg.candidateOptions ? (decodeAggregation(agg, p.candidates).candidateOptions || {})[name] : null;
    var coCounts = (co && co.counts) || {}, oc = agg.optionCounts || {};
    var counts;
    if (Object.keys(coCounts).length) {
      counts = coCounts;
    } else if (Object.keys(oc).length || agg.candidateOptions || agg.optionCounts) {
      counts = oc;
    } else {
      counts = {};
      ['yes', 'no', 'abstain'].forEach(function (k) { if (Number(agg[k])) counts[k] = Number(agg[k]); });
    }
    var sh = optionShares(counts, p.options);
    var named = {};
    sh.rows.forEach(function (r) { named[r.option] = r.votes; });
    return { kind: 'options', counts: named, options: sh.rows.map(function (r) { return r.option; }) };
  }

  /**
   * Is this a yes or no vote? words: its choices, and whatever got votes. With Yes and No it is; with one of them alone
   * only when nothing but Abstain stands beside it (saved totals leave out what nobody picked, so a unanimous vote has just
   * the Yes). Yes and Not yet is not one.
   */
  function isYesNo(words) {
    var l = words.map(function (w) { return String(w).toLowerCase(); }), yes = l.indexOf('yes') !== -1, no = l.indexOf('no') !== -1;
    return (yes && no) || ((yes || no) && l.every(function (w) { return w === 'yes' || w === 'no' || w === 'abstain'; }));
  }

  /**
   * A saved poll of that session with the choices people had. A vote typed by hand keeps none itself, and neither do the
   * decks before September 2026, but the session does. Without them nobody can tell that No was a choice nobody picked.
   */
  function withChoices(poll, session) {
    var all = (session || {}).voteOptions;
    if (poll.type !== POLL_TYPES.REGULAR || poll.options || !all) return poll;
    var out = {};
    Object.keys(poll).forEach(function (k) { out[k] = poll[k]; });
    out.options = all;
    return out;
  }

  global.PortalDb = {
    isYesNo: isYesNo,
    withChoices: withChoices,
    SCORE_STEPS: SCORE_STEPS,
    scoreKey: scoreKey,
    savedTotals: savedTotals,
    ballotCount: ballotCount,
    optionShares: optionShares,
    candidateTotals: candidateTotals,
    ABSTAIN: ABSTAIN,
    parseSlate: parseSlate,
    electionTally: electionTally,
    runoffChoices: runoffChoices,
    POLL_TYPES: POLL_TYPES,
    getDb: getDb,
    sessionByCodeRef: sessionByCodeRef,
    sessionRef: sessionRef,
    sessionMetaRef: sessionMetaRef,
    sessionPollOrderRef: sessionPollOrderRef,
    sessionCurrentPollIndexRef: sessionCurrentPollIndexRef,
    pollRef: pollRef,
    votesRef: votesRef,
    hasVotedRef: hasVotedRef,
    aggregationRef: aggregationRef,
    connectedBrothersRef: connectedBrothersRef,
    rosterRef: rosterRef,
    saveRoster: saveRoster,
    getRoster: getRoster,
    getSessionIdByCode: getSessionIdByCode,
    getCurrentPoll: getCurrentPoll,
    onCurrentPoll: onCurrentPoll,
    submitVote: submitVote,
    getMyVote: getMyVote,
    onHasVoted: onHasVoted,
    onAggregation: onAggregation,
    setConnected: setConnected,
    onConnectedBrothers: onConnectedBrothers,
    ballotKey: ballotKey,
    decodeBallot: decodeBallot,
    decodeAggregation: decodeAggregation,
    candidateOptionRows: candidateOptionRows,
    candidateOptionTableHtml: candidateOptionTableHtml,
    computeAggregation: computeAggregation
  };
})(typeof window !== 'undefined' ? window : this);
