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

## Assistent mit ChatGPT (nur am PC)

```
node tools/coach/server.mjs
```

Dann http://localhost:8765/ öffnen und im Chat mit dem eigenen ChatGPT-Konto (Plus oder Pro) anmelden. Der Chat ist
auf jeder Seite da: breit als Spalte rechts, schmal als Leiste unten. Beenden mit Strg+C, das meldet auch ab.
Ohne dieses Programm und auf dem Handy gibt es keinen Chat, sonst ist alles gleich.

- **Karten anlegen:** "Ich reise bald nach Rio, leg mir eine Gruppe dazu an." Der Assistent sucht Wörter und freie
  Bilder und legt alles an. "Rückgängig" nimmt den ganzen Auftrag zurück, solange die Seite offen ist.
- **Fragen und üben:** Er erklärt Fehler aus den echten Antworten und startet Lernrunden. "Tipps zu meinen Fehlern"
  ist ein fertiger Auftrag dafür.
- **Löschen** nur nach einer Rückfrage je Karte oder Gruppe.
- **Abbruch oder Fehler:** Dann ist nichts geändert. Ein Auftrag kommt erst am Ende als Ganzes in den Lernstand.
- **Grenzen je Auftrag:** 40 Karten und 24 Anfragen an das Modell (`app/js/agent.js`).
- **Lernstand vom Handy:** dort "Sichern", die Datei auf den PC holen, hier "Wiederherstellen".
- **An OpenAI gehen** die Nachrichten im Chat und was der Assistent dafür liest: Gruppen, Karten mit Level und
  Fälligkeit, Fehler und Antworten. Keine eigenen Bilder. Suchbegriffe für Bilder gehen an Wikimedia.
  Die Anfragen nutzen das Kontingent des ChatGPT-Abos.
- **Modell:** fest das günstigste, GPT-6 Luna (`MODEL` in `tools/coach/modell.mjs`). Fehlt es, kommt eine Meldung und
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
| `app/js/images.js` | freie Bilder von Wikimedia |
| `app/js/app.js`, `dom.js` | Oberfläche |
| `app/js/agent.js` | Assistent: Ablauf und Werkzeuge |
| `app/js/changes.js` | Änderungen eines Auftrags übernehmen und zurücknehmen |
| `app/js/chat.js` | Chat |
| `app/js/coach.js` | Verbindung zum lokalen Programm |
| `tools/coach/` | lokales Programm: Anmeldung bei ChatGPT und Anfragen an das Modell |
| `tools/make_seed.mjs` | erzeugt die Startkarten samt Bildnachweis |

## Wie der Assistent arbeitet

- **Schleife:** `agent.js` schickt Nachricht und Werkzeuge an das Modell, führt dessen Aufrufe aus und wiederholt das,
  bis eine Antwort kommt. Das passiert auf einer Kopie des Lernstands.
- **Werkzeuge:** eine Auswahl der `commands` (`description`, `params`, `run(state, args)`), dazu Bildersuche und
  Lernrunde. Parameter werden vor dem Ausführen geprüft. Bilder wählt das Modell nur per Kennung aus der Suche.
- **Anbieter:** steckt hinter einer Funktion, `ask({ instructions, input, tools }, signal)` in `chat.js`. Sie liefert
  die Ausgabe des Modells in der Form der OpenAI Responses API. Für einen anderen Anbieter wird nur sie getauscht.
- **Schlüssel:** Der Zugangsschlüssel des Anbieters gehört auf einen kleinen Server, nie in die App.
- **Regeln:** Level, Fälligkeit und richtig oder falsch entscheidet nur `learn.js`. `submitAnswer` ist kein Werkzeug.
