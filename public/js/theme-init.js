// Läuft im <head>, BEVOR die Seite gezeichnet wird, damit im Dunkelmodus nichts weiß aufblitzt.
// Gespeicherte Wahl gewinnt, sonst folgt die App der Systemeinstellung des iPhones.
(function () {
  var theme = null;
  try { theme = localStorage.getItem('hauskontor-theme'); } catch (e) { /* privater Modus */ }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = theme;
})();
