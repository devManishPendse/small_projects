// Applies the saved theme before first paint to avoid a flash (kept as a file so the CSP can stay strict).
try {
  var t = localStorage.getItem('codelens-theme');
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
} catch (e) { /* storage unavailable: fall back to the system preference */ }
