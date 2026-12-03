// Runs before first paint (external file, so it works under a strict Content-Security-Policy):
// applies the saved theme, or the OS preference, to avoid a flash of the wrong theme.
(function () {
  var theme = null;
  try { theme = localStorage.getItem('receiptlens-theme'); } catch (e) { /* storage may be blocked */ }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
