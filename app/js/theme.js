// Die gewaehlte Farbe vor dem ersten Zeichnen, sonst blitzt es hell auf. Kein Modul, damit es sofort laeuft.
// Eigene Datei, weil index.html nur Skripte von der eigenen Adresse erlaubt. Den Rest macht app.js.
try {
  const theme = localStorage.getItem('theme');
  if (theme) document.documentElement.dataset.theme = theme;
} catch { /* ohne Speicher gilt die Farbe des Geraets */ }
