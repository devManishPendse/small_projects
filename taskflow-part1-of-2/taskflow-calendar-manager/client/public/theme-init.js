// Applies the stored theme before first paint to avoid a light/dark flash.
// Kept as a separate file (not inline) so the server's CSP can stay `script-src 'self'`.
try {
  var theme = localStorage.getItem('taskflow.theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch (e) {
  // Storage blocked: fall back to the system theme.
}
