/* Runs before the first paint, so that a saved theme does not flash. */
(function () {
  var saved = null;
  try { saved = localStorage.getItem("knomosis-theme"); } catch (e) { /* storage is off */ }
  if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
})();
