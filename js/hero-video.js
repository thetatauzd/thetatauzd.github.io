/**
 * The top of the home page: a silent 5 second drone shot plays once, then fades into the photo of the officers
 * on the same steps. It never loops. The photo shows straight away if the visitor asked for less motion or less
 * data, or if the video can't play. With no JavaScript the page keeps the first frame of the video as a photo.
 */
(function () {
  var film = document.querySelector('.film');
  var video = film && film.querySelector('video');
  if (!video) return;
  var FADE_AT = 4.1; // seconds into the video; the fade itself takes 0.9 s (css/design.css)

  function showPhoto() { film.classList.add('is-done'); }

  var lessMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var lessData = navigator.connection && navigator.connection.saveData;
  if (lessMotion || lessData || !video.play) { showPhoto(); return; }

  // Not started after 6 seconds: drop the video and show the photo.
  var slow = setTimeout(function () { video.removeAttribute('src'); video.load(); showPhoto(); }, 6000);
  video.addEventListener('playing', function () { clearTimeout(slow); film.classList.add('is-playing'); });
  video.addEventListener('timeupdate', function () { if (video.currentTime >= FADE_AT) showPhoto(); });
  video.addEventListener('ended', showPhoto);
  video.addEventListener('error', showPhoto);
  video.src = video.getAttribute(window.innerWidth > 900 ? 'data-wide' : 'data-small');
  var started = video.play();
  if (started && started.catch) started.catch(showPhoto);
})();
