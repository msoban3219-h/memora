// Runs before the first paint so that dark mode does not flash. A separate file keeps the CSP strict.
(function () {
  var theme = 'system';
  try {
    theme = localStorage.getItem('memora-theme') || 'system';
  } catch (_) {}
  var dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
