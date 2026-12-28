# Português Trainer

Vokabeltrainer (brasilianisches Portugiesisch - Deutsch) als installierbare Web-App. Ohne Server, ohne Konto,
ohne Zusatzpakete. Der Lernstand liegt im Browser des Geräts. Mit dem Programm auf dem PC (siehe unten) kommen ein
Assistent und ein gemeinsamer Lernstand für PC und Handy dazu.

## Starten und testen

```
python -m http.server 8766 --bind 127.0.0.1 --directory app
node --test
```

Dann http://localhost:8766/ öffnen. Port 8765 gehört dem Programm auf dem PC.

## Auf dem Handy, ohne PC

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
Eigene Fotos werden verkleinert und bleiben auf dem Gerät, mit dem Programm auf dem PC liegen sie dort. Die eine
Ausnahme ist "Foto wird Karte" (siehe unten).

## Foto wird Karte

Nur mit dem Programm auf dem PC und angemeldet. Auf der Startseite "Foto wird Karte" wählen und ein Bild aussuchen. Ob
die Auswahl am Handy auch die Kamera anbietet, hängt vom Gerät ab.

- Der Assistent erkennt den einen Gegenstand im Foto. Die Karte mit dem Foto, dem portugiesischen und dem deutschen Wort
  entsteht von selbst in der Gruppe "Alltag".
- Danach: "Anhören", "Rückgängig", "Ändern" und bis zu drei andere Deutungen zum Antippen.
- Gibt es das Wort schon, entsteht keine zweite Karte. Auf Wunsch bekommt die vorhandene das Foto, Level und Fälligkeit
  bleiben.
- Ist nichts klar zu erkennen oder geht etwas schief, entsteht keine Karte. "Selbst eintragen" nimmt das Foto mit.
- Personen werden nicht erkannt oder benannt.
- An OpenAI geht das gewählte Foto erst nach der Auswahl, als neu gezeichnetes JPEG mit höchstens 768 Pixeln. Aufnahmeort
  und andere Angaben aus der Datei gehen nicht mit. Die vorhandenen Karten gehen dafür nicht mit.
- HEIC-Fotos kann nicht jeder Browser öffnen. Dann kommt eine Meldung.

## Programm auf dem PC: Assistent mit ChatGPT

Braucht Node.js ab Version 24.

```
node tools/coach/server.mjs              nur an diesem PC
node tools/coach/server.mjs --heimnetz   zusätzlich am Handy im eigenen WLAN
```

Dann http://localhost:8765/ öffnen und im Chat mit dem eigenen ChatGPT-Konto (Plus oder Pro) anmelden. Der Chat ist
auf jeder Seite da: ab 704 Pixel Breite als Spalte rechts, schmaler über den Knopf "Assistent" oben auf der ganzen Seite. Beenden mit Strg+C, das meldet auch ab.
Ohne dieses Programm gibt es keinen Chat, sonst ist alles gleich.

- **Karten anlegen:** "Ich reise bald nach Rio, leg mir eine Gruppe dazu an." Der Assistent sucht Wörter und freie
  Bilder und legt alles an. "Rückgängig" nimmt den ganzen Auftrag zurück, solange die Seite offen ist.
- **Fragen und üben:** Er erklärt Fehler aus den echten Antworten und startet Lernrunden. "Tipps zu meinen Fehlern"
  ist ein fertiger Auftrag dafür.
- **Löschen** nur nach einer Rückfrage je Karte oder Gruppe. Notizen kann er nicht löschen.
- **Abbruch oder Fehler:** Dann ist nichts geändert. Ein Auftrag kommt erst am Ende als Ganzes in den Lernstand.
- **Grenzen je Auftrag:** 40 Karten und 24 Anfragen an das Modell (`app/js/agent.js`).
- **An OpenAI gehen** die Nachrichten im Chat und was der Assistent dafür liest: Gruppen, Karten mit Level und
  Fälligkeit, Fehler, Antworten, Sätze und Notizen. Keine eigenen Bilder, nur ein Foto, das man über "Foto wird Karte"
  auswählt, verkleinert und ohne Aufnahmeort. Suchbegriffe für Bilder gehen an Wikimedia.
  Die Anfragen nutzen das Kontingent des ChatGPT-Abos.
- **Auch von selbst:** Sobald man angemeldet ist, gehen beim ersten Öffnen am Tag (Tagesplan), nach falschen Antworten
  (Erklärung) und nach einer Runde mit Fehlern (Auswertung) Karten, Antworten, Sätze und Notizen an OpenAI, ohne dass
  man etwas antippt.
- **Modell:** fest das günstigste, GPT-6 Luna (`MODEL` in `tools/coach/modell.mjs`). Fehlt es, kommt eine Meldung und
  es wird kein anderes genommen.
- **Zugangsdaten** bleiben im Arbeitsspeicher. Nach einem Neustart ist eine neue Anmeldung nötig.
- **Kennungen:** `~/.portugues-trainer/coach.json` enthält drei nicht geheime Kennungen: dieser PC, die Verbindung zu
  ChatGPT und das Konto dazu. Für ein anderes Konto diese Datei löschen und neu anmelden.
- Technik: [Sign in with ChatGPT für lokale Projekte](https://developers.openai.com/siwc/token-sharing-open-source).

## Tagesplan, Erklärung und Notizen

Nur mit dem Programm auf dem PC und angemeldet. Sonst bleibt alles wie ohne Assistent.

- **Heute:** Beim ersten Öffnen am Tag schlägt der Assistent oben auf der Startseite eine Runde vor, mit kurzem Grund.
  "Los" startet sie, "Neu planen" fragt noch einmal. Ganz geschafft steht dort "Für heute geschafft". PC und Handy zeigen
  denselben Plan (`plan` im Lernstand). Haben beide gleichzeitig geplant, gilt der zuerst gespeicherte.
- **Zur Wahl** stehen nur fällige Karten und Karten mit Fehlern, höchstens 120. Eine Runde hat 5 bis 20 davon. Die App
  prüft die Antwort, fragt bei Unbrauchbarem einmal neu und meldet dann "Nochmal versuchen". Ist nichts fällig und gab es
  keine Fehler, wird nicht gefragt.
- **Beim Üben:** Nach einer falschen Antwort kommt unter "Weiter" eine kurze Erklärung nach, auch in Runden ohne Plan.
  Weitergehen bricht sie ab. Gleiche Karte und gleiche Eingabe werden nicht neu gefragt, solange die Seite offen ist.
- **Nach der Runde:** Gab es Fehler, folgt eine Auswertung mit höchstens einer neuen Notiz und bis zu drei Vorschlägen für
  Karten. "Diese Karten anlegen" gibt den Auftrag an den Chat, mit Bildern und "Rückgängig".
- **Notizen** stehen unten auf der Startseite und sind einzeln löschbar. Höchstens 20 zu je 300 Zeichen (`notes`), die
  ältesten fallen weg. Der nächste Tagesplan richtet sich danach. Im Chat geht auch "merk dir, dass ich im März reise".
- Level, Fälligkeit und richtig oder falsch entscheidet weiter nur `learn.js`. Die Erklärung ist nur Text.

## Ganze Sätze üben

Mit dem Programm auf dem PC hat die Startseite den Bereich "Ganze Sätze". "Sätze üben" gibt fünf Alltagssituationen auf
Deutsch, je ein Satz auf Portugiesisch ist die Antwort. "Hilfe" zeigt Wörter dazu.

- Zurück kommt: richtig oder nicht, verständlich oder nicht, der verbesserte Satz zum Anhören, je Fehler eine Erklärung
  mit dem vermuteten Denkfehler und ein Tipp. Ein Satz mit Fehlern kommt am Ende der Runde wieder.
- Richtig ist, was grammatisch stimmt und zur Situation passt, auch brasilianische Umgangssprache. Spanisch ist ein Fehler.
- Akzente, Großschreibung und Satzzeichen sind nie ein Fehler. Das sichert die App selbst ab (`app/js/sentences.js`).
  Ein falscher Artikel ist im Satz ein Fehler, bei Karten weiterhin nicht.
- Sätze ändern weder Level noch Fälligkeit. Sie stehen mit den Fehlern im Lernstand (`sentences`) und in der Sicherung.
- Eine Runde braucht eine Anfrage für die Situationen und eine je geprüftem Satz, im Fehlerfall eine zweite.
- Der Assistent kann die Sätze lesen (`getSentences`) und eine Runde starten (`startSentences`), auch zu einem Thema.

**Satztest:** Am PC http://localhost:8765/#satztest öffnen und "20 Sätze prüfen". Er misst mit dem echten Modell, wie oft
10 richtige und 10 falsche Sätze richtig beurteilt werden (`app/js/satztest.js`, Ziel mindestens 18). Gespeichert wird
nichts, "Ergebnis kopieren" liefert die Liste als Text.

## Gemeinsamer Lernstand

Kommt die App vom Programm, liegt der Lernstand auf dem PC und gilt für PC und Handy, auch ohne `--heimnetz`.

- **Umzug am PC:** Beim ersten Öffnen unter http://localhost:8765/ übernimmt das Programm den Stand aus diesem Browser.
  Dort bleibt er als Reserve liegen, wird aber nicht mehr weitergeführt.
- **Beide Geräte gleichzeitig:** Jede Änderung setzt auf dem neuesten Stand auf, auch ein Auftrag des Assistenten.
  Ändern beide dieselbe Karte, fragt die App nach. Eine offene Seite zeigt Neues, sobald man zu ihr zurückkehrt.
- **Ordner `~/.portugues-trainer`:** `stand.json` (Lernstand), `fotos/`, `geraete.json` (verbundene Geräte, vom Zugang nur
  der Hash) und `sicherung-….json`. Eine Sicherungskopie entsteht beim Umzug und vor jedem "Wiederherstellen".
- **Zurück zu einer Sicherungskopie:** die Datei in der App über "Wiederherstellen" laden. Die Fotos bleiben im Ordner.
- **Datei beschädigt:** Die App startet nicht und sagt, was zu tun ist. Sie beginnt nie von selbst mit leeren Karten.

## Am Handy im Heimnetz

1. Am PC `node tools/coach/server.mjs --heimnetz` starten. Es zeigt eine Adresse und einen Code mit 8 Ziffern.
2. Fragt die Windows-Firewall, am besten nur "Private Netzwerke" erlauben. Dann muss das Heimnetz in Windows auch als
   privates Netzwerk eingestellt sein. Fragt sie nicht, ist Node.js schon erlaubt. Kommt das Handy nicht durch, passen
   Freigabe und Netzwerktyp meist nicht zusammen.
3. Am PC http://localhost:8765/ einmal öffnen (Umzug des Lernstands) und bei ChatGPT anmelden. Das geht nur dort.
4. Am Handy im selben WLAN die Adresse mit `http://` öffnen und den Code eingeben.

Der Code gilt 10 Minuten, für ein Gerät und höchstens 5 Eingaben. Einen neuen gibt es am PC in der App unter
"Handy verbinden". Dort stehen auch die verbundenen Geräte, und man kann sie entfernen.

**Lernstand vom Handy mitbringen:** Auf der bisherigen Seite (github.io) am Handy "Sichern", dann auf der neuen Adresse
"Wiederherstellen" und die Datei wählen. Das ersetzt den gemeinsamen Stand für beide Geräte, die App fragt vorher.
Zusammenführen kann sie zwei Stände nicht. Danach nur noch die neue Adresse nutzen, sonst laufen sie auseinander.

**Grenzen:**

- Der PC muss laufen und darf nicht schlafen. Unterwegs geht nur die Seite auf github.io mit ihrem eigenen Stand.
- Nur im eigenen, vertrauten WLAN nutzen. Ohne `https` gehen Lernstand, Fotos und Zugang unverschlüsselt durchs Netz.
- Ohne `https` erlaubt der Browser am Handy keine Installation, keinen Offline-Betrieb und kein Mikrofon.
- Die Adresse gehört zum PC im Netz. Vergibt der Router eine andere, braucht das Handy die neue Adresse und einen neuen
  Code. Dagegen hilft im Router "immer die gleiche IP-Adresse zuweisen".
- Hat der PC mehrere Adressen, nimmt das Programm die wahrscheinlichste und nennt weitere. Virtuelle Netze (WSL, Hyper-V,
  Docker) und VPN nimmt es nicht von selbst. Selbst wählen: `--heimnetz=192.168.178.20`.
- Eigene Fotos und Videos bis 30 MB: JPEG, PNG, GIF, WebP, HEIC, AVIF, MP4, MOV, WebM. SVG geht nicht.

## Aufbau

| Datei | Aufgabe |
|---|---|
| `app/js/learn.js` | feste Lernregeln |
| `app/js/commands.js` | alle Aktionen mit Beschreibung und Parametern |
| `app/js/store.js` | Lernstand, Speicherung im Browser und Sicherung |
| `app/js/shared.js` | gemeinsamer Lernstand beim Programm auf dem PC, Umzug |
| `app/js/devices.js` | Handy verbinden: Code eingeben, Geräte verwalten |
| `app/js/speech.js` | Aussprache |
| `app/js/dictionary.js` | Wortvorschläge aus Wiktionary |
| `app/js/images.js` | freie Bilder von Wikimedia |
| `app/js/app.js`, `dom.js` | Oberfläche |
| `app/js/agent.js` | Assistent: Ablauf und Werkzeuge |
| `app/js/changes.js` | Änderungen eines Auftrags übernehmen und zurücknehmen |
| `app/js/chat.js` | Chat |
| `app/js/ask.js` | strukturierte Antworten vom Modell: prüfen, einmal wiederholen |
| `app/js/plan.js` | Tagesplan: Kandidaten, Anfrage, einmal am Tag |
| `app/js/review.js` | Erklärung eines Fehlers, Auswertung nach der Runde |
| `app/js/tutor-view.js` | Oberfläche dazu und Notizen |
| `app/js/photo.js` | Foto wird Karte: Anfrage, Prüfung, vorhandene Karte erkennen |
| `app/js/photo-view.js` | Oberfläche dazu |
| `app/js/sentences.js` | ganze Sätze: Anfragen an das Modell, Prüfung der Antworten, Runde |
| `app/js/sentences-view.js` | Oberfläche der Satzübung und des Satztests |
| `app/js/satztest.js` | 20 Testsätze und Auswertung |
| `app/js/coach.js` | Verbindung zum lokalen Programm |
| `tools/coach/server.mjs` | Programm auf dem PC: Start, Zugriffsregeln, Endpunkte |
| `tools/coach/stand.mjs`, `datei.mjs` | gemeinsamer Lernstand und Fotos als Dateien |
| `tools/coach/geraete.mjs`, `netz.mjs` | Kopplung und Adresse im Heimnetz |
| `tools/coach/anmeldung.mjs`, `modell.mjs` | Anmeldung bei ChatGPT und Anfragen an das Modell |
| `tools/make_seed.mjs` | erzeugt die Startkarten samt Bildnachweis |

## Wie der Assistent arbeitet

- **Schleife:** `agent.js` schickt Nachricht und Werkzeuge an das Modell, führt dessen Aufrufe aus und wiederholt das,
  bis eine Antwort kommt. Das passiert auf einer Kopie des Lernstands.
- **Werkzeuge:** eine Auswahl der `commands` (`description`, `params`, `run(state, args)`), dazu Bildersuche und
  Lernrunde. Parameter werden vor dem Ausführen geprüft. Bilder wählt das Modell nur per Kennung aus der Suche.
  Notizen darf es lesen und schreiben (`getNotes`, `addNote`), nicht löschen. Tagesplan speichern ist kein Werkzeug.
- **Einzelfragen:** Plan, Erklärung, Auswertung, Sätze und Foto sind je eine Anfrage mit genau einem Werkzeug (`ask.js`).
  Die App prüft jedes Feld, bevor sie etwas zeigt oder speichert.
- **Anbieter:** steckt hinter einer Funktion, `ask({ instructions, input, tools }, signal)` in `chat.js`. Sie liefert
  die Ausgabe des Modells in der Form der OpenAI Responses API. Für einen anderen Anbieter wird nur sie getauscht.
- **Schlüssel:** Der Zugangsschlüssel des Anbieters gehört auf einen kleinen Server, nie in die App.
- **Regeln:** Level, Fälligkeit und richtig oder falsch entscheidet nur `learn.js`. `submitAnswer` ist kein Werkzeug.

## Wie der gemeinsame Lernstand arbeitet

- **Eine Tür:** Alle Änderungen laufen über `update(action)` in `store.js`. `action` arbeitet auf einer Kopie, die erst
  nach dem Speichern gilt.
- **Nummer:** Jeder gespeicherte Stand hat eine zufällige Nummer. `POST /coach/save` schreibt nur, wenn die Seite die
  aktuelle kennt, sonst kommt 409. Dann holt `store.js` den frischen Stand und führt dieselbe `action` noch einmal aus.
- **Offene Formulare:** Übernommen werden nur geänderte Felder (`changes.js`). Hat ein anderes Gerät dasselbe Feld
  geändert, bleibt das Formular mit einem Hinweis offen.
- **Zugriff:** Je Adresse läuft ein eigener Server. Über `127.0.0.1` kommt nur dieser PC, über die Heimnetz-Adresse
  braucht jeder Endpunkt außer `access` und `pair` ein gekoppeltes Gerät. Anmelden, Abmelden und Geräte gehen dort nie.
