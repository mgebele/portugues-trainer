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

## Coach mit ChatGPT (Test, nur am PC)

```
node tools/coach/server.mjs
```

Dann http://localhost:8765/ öffnen, auf "Coach" tippen und mit dem eigenen ChatGPT-Konto (Plus oder Pro) anmelden.
"Tipps holen" zeigt Erklärungen zu Fehlern, Tipps und Wörter für morgen. Beenden mit Strg+C, das meldet auch ab.

- **Lernstand vom Handy:** dort "Sichern", die Datei auf den PC holen, hier "Wiederherstellen".
- **An OpenAI gehen** bei "Tipps holen": Gruppen, Karten mit Level und Fälligkeit, häufigste Fehler und die letzten
  200 Antworten. Keine Bilder. Die Anfrage nutzt das Kontingent des ChatGPT-Abos.
- **Modell:** fest das günstigste, GPT-6 Luna (`MODEL` in `tools/coach/tipps.mjs`). Fehlt es, kommt eine Meldung und
  es wird kein anderes genommen.
- **Zugangsdaten** bleiben im Arbeitsspeicher. Nach einem Neustart ist eine neue Anmeldung nötig.
- **Auf der Festplatte** liegt nur `~/.portugues-trainer/coach.json` mit drei nicht geheimen Kennungen: dieser PC,
  die Verbindung zu ChatGPT und das Konto dazu. Für ein anderes Konto diese Datei löschen und neu anmelden.
- Technik: [Sign in with ChatGPT für lokale Projekte](https://developers.openai.com/siwc/token-sharing-open-source).

## Aufbau

| Datei | Aufgabe |
|---|---|
| `app/js/learn.js` | feste Lernregeln |
| `app/js/commands.js` | alle Aktionen mit Beschreibung und Parametern |
| `app/js/store.js` | Speicherung und Sicherung |
| `app/js/speech.js` | Aussprache |
| `app/js/dictionary.js` | Wortvorschläge aus Wiktionary |
| `app/js/coach.js` | Verbindung zum lokalen Coach |
| `app/js/app.js` | Oberfläche |
| `tools/coach/` | lokales Programm: Anmeldung bei ChatGPT und Tipps |
| `tools/make_seed.mjs` | erzeugt die Startkarten samt Bildnachweis |

## LLM-Anbindung (Lesen gebaut, Werkzeuge noch nicht)

- **Werkzeuge:** Jeder Eintrag in `commands` hat `description`, `params` und `run(state, args)`. Ein LLM bekommt
  diese Liste als Werkzeuge. Danach wird wie in der Oberfläche gespeichert.
- **Lesen:** `commands.snapshot` liefert Gruppen, Karten mit Level und die häufigsten Fehler ohne Bilder.
  `state.log` enthält jede Antwort mit Zeitpunkt, Eingabe, Ergebnis und Level.
- **Schlüssel:** Der Zugangsschlüssel des Anbieters gehört auf einen kleinen Server, nie in die App.
- **Regeln:** Das LLM schlägt vor. Level und Fälligkeit entscheidet weiter `learn.js`.
