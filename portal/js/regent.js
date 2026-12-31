/**
 * Regent display board: current poll name, real-time list of brothers who have NOT voted,
 * X/Y counter, "Poll complete" banner.
 * Uses a generation counter to prevent async races when polls change rapidly.
 */
(function(global) {
  'use strict';

  var currentPollId = null;
  var currentPoll = null;         // what is on the board: { name, type, rosterIndex, status }
  var currentPollType = null;
  var currentPollWaiting = false; // upcoming or closed: the board shows the waiting card, not the live tally
  var roster = [];
  var unsubPollStatus = null;
  var unsubHasVoted = null;
  var unsubConnected = null;
  var idxRef = null;
  var pollOrderRef = null;
  var idxCb = null;
  var orderCb = null;
  var updateGeneration = 0;
  var userNames = {};

  // Names and other text go into the board's markup as text, never as HTML
  var esc = PortalDb.esc;

  function loadUserNames(uids, cb) {
    if (!firebase.database) return cb();
    var db = firebase.database();
    var loaded = 0;
    uids.forEach(function(uid) {
      if (userNames[uid]) {
        if (++loaded === uids.length) cb();
        return;
      }
      db.ref('users/' + uid).child('name').once('value', function(s) {
        userNames[uid] = s.val() || uid;
        if (++loaded === uids.length) cb();
      });
    });
    if (uids.length === 0) cb();
  }

  function showLiveBoard() {
    var w = document.getElementById('regent-waiting-open');
    var l = document.getElementById('regent-live-board');
    if (w) w.classList.add('hidden');
    if (l) l.classList.remove('hidden');
  }

  /** The board between votes: a poll that has not opened yet, or (closed) the poll the room just voted on, which stays
   *  the current one until Standards moves on (an election waits there for its runoff). */
  function showWaitingForOpen(closed) {
    var w = document.getElementById('regent-waiting-open');
    var l = document.getElementById('regent-live-board');
    var title = document.getElementById('regent-waiting-title');
    var note = document.getElementById('regent-waiting-note');
    if (title) title.textContent = closed ? 'Voting is closed' : 'Poll hasn\'t opened yet';
    if (note) note.textContent = closed ? 'Waiting for Standards to move on...' : 'Waiting for Standards to open this poll...';
    if (w) w.classList.remove('hidden');
    if (l) l.classList.add('hidden');
  }

  var drawing = 0;   // counts the drawings: one that waited for names must not end up over a newer one
  function renderBoard(connectedUids, hasVotedMap, connMap) {
    var mine = ++drawing;
    showLiveBoard();
    connMap = connMap || {};
    function offline(uid) { var v = connMap[uid]; return v && typeof v === 'object' && v.online === false; }
    var votedCount = Object.keys(hasVotedMap || {}).length;
    var total = (connectedUids || []).length;
    var notVoted = (connectedUids || []).filter(function(uid) {
      return !(hasVotedMap || {})[uid];
    });
    loadUserNames(notVoted, function() {
      if (mine !== drawing) return;
      var listEl = document.getElementById('regent-not-voted');
      var counterEl = document.getElementById('regent-counter');
      var bannerEl = document.getElementById('regent-banner-complete');
      var headingEl = document.getElementById('regent-not-voted-heading');
      if (counterEl) counterEl.textContent = votedCount + ' / ' + total;
      if (headingEl) headingEl.textContent = notVoted.length > 0 ? 'Still need to vote (' + notVoted.length + ')' : '';
      if (listEl) {
        listEl.innerHTML = notVoted.map(function(uid) {
          return '<li><span class="nv-name">' + esc(userNames[uid] || uid) + '</span>' + (offline(uid) ? ' <span class="nv-off">offline</span>' : '') + '</li>';
        }).join('');
      }
      if (bannerEl) {
        bannerEl.classList.toggle('hidden', total === 0 || votedCount < total);
      }
    });
  }

  /**
   * Projector view of the candidate whose poll is currently up. Uses the poll's
   * rosterIndex when Standards paces one candidate per poll; a self-paced quiz
   * covers everyone at once, so there is no single candidate to show.
   */
  function renderRegentCandidate(poll) {
    var el = document.getElementById('regent-candidate');
    if (!el) return;

    var cand = null;
    if (poll && typeof poll.rosterIndex === 'number') cand = roster[poll.rosterIndex];

    if (!cand) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }

    el.innerHTML = '';

    if (cand.photo) {
      var img = document.createElement('img');
      img.src = cand.photo;
      img.alt = cand.name || '';
      el.appendChild(img);
    }

    var info = document.createElement('div');
    info.className = 'rc-info';

    var st = cand.stats;
    var facts = st ? [
      ['Events', st.eventsAttended != null ? st.eventsAttended + (st.eventsTotal != null ? ' / ' + st.eventsTotal : '') : ''],
      ['Service', st.serviceHours != null ? st.serviceHours + ' h' + (st.serviceEvents != null ? ' · ' + st.serviceEvents + ' events' : '') : ''],
      ['Coffee chats', st.chatsActive != null ? st.chatsActive + ' active' + (st.chatsAlum != null ? ' · ' + st.chatsAlum + ' alum' : '') : ''],
      ['Test', st.testPct != null ? st.testPct + '%' : ''],
      ['', cand.pnmOfWeek ? 'PNM of the Week' : '']
    ].filter(function(f) { return f[1]; }) : [
      ['GPA', cand.gpa],
      ['Major', cand.major],
      ['Class', cand.classStanding],
      ['Heard via', cand.heardVia]
    ].filter(function(f) { return f[1]; });

    facts.forEach(function(f) {
      var row = document.createElement('div');
      row.className = 'rc-row';
      var l = document.createElement('span');
      l.className = 'rc-label';
      l.textContent = f[0];
      var v = document.createElement('span');
      v.className = 'rc-value';
      v.textContent = f[1];
      row.appendChild(l);
      row.appendChild(v);
      info.appendChild(row);
    });

    if (cand.events && cand.events.length) {
      var ev = document.createElement('div');
      ev.className = 'rc-events';
      cand.events.forEach(function(e) {
        var chip = document.createElement('span');
        chip.className = 'rc-chip' + (e.attended ? ' rc-yes' : '');
        chip.textContent = e.label;
        ev.appendChild(chip);
      });
      info.appendChild(ev);
    }

    el.appendChild(info);
    el.classList.remove('hidden');
  }

  function clearBoard() {
    var listEl = document.getElementById('regent-not-voted');
    var counterEl = document.getElementById('regent-counter');
    var bannerEl = document.getElementById('regent-banner-complete');
    if (counterEl) counterEl.textContent = '';
    if (listEl) listEl.innerHTML = '';
    if (bannerEl) bannerEl.classList.add('hidden');
  }

  function listenToHasVoted(sid) {
    if (unsubHasVoted) unsubHasVoted();
    var hasVotedRef = PortalDb.hasVotedRef(sid, currentPollId);
    if (!hasVotedRef) { unsubHasVoted = null; return; }
    var cb = hasVotedRef.on('value', function(snap) {
      var voted = snap.val() || {};
      var connectedRef = PortalDb.connectedBrothersRef(sid);
      if (!connectedRef) return renderBoard([], voted);
      connectedRef.once('value', function(cSnap) {
        var conn = cSnap.val() || {};
        renderBoard(Object.keys(conn), voted, conn);
      });
    });
    unsubHasVoted = function() { hasVotedRef.off('value', cb); };
  }

  function renderClosedVoteBoard() {
    var listEl = document.getElementById('regent-not-voted');
    var counterEl = document.getElementById('regent-counter');
    var bannerEl = document.getElementById('regent-banner-complete');
    if (counterEl) counterEl.textContent = '';
    if (listEl) listEl.innerHTML = '<li class="nv-note">Closed vote, details hidden</li>';
    if (bannerEl) bannerEl.classList.add('hidden');
  }

  var metaStatusRef = null;
  var metaStatusCb = null;

  function listenForSessionEnd(sid) {
    if (metaStatusRef && metaStatusCb) metaStatusRef.off('value', metaStatusCb);
    metaStatusRef = firebase.database().ref('sessions/' + sid + '/meta/status');
    metaStatusCb = metaStatusRef.on('value', function(snap) {
      if (snap.val() === 'ended') {
        var board = document.getElementById('regent-board');
        var ended = document.getElementById('regent-session-ended');
        if (board) board.classList.add('hidden');
        if (ended) ended.classList.remove('hidden');
        stopListening();
      }
    });
  }

  function stopPollStatus() {
    if (unsubPollStatus) { unsubPollStatus(); unsubPollStatus = null; }
  }

  /** Everything about the polls: before a session is opened, and when it has ended. */
  function stopListening() {
    updateGeneration++;   // answers still on their way are for nothing now
    if (idxRef && idxCb) idxRef.off('value', idxCb);
    if (pollOrderRef && orderCb) pollOrderRef.off('value', orderCb);
    stopPollStatus();
    if (unsubHasVoted) { unsubHasVoted(); unsubHasVoted = null; }
  }

  function startListening(sid) {
    stopListening();
    listenForSessionEnd(sid);

    pollOrderRef = PortalDb.sessionPollOrderRef(sid);
    idxRef = PortalDb.sessionCurrentPollIndexRef(sid);
    if (!pollOrderRef || !idxRef) return;

    function updateCurrentPoll() {
      var gen = ++updateGeneration;

      Promise.all([idxRef.once('value'), pollOrderRef.once('value')]).then(function(results) {
        if (gen !== updateGeneration) return; // stale callback

        var idx = results[0].val();
        var order = results[1].val();
        stopPollStatus();
        if (typeof idx !== 'number' || !Array.isArray(order) || !order[idx]) {
          document.getElementById('regent-poll-name').textContent = '—';
          document.getElementById('regent-type-label').textContent = '';
          if (unsubHasVoted) { unsubHasVoted(); unsubHasVoted = null; }
          currentPollId = null;
          currentPoll = null;
          currentPollType = null;
          currentPollWaiting = false;
          clearBoard();
          return;
        }

        currentPollId = order[idx];
        currentPoll = null;   // not known yet: until then nothing is drawn about who has voted
        // Only what the board draws: name, type and rosterIndex once (they never change), and the status live. The whole
        // poll holds everybody's ballots, and none of those may reach the computer at the projector.
        var pollRef = PortalDb.pollRef(sid, currentPollId);
        Promise.all(['name', 'type', 'rosterIndex'].map(function(f) {
          return pollRef.child(f).once('value').then(function(s) { return s.val(); });
        })).then(function(vals) {
          if (gen !== updateGeneration) return;
          var statusRef = pollRef.child('status');
          var statusCb = statusRef.on('value', function(snap) {
            if (gen !== updateGeneration) return;
            var found = vals[0] !== null || vals[1] !== null;
            showPoll(found ? { name: vals[0], type: vals[1], rosterIndex: vals[2], status: snap.val() } : null);
          });
          unsubPollStatus = function() { statusRef.off('value', statusCb); };
        });
      });
    }

    function showPoll(p) {
      currentPoll = p;
      document.getElementById('regent-poll-name').textContent = (p && p.name) || '—';
      currentPollType = (p && p.type) || '';
      renderRegentCandidate(p);

      var headingEl = document.getElementById('regent-heading');
      currentPollWaiting = !!(p && p.status !== 'open');
      if (currentPollWaiting) {
        var closed = p.status === 'closed';
        if (headingEl) headingEl.textContent = closed ? 'Current poll' : 'Next poll';
        if (unsubHasVoted) { unsubHasVoted(); unsubHasVoted = null; }
        showWaitingForOpen(closed);
        return;
      }
      if (headingEl) headingEl.textContent = 'Current poll';

      if (currentPollType === 'pnm_depledge') {
        if (unsubHasVoted) { unsubHasVoted(); unsubHasVoted = null; }
        showLiveBoard();
        renderClosedVoteBoard();
        return;
      }

      listenToHasVoted(sid);
    }

    idxCb = idxRef.on('value', updateCurrentPoll);
    orderCb = pollOrderRef.on('value', updateCurrentPoll);
    updateCurrentPoll();

    if (unsubConnected) unsubConnected();
    unsubConnected = PortalDb.onConnectedBrothers(sid, function() {
      if (!currentPoll || currentPollType === 'pnm_depledge') return;
      // A phone locking or joining must not swap the waiting card for the live tally
      if (currentPollWaiting) return;
      if (currentPollId && PortalDb.hasVotedRef(sid, currentPollId)) {
        PortalDb.hasVotedRef(sid, currentPollId).once('value', function(snap) {
          var voted = snap.val() || {};
          PortalDb.connectedBrothersRef(sid).once('value', function(cSnap) {
            if (!currentPoll || currentPollWaiting || currentPollType === 'pnm_depledge') return;
            var conn = cSnap.val() || {};
            renderBoard(Object.keys(conn), voted, conn);
          });
        });
      }
    });
  }

  function init() {
    PortalAuth.requireRegent().then(function(profile) {
      if (!profile) return;
      PortalAuth.initNav(profile);

      var board = document.getElementById('regent-board');
      var joinBox = document.getElementById('regent-join');
      var hash = (window.location.hash || '').replace(/^#/, '');

      function connectToSession(sid) {
        if (board) board.classList.remove('hidden');
        if (joinBox) joinBox.classList.add('hidden');

        // Candidate photos live on the session roster; load once up front.
        PortalDb.getRoster(sid).then(function(list) {
          roster = list || [];
          if (currentPoll) renderRegentCandidate(currentPoll);   // it can arrive after the poll is on the board
        }).catch(function() {
          roster = [];
        });

        startListening(sid);
      }

      if (hash) {
        connectToSession(hash);
      }

      var joinBtn = document.getElementById('btn-regent-join');
      var codeInput = document.getElementById('regent-code');
      var joinErr = document.getElementById('regent-join-error');

      function joinByCode() {
        var code = (codeInput.value || '').toUpperCase().replace(/\s/g, '');
        if (!code) { joinErr.textContent = 'Enter a code.'; joinErr.classList.remove('hidden'); return; }
        joinErr.classList.add('hidden');
        firebase.database().ref('sessionByCode/' + code).once('value').then(function(snap) {
          var sid = snap.val();
          if (!sid) { joinErr.textContent = 'No session found for "' + code + '".'; joinErr.classList.remove('hidden'); return; }
          window.location.hash = sid;
          connectToSession(sid);
        }).catch(function(err) {
          joinErr.textContent = 'Error: ' + err.message; joinErr.classList.remove('hidden');
        });
      }

      if (joinBtn) joinBtn.addEventListener('click', joinByCode);
      if (codeInput) codeInput.addEventListener('keydown', function(e) { if (e.key === 'Enter') joinByCode(); });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
