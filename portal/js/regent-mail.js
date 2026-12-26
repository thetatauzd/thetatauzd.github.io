/**
 * RegentMail: the Apps Script that regent@thetatauzd.org owns (portal/apps-script/RegentGateway.gs). It reads the chapter
 * slides for Write minutes and the chapter calendar for Semester Setup, emails the published minutes, sends what exec writes on
 * Email the chapter, and keeps the resumes of the Resume bank in the chapter Drive.
 *   readSlides(address)            { title, day, slides, leftOut, pictures: [{ page, url }] }, closed chapter already left out
 *   readCalendar(id)               { ics }: a public Google calendar, for CalendarCore.parse
 *   sendMinutes(term, id, test)    test: only to the officer who asks. Otherwise to every brother who has not had this
 *                                  version yet: { sent, left, failed, total }
 *   sendMessage(message, test)     message: { id, group, subject, text }, or { id } to go on with one that did not reach
 *                                  everyone: { sent, left, failed, total, reached: how many have it by now, waiting: how many
 *                                  do not }. test: only to the officer who asks
 *   messages()                     { quota: emails left today, messages: [{ id, group, subject, name, at, sent, failed, left }] }
 *   saveResume(base64, uid)        { url }: a PDF kept as the resume of that member, in place of the one before
 *   removeResume(uid)              { removed: how many files there were }. uid goes along only when it is someone else's
 * Every failure is an Error with a code: 'network', 'bad-reply', 'not-set-up', or the script's own ('not-allowed',
 * 'no-access', 'busy', 'quota', ...). The script checks the sign-in and the capability itself.
 * With an empty address below the pages still work: the slides are pasted and the email is copied by hand.
 */
(function (global) {
  'use strict';

  var REGENT_GATEWAY_URL = 'https://script.google.com/macros/s/AKfycbx9kDIJ1w87vmNo5qI1rKltQcfH-wlaKTim_zWeCmS2NsSRzJ56VZHsOGcWE2QtSN7e-w/exec';

  function isConfigured() { return !!REGENT_GATEWAY_URL; }
  function coded(code, message) { var e = new Error(message); e.code = code; return e; }

  /** Apps Script answers no CORS preflight, so the JSON goes out as plain text. */
  function call(action, more) {
    var user = firebase.auth().currentUser;
    if (!isConfigured()) return Promise.reject(coded('not-set-up', 'Email and slides from the site are not set up yet.'));
    if (!user) return Promise.reject(coded('not-signed-in', 'Sign in first.'));
    return user.getIdToken().then(function (token) {
      var body = { action: action, idToken: token };
      Object.keys(more || {}).forEach(function (k) { body[k] = more[k]; });
      return fetch(REGENT_GATEWAY_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
        .catch(function () { throw coded('network', 'Google did not answer. Check your connection and try again.'); });
    }).then(function (res) {
      return res.json().catch(function () { throw coded('bad-reply', 'Google sent an answer this page cannot read. Try again in a minute.'); });
    }).then(function (data) {
      if (!data || data.ok !== true) throw coded((data && data.code) || 'bad-reply', (data && data.error) || 'Something went wrong. Try again.');
      return data;
    });
  }

  /** An action that came later: text is what the page says when the script is older and does not know it. */
  function newer(action, more, text) {
    return call(action, more).catch(function (err) {
      // An older script refuses a real file for its size before it looks at the action. The page has checked the size, so both answers mean the same.
      if (!isConfigured() || (err.code === 'bad-request' && /^(Unknown action|Request too large)\.$/.test(err.message))) throw coded('not-set-up', text);
      throw err;
    });
  }
  function resume(action, uid, more) {
    var user = firebase.auth().currentUser;
    if (uid && !(user && user.uid === uid)) more.uid = uid;
    return newer(action, more, 'Resume uploads are not set up yet.');
  }

  global.RegentMail = {
    isConfigured: isConfigured,
    readSlides: function (address) { return call('readSlides', { slides: address }); },
    readCalendar: function (id) { return newer('readCalendar', { calendar: id }, 'The site cannot read the calendar yet: the regent@ script has to be updated first. Until then, fill in the weekly meetings by hand.'); },
    sendMinutes: function (term, id, test) { return call('sendMinutes', { term: term, id: id, test: !!test }); },
    sendMessage: function (m, test) { return call('sendMessage', { id: m.id, group: m.group, subject: m.subject, text: m.text, test: !!test }); },
    messages: function () { return call('messages'); },
    saveResume: function (base64, uid) { return resume('saveResume', uid, { data: base64 }); },
    removeResume: function (uid) { return resume('removeResume', uid, {}); }
  };
})(typeof window !== 'undefined' ? window : this);
