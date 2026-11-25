// Runs before the app paints, so the saved (or system) theme is applied with no flash.
// It is an external file (not inline) because the API serves the web with a strict Content-Security-Policy.
(function () {
  var theme = null;
  try {
    var saved = localStorage.getItem('maxi.theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch (e) {
    /* storage blocked: fall back to the system preference */
  }
  if (!theme) theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
})();
