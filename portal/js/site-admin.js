/**
 * Website settings (admin only). The text on this page is saved under "site/rush" and the
 * pictures under "site/rushPictures" in the Realtime Database, both readable by anyone, which
 * the public rush page reads with plain HTTPS requests. Pictures are small JPEG data URLs in
 * the database because the project stays on the free Spark plan (no Cloud Storage). The rush
 * page downloads the pictures only while rush is open; a closed page reads about 1 KB.
 *
 * If nothing has ever been saved here, the public page keeps using js/rush-config.js.
 *
 * Chapter numbers (site/stats) are not typed here: the card shows what is public and Update now recounts them
 * (PortalOps.updateSiteNumbers).
 */
(function (global) {
  'use strict';

  var db = firebase.database();
  var TEXT_KEY = 'rush';           // site/rush: text only, about 1 KB
  var PICS_KEY = 'rushPictures';   // site/rushPictures: { hero, events: { "0": ..., "9": ... } }
  var MAX_IMAGE_CHARS = 80000;    // about 60 KB of JPEG; the database rule allows 100000
  var MAX_SIDE = 800;             // posters are shown at most ~600px wide
  var MAX_EVENTS = 10;            // the database rules accept cards 0 to 9
  // Pictures are only ever shown if they are real JPEG data URLs (the rule checks the same).
  var JPEG_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+\/]+=*$/;
  // Links: https only, nothing that could break out of an attribute.
  var HTTPS_RE = /^https:\/\/[^\s"'<>]+$/;
  // The semester of the next rush, worked out from the date. The public pages use the same (js/rush-config.js).
  var NEXT = global.RUSH_DATES.next();

  var FIELDS = ['f-open', 'f-closed', 'f-title', 'f-next', 'f-subtitle', 'f-cta', 'f-groupme', 'f-interest', 'f-hero-alt'];

  var state = blank();
  var waiting = 'Still loading what is saved. Wait a moment.';   // why nothing can be saved: '' once the saved content is in
  var dirty = false;
  var openTitle = '';   // the title of the rush that is saved as open, else ''
  var moved = null;     // { from, to }: what onClosed did to the next semester, until it is saved

  function blank() {
    var cfg = global.RUSH_CONFIG || {};
    return {
      isOpen: !!cfg.isOpen,
      nextSemester: cfg.nextSemester || '',
      rushTitle: cfg.rushTitle || '',
      subtitle: 'Come find out what Theta Tau is about. Every event is open unless it says invite only.',
      ctaLine: cfg.ctaLine || '',
      rushLinkUrl: cfg.rushLinkUrl || '',
      interestFormUrl: cfg.interestFormUrl || '',
      heroImage: '',
      heroAlt: '',
      events: []
    };
  }

  function $(id) { return document.getElementById(id); }

  /** Escape text for HTML, quotes included, so it is safe inside attribute values too. */
  var esc = global.OpsCore.esc;

  /** Put a saved picture into a box, only if it is a real JPEG data URL. */
  function showPicture(box, src) {
    if (!box || !src || !JPEG_RE.test(src)) return false;
    var img = document.createElement('img');
    img.alt = '';
    img.src = src;
    box.insertBefore(img, box.firstChild);
    return true;
  }

  function say(msg, kind) {
    var el = $('site-status');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'site-status' + (kind ? ' ' + kind : '');
  }

  function markDirty() {
    dirty = true;
    var b = $('btn-save');
    if (b) b.textContent = 'Save changes';
  }

  /** Off until the saved content is in: a save before that would write empty boxes over it, and it would replace what was typed. */
  function lock(on) { FIELDS.concat(['f-hero', 'btn-add-event', 'btn-save', 'btn-clear']).forEach(function (id) { $(id).disabled = on; }); }

  // ------------------------------------------------------------ pictures

  /** Shrink any picture to a JPEG data URL small enough for the database. */
  function compress(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var quality = 0.82;
        var out = '';
        for (var attempt = 0; attempt < 8; attempt++) {
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * scale));
          c.height = Math.max(1, Math.round(img.naturalHeight * scale));
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', quality);
          if (out.length <= MAX_IMAGE_CHARS) break;
          if (quality > 0.6) quality -= 0.1; else scale *= 0.85;
        }
        if (out.length > MAX_IMAGE_CHARS) reject(new Error('That picture is too detailed to shrink enough. Try a smaller one.'));
        else resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That file is not a picture the browser can read.')); };
      img.src = url;
    });
  }

  // ------------------------------------------------------------ render

  function render() {
    $('f-open').checked = state.isOpen === true;
    $('f-closed').checked = state.isOpen !== true;
    $('f-title').value = state.rushTitle || '';
    $('f-next').value = state.nextSemester || '';
    $('f-subtitle').value = state.subtitle || '';
    $('f-cta').value = state.ctaLine || '';
    $('f-groupme').value = state.rushLinkUrl || '';
    $('f-interest').value = state.interestFormUrl || '';
    $('f-hero-alt').value = state.heroAlt || '';

    var hero = $('hero-preview');
    hero.textContent = '';
    if (showPicture(hero, state.heroImage)) {
      $('btn-hero-remove').classList.remove('hidden');
    } else {
      hero.appendChild(noImg('No poster saved.'));
      $('btn-hero-remove').classList.add('hidden');
    }

    var list = $('event-list');
    if (!state.events.length) {
      list.textContent = '';
      list.appendChild(noImg('No event cards saved. While rush is open without a poster and cards, the page says that the full schedule is coming soon.', 'p'));
    } else {
      list.innerHTML = state.events.map(function (ev, i) {
        return '' +
          '<div class="site-event" data-i="' + i + '">' +
            '<div class="site-event-img">' +
              (ev.image && JPEG_RE.test(ev.image) ? '' : '<span class="site-noimg">No picture</span>') +
              '<label class="site-file"><input type="file" accept="image/*" data-act="image" data-i="' + i + '"><span>Choose picture</span></label>' +
            '</div>' +
            '<div class="site-event-fields">' +
              '<label>Title<input type="text" maxlength="80" value="' + esc(ev.title) + '" data-field="title" data-i="' + i + '" placeholder="Info Night"></label>' +
              '<label>Date, place, time, dress code<input type="text" maxlength="160" value="' + esc(ev.detail) + '" data-field="detail" data-i="' + i + '" placeholder="Sept 1 · Amoco Hall · 7:30 PM"></label>' +
              '<label class="site-check"><input type="checkbox" data-field="inviteOnly" data-i="' + i + '"' + (ev.inviteOnly ? ' checked' : '') + '> Invite only</label>' +
              '<div class="site-event-actions">' +
                '<button type="button" data-act="up" data-i="' + i + '"' + (i === 0 ? ' disabled' : '') + '>Move up</button>' +
                '<button type="button" data-act="down" data-i="' + i + '"' + (i === state.events.length - 1 ? ' disabled' : '') + '>Move down</button>' +
                '<button type="button" class="danger" data-act="remove" data-i="' + i + '">Remove</button>' +
              '</div>' +
            '</div>' +
          '</div>';
      }).join('');
      // Pictures go in as properties after the JPEG check, never as HTML.
      state.events.forEach(function (ev, i) {
        var box = list.querySelector('.site-event[data-i="' + i + '"] .site-event-img');
        showPicture(box, ev.image);
      });
    }
    $('add-limit').textContent = state.events.length >= MAX_EVENTS ? 'The page holds at most ' + MAX_EVENTS + ' cards.' : '';
    $('btn-add-event').disabled = state.events.length >= MAX_EVENTS;
    $('event-count').textContent = state.events.length ? '(' + state.events.length + ')' : '';
    showPictureSize();
  }

  function noImg(text, tag) {
    var n = document.createElement(tag || 'span');
    n.className = 'site-noimg';
    n.textContent = text;
    return n;
  }

  /** What every visit downloads while rush is open (base64 text, so characters are bytes). */
  function showPictureSize() {
    var el = $('pic-size');
    if (!el) return;
    var chars = (state.heroImage || '').length;
    var count = state.heroImage ? 1 : 0;
    state.events.forEach(function (ev) { if (ev.image) { chars += ev.image.length; count++; } });
    el.textContent = count
      ? count + (count === 1 ? ' picture, ' : ' pictures, ') + 'about ' + Math.max(1, Math.round(chars / 1000)) + ' KB per visit while rush is open.'
      : 'No pictures saved.';
  }

  function readForm() {
    state.isOpen = $('f-open').checked;
    state.rushTitle = $('f-title').value.trim();
    state.nextSemester = $('f-next').value.trim();
    state.subtitle = $('f-subtitle').value.trim();
    state.ctaLine = $('f-cta').value.trim();
    state.rushLinkUrl = $('f-groupme').value.trim();
    state.interestFormUrl = $('f-interest').value.trim();
    state.heroAlt = $('f-hero-alt').value.trim();
  }

  // ------------------------------------------------------------ events

  function onListInput(e) {
    var t = e.target;
    var i = Number(t.getAttribute('data-i'));
    var field = t.getAttribute('data-field');
    if (!field || isNaN(i) || !state.events[i]) return;
    state.events[i][field] = t.type === 'checkbox' ? t.checked : t.value;
    markDirty();
  }

  function onListClick(e) {
    var t = e.target.closest('button[data-act]');
    if (!t) return;
    var i = Number(t.getAttribute('data-i'));
    var act = t.getAttribute('data-act');
    readForm();
    if (act === 'remove') {
      state.events.splice(i, 1);
    } else if (act === 'up' && i > 0) {
      var a = state.events[i - 1]; state.events[i - 1] = state.events[i]; state.events[i] = a;
    } else if (act === 'down' && i < state.events.length - 1) {
      var b = state.events[i + 1]; state.events[i + 1] = state.events[i]; state.events[i] = b;
    }
    markDirty();
    render();
  }

  function onListChange(e) {
    var t = e.target;
    if (t.type !== 'file' || t.getAttribute('data-act') !== 'image') return;
    var i = Number(t.getAttribute('data-i'));
    var file = t.files && t.files[0];
    if (!file || !state.events[i]) return;
    say('Shrinking picture…');
    compress(file).then(function (dataUrl) {
      readForm();
      state.events[i].image = dataUrl;
      markDirty();
      render();
      say('Picture added. Press Save changes to publish it.', 'ok');
    }).catch(function (err) { say(err.message, 'error'); });
  }

  function addEvent() {
    readForm();
    if (state.events.length >= MAX_EVENTS) { say('The page holds at most ' + MAX_EVENTS + ' cards.', 'error'); return; }
    state.events.push({ title: '', detail: '', inviteOnly: false, image: '' });
    markDirty();
    render();
    var inputs = document.querySelectorAll('#event-list input[data-field="title"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  }

  /**
   * The open rush is switched to closed in the month it is held in (January, September), which is when every rush ends: the
   * semester in the box has had its rush, though by the date it is over only next month. The one after it goes into the box, and
   * the page says so, since a rush opened by mistake is closed the same way. A title without a semester says nothing: then
   * the box decides alone. Switched back to open before saving: the box goes back too.
   */
  function onClosed() {
    var d = new Date(), later = new Date(d.getFullYear(), d.getMonth() + 1, 1), R = global.RUSH_DATES, box = $('f-next');
    if (!openTitle || (/\b(spring|fall)\s+20\d\d\b/i.test(openTitle) && !R.over(openTitle, later)) || !R.over(box.value, later)) return;
    var was = box.value.trim();
    box.value = R.next(later);
    moved = { from: was, to: box.value };
    say('Next semester is now ' + box.value + ', because the ' + was + ' rush was open. Is that rush still to come? Then change it back. Press Save changes when it is right.');
  }

  function onOpened() {
    if (moved && $('f-next').value === moved.to) { $('f-next').value = moved.from; say(''); }
    moved = null;
  }

  // ------------------------------------------------------------ save / load

  function validate() {
    if (state.isOpen && !state.rushTitle) return 'Give the open rush a title (for example "' + NEXT + ' Rush").';
    // The public pages would not show either of these: a rush that is over is never announced.
    if (state.isOpen && global.RUSH_DATES.over(state.rushTitle, null, true)) return 'The rush in the title is over. Change the title (for example "' + NEXT + ' Rush").';
    if (!state.isOpen && global.RUSH_DATES.over(state.nextSemester)) return 'The next semester you typed has had its rush already. Change it to ' + NEXT + ', or leave it empty.';
    var urls = [state.rushLinkUrl, state.interestFormUrl];
    for (var k = 0; k < urls.length; k++) {
      if (urls[k] && !HTTPS_RE.test(urls[k])) return 'Links must start with https:// and contain no spaces, quotes or < >.';
    }
    if (state.events.length > MAX_EVENTS) return 'The page holds at most ' + MAX_EVENTS + ' cards. Remove ' + (state.events.length - MAX_EVENTS) + '.';
    for (var i = 0; i < state.events.length; i++) {
      if (!state.events[i].title) return 'Event ' + (i + 1) + ' needs a title.';
    }
    if (state.heroImage && (!JPEG_RE.test(state.heroImage) || state.heroImage.length > 100000)) return 'The poster picture is not a small JPEG. Choose it again.';
    for (var j = 0; j < state.events.length; j++) {
      var im = state.events[j].image;
      if (im && (!JPEG_RE.test(im) || im.length > 100000)) return 'The picture on event ' + (j + 1) + ' is not a small JPEG. Choose it again.';
    }
    return '';
  }

  function save() {
    if (waiting) { say(waiting, 'error'); return; }
    readForm();
    var problem = validate();
    if (problem) { say(problem, 'error'); return; }
    var btn = $('btn-save');
    btn.disabled = true;
    say('Saving…');
    // No name or email is saved: both nodes can be read by anyone on the internet.
    var text = {
      isOpen: state.isOpen,
      nextSemester: state.nextSemester,
      rushTitle: state.rushTitle,
      subtitle: state.subtitle,
      ctaLine: state.ctaLine,
      rushLinkUrl: state.rushLinkUrl,
      interestFormUrl: state.interestFormUrl,
      heroAlt: state.heroAlt || '',
      events: state.events.map(function (ev) {
        return { title: ev.title || '', detail: ev.detail || '', inviteOnly: !!ev.inviteOnly };
      }),
      updatedAt: new Date().toISOString()
    };
    // Card pictures are keyed by the card's position, the same index as site/rush/events.
    var pics = {};
    var cardPics = {};
    if (state.heroImage) pics.hero = state.heroImage;
    state.events.forEach(function (ev, i) { if (ev.image) cardPics[String(i)] = ev.image; });
    if (Object.keys(cardPics).length) pics.events = cardPics;
    // One update writes both nodes or neither.
    var both = {};
    both[TEXT_KEY] = text;
    both[PICS_KEY] = Object.keys(pics).length ? pics : null;
    db.ref('site').update(both).then(function () {
      dirty = false;
      openTitle = text.isOpen ? text.rushTitle : ''; moved = null;
      btn.textContent = 'Saved';
      say('Saved. The public rush page shows this now (phones may need a refresh).', 'ok');
      $('link-preview').href = '/rush?cb=' + Date.now();
    }).catch(function (err) {
      say(err.message || 'Save failed.', 'error');
    }).then(function () { btn.disabled = false; });
  }

  function load() {
    return Promise.all([
      db.ref('site/' + TEXT_KEY).once('value'),
      db.ref('site/' + PICS_KEY).once('value')
    ]).then(function (snaps) {
      var v = snaps[0].val();
      var p = snaps[1].val() || {};
      if (!v) { state = blank(); $('site-source').textContent = 'Nothing saved yet: the public page is using the files in the repository.'; return; }
      var cardPics = p.events || {};
      // The boxes show what the public pages show: a semester that is over has made way for the next one.
      var now = global.RUSH_DATES.asOf(v), over = v.isOpen === true && now.isOpen !== true;
      openTitle = now.isOpen === true ? String(now.rushTitle || '') : '';
      state = {
        isOpen: now.isOpen === true,
        nextSemester: now.nextSemester || '',
        rushTitle: now.rushTitle || '',
        subtitle: v.subtitle || '',
        ctaLine: v.ctaLine || '',
        rushLinkUrl: v.rushLinkUrl || '',
        interestFormUrl: v.interestFormUrl || '',
        heroImage: typeof p.hero === 'string' ? p.hero : '',
        heroAlt: v.heroAlt || '',
        events: toEntries(v.events).map(function (e) {
          var ev = e[1] || {};
          var img = cardPics[e[0]];
          return { title: ev.title || '', detail: ev.detail || '', inviteOnly: ev.inviteOnly === true, image: typeof img === 'string' ? img : '' };
        })
      };
      var when = v.updatedAt ? new Date(v.updatedAt).toLocaleString() : '';
      $('site-source').textContent = 'Last saved ' + when + '.' + (over ? ' That rush is over, so the public pages show rush as closed.' : '');
    });
  }

  /** Saved cards arrive as an array or an object keyed "0".."9": [[index, card], ...] in order. */
  function toEntries(events) {
    if (!events || typeof events !== 'object') return [];
    return Object.keys(events).sort(function (a, b) { return Number(a) - Number(b); })
      .filter(function (k) { return events[k]; })
      .map(function (k) { return [k, events[k]]; });
  }

  function clearSaved() {
    if (!confirm('Remove everything saved here, the interest-form link and the next semester included? The public page goes back to the files in the repository (js/rush-config.js and Images/rush/). To close rush, switch to closed and save instead.')) return;
    var both = {};
    both[TEXT_KEY] = null;
    both[PICS_KEY] = null;
    db.ref('site').update(both).then(function () {
      state = blank(); dirty = false; openTitle = ''; moved = null;
      render();
      say('Cleared. The public page is using the repository files again.', 'ok');
      $('site-source').textContent = 'Nothing saved yet: the public page is using the files in the repository.';
    }).catch(function (err) { say(err.message, 'error'); });
  }

  // ── Chapter numbers (site/stats) ──

  var NUMBERS = [['activeMembers', 'Active members'], ['brothersAllTime', 'Brothers since 2011'], ['serviceHoursSince2026', 'Service hours since January 2026'],
    ['serviceHoursLatest', ''], ['averageGpa', 'Average GPA']];

  function showNumbers(n) {
    var list = $('numbers-list');
    list.innerHTML = '';
    NUMBERS.forEach(function (row) {
      if (!n || typeof n[row[0]] !== 'number') return;
      var box = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = row[1] || 'Service hours in ' + (n.serviceHoursLatestTerm || 'the latest term');
      dd.textContent = row[0] === 'averageGpa' ? n.averageGpa.toFixed(1) : n[row[0]].toLocaleString('en-US');
      box.appendChild(dt); box.appendChild(dd); list.appendChild(box);
    });
    $('numbers-when').textContent = n ? 'Last counted ' + new Date(n.updatedAt).toLocaleString() + '. The pages round brothers and total hours down, with a plus sign.'
      : 'Not counted yet: the public pages show the numbers typed in js/site-stats.js.';
  }

  function sayNumbers(text, kind) {
    var el = $('numbers-status');
    el.textContent = text || '';
    el.className = 'site-status' + (kind ? ' ' + kind : '');
  }

  function numbersProblem(err) {
    if (/permission[_ ]denied/i.test(String((err && (err.code || err.message)) || ''))) return 'The database refused it. Its rules for site/stats still need to be published (scripts/publish-rules.sh).';
    return (err && err.message) || 'Could not update the numbers. Try again.';
  }

  function initNumbers(profile) {
    var btn = $('btn-numbers');
    db.ref('site/stats').once('value').then(function (s) { showNumbers(s.val()); }).catch(function (err) { showNumbers(null); sayNumbers(numbersProblem(err), 'error'); });
    btn.addEventListener('click', function () {
      btn.disabled = true;
      sayNumbers('Counting…');
      PortalOps.updateSiteNumbers(profile, true).then(function (n) {
        showNumbers(n);
        sayNumbers('Updated. The public pages show these now.', 'ok');
      }).catch(function (err) { sayNumbers(numbersProblem(err), 'error'); }).then(function () { btn.disabled = false; });
    });
  }

  function init() {
    PortalAuth.requireAdmin().then(function (profile) {
      if (!profile) return;
      PortalAuth.initNav(profile);
      lock(true); say('Loading…');
      initNumbers(profile);
      $('f-title').setAttribute('placeholder', NEXT + ' Rush');
      $('f-next').setAttribute('placeholder', NEXT);
      $('f-hero-alt').setAttribute('placeholder', 'Theta Tau ' + NEXT + ' Rush poster');

      FIELDS.forEach(function (id) {
        $(id).addEventListener('input', markDirty);
        $(id).addEventListener('change', markDirty);
      });
      $('f-closed').addEventListener('change', onClosed);
      $('f-open').addEventListener('change', onOpened);
      $('f-hero').addEventListener('change', function () {
        var file = this.files && this.files[0];
        if (!file) return;
        say('Shrinking picture…');
        compress(file).then(function (dataUrl) {
          readForm();
          state.heroImage = dataUrl;
          markDirty(); render();
          say('Poster added. Press Save changes to publish it.', 'ok');
        }).catch(function (err) { say(err.message, 'error'); });
      });
      $('btn-hero-remove').addEventListener('click', function () { readForm(); state.heroImage = ''; markDirty(); render(); });
      $('event-list').addEventListener('input', onListInput);
      $('event-list').addEventListener('click', onListClick);
      $('event-list').addEventListener('change', onListChange);
      $('btn-add-event').addEventListener('click', addEvent);
      $('btn-save').addEventListener('click', save);
      $('btn-clear').addEventListener('click', clearSaved);
      window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

      load().then(function () { waiting = ''; lock(false); say(''); render(); }).catch(function (err) {
        console.error('Website settings', err);
        waiting = 'Could not load what is saved. Reload the page to try again.';
        say(waiting, 'error');
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
