# Português Trainer

Vokabeltrainer (brasilianisches Portugiesisch - Deutsch) als installierbare Web-App. Ohne Server, ohne Konto,
ohne Zusatzpakete. Der Lernstand liegt im Browser des Geraets.

## Starten und testen

```
python -m http.server 8765 --bind 127.0.0.1 --directory app
node --test
```

Dann http://localhost:8765/ öffnen.

## Auf dem Handy

https://mgebele.github.io/portugues-trainer/ in Chrome öffnen, Menü mit den drei Punkten,
"Zum Startbildschirm hinzufügen" bzw. "App installieren".

Jeder Stand auf `main` wird nach bestandenen Tests automatisch veröffentlicht (`.github/workflows/pages.yml`).

## Lernregeln

- Jede Karte beginnt in Level 1. Falsche Karten kommen in derselben Runde wieder, bis alle richtig sind.
- Level 2 ist am nächsten Tag fällig, Level 3 eine Woche nach Level 2. Danach "Sitzt".
- Eine falsche Antwort senkt das Level nicht. Freies Üben hebt es nicht.
- Akzente, Artikel, Großschreibung und Satzzeichen sind egal.

## Wortvorschläge

Beim Anlegen einer Karte reicht ein Wort, die App schlägt das andere vor. Quelle sind die Übersetzungstabellen im
deutschen Wiktionary (CC BY-SA). Für Redewendungen und seltenere Wörter gibt es oft keinen Eintrag.
Das gesuchte Wort geht dabei an Wiktionary.

## Wörter aus dem Alltag

"Neues Wort" auf der Startseite legt die Karte in der Gruppe "Alltag" an. Das Bild kommt von der Kamera oder aus den
freien Bildern, die die App vorschlägt, sobald beide Wörter da sind (der deutsche Begriff geht dabei an Wikimedia).
Eigene Fotos werden verkleinert und bleiben auf dem Gerät.

## Aufbau

| Datei | Aufgabe |
|---|---|
| `app/js/learn.js` | feste Lernregeln |
| `app/js/commands.js` | alle Aktionen mit Beschreibung und Parametern |
| `app/js/store.js` | Speicherung und Sicherung |
| `app/js/speech.js` | Aussprache |
| `app/js/dictionary.js` | Wortvorschläge aus Wiktionary |
| `app/js/app.js` | Oberfläche |
| `tools/make_seed.mjs` | erzeugt die Startkarten samt Bildnachweis |

## LLM-Anbindung (noch nicht gebaut)

- **Werkzeuge:** Jeder Eintrag in `commands` hat `description`, `params` und `run(state, args)`. Ein LLM bekommt
  diese Liste als Werkzeuge. Danach wird wie in der Oberfläche gespeichert.
- **Lesen:** `commands.snapshot` liefert Gruppen, Karten mit Level und die häufigsten Fehler ohne Bilder.
  `state.log` enthält jede Antwort mit Zeitpunkt, Eingabe, Ergebnis und Level.
- **Schlüssel:** Der Zugangsschlüssel des Anbieters gehört auf einen kleinen Server, nie in die App.
- **Regeln:** Das LLM schlägt vor. Level und Fälligkeit entscheidet weiter `learn.js`.
