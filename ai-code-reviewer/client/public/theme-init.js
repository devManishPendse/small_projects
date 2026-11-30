// Applies the saved theme before first paint (avoids a flash). Kept as a file so the CSP can stay script-src 'self'.
try {
  var t = localStorage.getItem('prpilot.theme');
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
} catch (e) {}
