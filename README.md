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

Jeder Stand auf `main` wird nach bestandenen Tests automatisch veröffentlicht (`.github/workflows/pages.yml`). Pull Requests
laufen durch dieselben Tests, ohne Veröffentlichung.

## Lernregeln

- Jede Karte beginnt in Level 1. Falsche Karten kommen in derselben Runde wieder, bis alle richtig sind.
- Nach Level 1 ist die Karte am nächsten Tag fällig, nach Level 2 in 7 Tagen. Nach Level 3 heißt sie "Sitzt" und kommt
  in 30 Tagen wieder, nach jeder weiteren richtigen Wiederholung in 90 Tagen.
- Eine falsche Antwort senkt Level 1 bis 3 nicht. Was saß und fällig falsch beantwortet wird, geht zurück auf Level 3 und
  bleibt fällig. Richtig in derselben Runde, sitzt es wieder und kommt in 30 Tagen.
- Freies Üben ändert nichts. Gelernte Karten aus älteren Ständen haben keinen Termin und kommen nicht von selbst wieder.
- **Termin ändern:** Beim Bearbeiten einer Karte steht "Nächster Termin" (heute bis in 365 Tagen), auch ohne Assistent.
  Das Level bleibt. Vorziehen beschleunigt nichts: Richtig vor dem Termin der festen Regel, behält die Karte ihr Level und
  kommt an diesem Termin wieder.
- In der Runde stehen Bild und deutsches Wort immer zusammen da, gesucht ist das portugiesische.
- Akzente, Artikel, Großschreibung und Satzzeichen sind egal. Trifft die Antwort mit ihren Akzenten genau ein anderes
  Wort der eigenen Karten ("avó" statt "avô"), gilt sie als richtig, und die App weist darauf hin.

## Aufbau

Unten liegt eine Leiste mit drei Knöpfen:

- **Vokabeln:** die Startseite mit "Heute", "Neues Wort", "Foto wird Karte" und den Gruppen. Der Ring um das Bild einer Gruppe
  zeigt, wie weit ihre Karten im Schnitt sind. Ein Tipp auf den Namen öffnet Karten und Level.
- **Assistent** (Mitte): schmal der Chat, dort steht auch "Mit Ana reden" (nur am PC). Breit steht der Chat schon rechts,
  dann führt der Knopf zu Ana. Fehlt das Programm auf dem PC, fehlt auch der Knopf.
- **Üben:** Memory, Überlebens-Spiel, ganze Sätze, eigene Fehler, darunter Fortschritt, Lernakte, Handy verbinden, Sicherung.

In einer Runde, einem Spiel und einem Formular ist die Leiste weg. Der Assistent steht dann oben in der Kopfzeile.

## Memory

Unter "Üben", auch ohne Assistenten. Wählbar: alle Karten oder eine Gruppe, 12, 20 oder 40 Karten. Gibt es
weniger, spielen alle mit, unter 4 kommt ein Hinweis. Mit spielen nur Karten mit Bild, Emoji oder Video, gleiche Wörter
und gleiche Bilder nur einmal.

- **Einprägen:** Alle Karten liegen offen, nur mit Bild. 10 Sekunden bis 12 Karten, 16 bis 20, 30 darüber. "Ich bin
  bereit" beendet das früher. Lädt ein Bild nicht, steht dort das deutsche Wort.
- **Suchen:** Die Karten drehen sich um, ein portugiesisches Wort erscheint und wird vorgelesen. Antippen, wo es war.
  Richtig bleibt offen. Falsch zeigt kurz die eigene Karte, das Wort bleibt. Nach dem zweiten Fehlgriff zeigt die App die
  richtige Karte und stellt das Wort ans Ende.
- **Ergebnis:** beim ersten Griff gefunden (nur Wörter ganz ohne Fehlgriff), Fehlgriffe, beste Serie und die Wörter zum
  Nachhören.
- **Lernstand:** Level und Termine ändern sich nie. Die letzten 50 beendeten Spiele stehen unter `games`, ein
  abgebrochenes nicht. Der Assistent liest sie mit `getGames`, der Tagesplan bekommt die letzten Fehlgriffe als schwachen
  Hinweis.

Die Regeln stehen in `app/js/memory.js`.

## Wortvorschläge

Beim Anlegen einer Karte reicht ein Wort, die App schlägt das andere vor. Quelle sind die Übersetzungstabellen im
deutschen Wiktionary (CC BY-SA). Für Redewendungen und seltenere Wörter gibt es oft keinen Eintrag.
Das gesuchte Wort geht dabei an Wiktionary.

## Woher die Bilder kommen

- Fotos: Wikipedia und Wikimedia Commons, mit Urheber und Lizenz am Bild.
- Zeichnungen: [ARASAAC](https://arasaac.org), Urheber Sergio Palao, Eigentum der Regierung von Aragón, Lizenz CC BY-NC-SA.
  Sie helfen bei Verben, Familie und Zeit. **Nur nicht kommerziell:** Würde die App je verkauft, müssten sie raus.

## Wörter aus dem Alltag

"Neues Wort" auf der Startseite legt die Karte in der Gruppe "Alltag" an. Das Bild kommt von der Kamera oder aus den
freien Bildern, die die App vorschlägt, sobald beide Wörter da sind (der deutsche Begriff geht dabei an Wikimedia,
das portugiesische Wort an ARASAAC). Bei Wörtern mit Artikel stehen Fotos vorn, bei allen anderen Zeichnungen.
Eigene Fotos werden verkleinert und bleiben auf dem Gerät, mit dem Programm auf dem PC liegen sie dort. Die zwei
Ausnahmen sind "Foto wird Karte" und ein Foto, das man im Chat anhängt (siehe unten).

## Lernakte

Unter "Üben", auch ohne Assistenten. Oben die Zahlen aus dem Protokoll (Antworten, Anteil richtig, Karten je
Level, häufigste Fehler), darunter Einträge nach den Themen Fehler, Fortschritt, Alltag, Ziele und Sonstiges. Man kann sie
hinzufügen, ändern und löschen. Sie liegen im Lernstand (`notes`), also auch in der Sicherung und auf beiden Geräten.
Höchstens 60 Einträge zu je 300 Zeichen. Ist sie voll, fällt der älteste Eintrag des Assistenten weg, nie einer des
Nutzers. Frühere Notizen stehen unter "Sonstiges" und gelten als vom Assistenten.

## Fortschritt: Wie viel Alltagssprache kannst du schon?

Die Ansicht zeigt, welchen Anteil der brasilianischen Alltagssprache deine Karten abdecken, getrennt nach "sitzt" und
"im Lernen", dazu den Verlauf und die zehn häufigsten Wörter ohne Karte. Angemeldet legt der Assistent daraus kurze Sätze
an, sonst öffnet ein Tipp das Formular. Sie funktioniert auch offline.

- Jede Wortform zählt einzeln, Akzente zählen mit, der Artikel am Anfang einer Karte nicht. Regeln: `app/js/coverage.js`.
- Die Zahlen stammen aus [FrequencyWords](https://github.com/hermitdave/FrequencyWords), gezählt aus Film-Untertiteln,
  Lizenz CC BY-SA 4.0. Das ist eine Näherung an echte Gespräche, und bekannte Wörter heißen nicht volles Verstehen.
- `tools/make_frequency.mjs` erzeugt `app/js/haeufig.js` neu, samt der Liste nie vorgeschlagener Wörter.

## Einstufung und Lernplan

Solange es kein Profil gibt, hat die Startseite den Bereich "Wo stehst du?". Später steht "Neu einstufen" auf der Seite
"Lernakte", und der Assistent kann sie im Chat starten.

- **Fragen:** warum du lernst, für wen oder welche Situationen, Minuten am Tag (5, 10, 20, 30) und die eigene
  Einschätzung ("Noch nichts", A1, A2, B1, B2).
- **Kurztest** (nur mit dem Assistenten): zehn Aufgaben in drei Blöcken (4, 3, 3): Wort verstehen, Wort nennen, Satz
  schreiben, kurzen Text verstehen. Jede hat "Weiß ich nicht". Das Niveau wechselt je Block höchstens um eine Stufe, auch
  das Ergebnis liegt höchstens eine Stufe neben dem letzten Block.
- **Ergebnis:** A0 bis B2, "sicher" oder "ungefähr", Begründung, bis zu drei Stärken und Lücken. Eine Schätzung für
  Wortschatz, Lesen und Schreiben, kein Sprachtest. Du kannst das Niveau ändern, dann gilt es als selbst gewählt.
- **Lernplan:** vier Wochen mit Titel, Ziel, einem Grammatikpunkt und 5 bis 8 neuen Wörtern. Karten werden sie erst nach
  "Diese Karten anlegen". Ab Tag 29 schlägt die App "Neu einstufen" vor.
- **Gespeichert** wird erst am Ende (`profile` im Lernstand, auch in der Sicherung). Abbruch oder Fehler ändert nichts.
  Level, Termine und Protokoll der Karten ändert die Einstufung nie.
- **Wirkung:** Tagesplan, Auswertung, Satzsituationen und Chat bekommen Niveau, Lernzweck und laufende Woche als Daten.
  Die Tagesrunde hat höchstens 8 Karten bei 5 Minuten, 12 bei 10, sonst 20.
- **Ohne Assistenten:** nur die Fragen und die eigene Einschätzung, ohne Lernplan.
- **An OpenAI gehen** die Antworten auf die Fragen, die Antworten im Kurztest und die portugiesischen Wörter der Karten,
  danach das Profil mit den oben genannten Anfragen. Namen und Adressen gehören nicht hinein.

Der Text für das Modell steht allein in `app/js/placement-skill.js`, die festen Regeln in `app/js/profile.js`.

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
auf jeder Seite da: ab 704 Pixel Breite als Spalte rechts, schmaler über den Knopf "Assistent" in der Leiste unten. Beenden mit Strg+C, das meldet auch ab.
Ohne dieses Programm fehlt alles, was ChatGPT braucht: Chat, Tagesplan, Erklärungen, ganze Sätze, Überlebens-Spiel, "Foto wird Karte" und Kurztest. Karten, Lernen, Memory und Fortschritt gehen auch so.

- **Karten anlegen:** "Ich reise bald nach Rio, leg mir eine Gruppe dazu an." Der Assistent sucht Wörter und freie
  Bilder und legt alles an. "Rückgängig" nimmt den ganzen Auftrag zurück, solange die Seite offen ist.
- **Fragen und üben:** Er erklärt Fehler aus den echten Antworten und startet Lernrunden. "Tipps zu meinen Fehlern"
  ist ein fertiger Auftrag dafür.
- **Foto anhängen:** "Foto" neben dem Textfeld, ein Foto je Nachricht, mit Vorschau und "Entfernen", auch ohne Text. Er
  sieht es und legt auf Wunsch Karten an. Geht es um genau einen Gegenstand, kann die Karte das Foto bekommen, sonst sucht
  er freie Bilder. Gespeichert wird das Foto erst, wenn eine Karte es benutzt. Für Rückfragen bleibt es im Gespräch, bis
  ein neues kommt oder die Nachricht aus dem Verlauf fällt. Personen werden nicht erkannt oder benannt.
- **Termine:** "Frag mich die Essenswörter vor Freitag noch einmal" setzt Termine. Das Level ändert er nie.
- **Lernakte:** Er liest, ergänzt und ändert sie. Die Einträge des Nutzers ändert er nur nach Rückfrage, Löschen immer.
- **Löschen** nur nach einer Rückfrage je Karte, Gruppe oder Eintrag. Ändert ein Auftrag mehr als 10 vorhandene Karten,
  fragt die App vorher einmal. Bei Nein bleiben sie, Neues entsteht trotzdem.
- **Abbruch oder Fehler:** Dann ist nichts geändert. Ein Auftrag kommt erst am Ende als Ganzes in den Lernstand.
- **Grenzen je Auftrag:** 40 Karten und 24 Anfragen an das Modell (`app/js/agent.js`).
- **An OpenAI gehen** die Nachrichten im Chat und was der Assistent dafür liest: Gruppen, Karten mit Level und
  Fälligkeit, Fehler, Antworten, Sätze, Memory-Spiele, Gespräche mit Ana, die Lernakte und das Profil aus der Einstufung samt Antworten im
  Kurztest. Von den eigenen Bildern nur ein Foto, das man im
  Chat anhängt (höchstens 1024 Pixel, bei Rückfragen geht es erneut mit) oder über "Foto wird Karte" auswählt (höchstens 768 Pixel),
  beides neu gezeichnet und ohne Aufnahmeort. Suchbegriffe für Bilder gehen an Wikimedia und ARASAAC.
  Die Anfragen nutzen das Kontingent des ChatGPT-Abos.
- **Auch von selbst:** Sobald man angemeldet ist, gehen beim ersten Öffnen am Tag (Tagesplan), nach falschen Antworten
  (Erklärung) und nach einer Runde mit Fehlern (Auswertung) Karten, Antworten, Sätze, Memory-Fehlgriffe, Lernakte und
  Profil an OpenAI, ohne dass man etwas antippt.
- **Modell:** fest das günstigste, GPT-6 Luna (`MODEL` in `tools/coach/modell.mjs`). Fehlt es, kommt eine Meldung und
  es wird kein anderes genommen.
- **Zugangsdaten** bleiben im Arbeitsspeicher. Nach einem Neustart ist eine neue Anmeldung nötig.
- **Kennungen:** `~/.portugues-trainer/coach.json` enthält drei nicht geheime Kennungen: dieser PC, die Verbindung zu
  ChatGPT und das Konto dazu. Für ein anderes Konto diese Datei löschen und neu anmelden.
- Technik: [Sign in with ChatGPT für lokale Projekte](https://developers.openai.com/siwc/token-sharing-open-source).

## Tagesplan, Erklärung und Auswertung

Nur mit dem Programm auf dem PC und angemeldet. Sonst bleibt alles wie ohne Assistent.

- **Heute:** Beim ersten Öffnen am Tag schlägt der Assistent oben auf der Startseite eine Runde vor, mit kurzem Grund.
  "Los" startet sie, "Neu planen" fragt noch einmal. Ganz geschafft steht dort "Für heute geschafft". PC und Handy zeigen
  denselben Plan (`plan` im Lernstand). Haben beide gleichzeitig geplant, gilt der zuerst gespeicherte.
- **Zur Wahl** stehen nur fällige Karten und Karten mit Fehlern, höchstens 120. Eine Runde hat 5 bis 20 davon, mit einem
  Profil bei wenig Zeit weniger (siehe "Einstufung und Lernplan"). Die App
  prüft die Antwort, fragt bei Unbrauchbarem einmal neu und meldet dann "Nochmal versuchen". Ist nichts fällig und gab es
  keine Fehler, wird nicht gefragt.
- **Beim Üben:** Nach einer falschen Antwort kommt unter "Weiter" eine kurze Erklärung nach, auch in Runden ohne Plan.
  Weitergehen bricht sie ab. Gleiche Karte und gleiche Eingabe werden nicht neu gefragt, solange die Seite offen ist.
- **Nach der Runde:** Gab es Fehler, folgt eine Auswertung. Sie schreibt bis zu drei Einträge in die Lernakte oder ersetzt
  eigene, nie die des Nutzers. Für Karten der Runde kann sie Termine setzen (1 bis 60 Tage): Sie gelten sofort, die
  Auswertung zeigt sie mit "Rückgängig". Dazu bis zu drei Vorschläge für Karten. "Diese Karten anlegen" gibt den Auftrag an
  den Chat, mit Bildern und "Rückgängig".
- Tagesplan, Auswertung und Satzübungen richten sich nach der Lernakte. Im Chat geht auch "merk dir, dass ich im März reise".
- Level und richtig oder falsch entscheidet weiter nur `learn.js`. Die Erklärung ist nur Text.

## Ganze Sätze üben

Mit dem Programm auf dem PC steht unter "Üben" auch "Ganze Sätze". Es gibt fünf Alltagssituationen auf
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

## Überlebens-Spiel

Nur mit dem Programm auf dem PC und angemeldet. Drei Szenen: "Am Esstisch" bedient dich Vovó, "In der Bäckerei" eine
Verkäuferin, "Im Bus" hilft dir die Busfahrerin. Du hast nacheinander fünf Bedürfnisse und drei Herzen. Du schreibst
einen Satz und wirst beim Wort genommen.
In der Bäckerei zählt auch die Menge: Wer 40 Brötchen sagt, bekommt 40 Brötchen.

- Bringt sie das Richtige, geht es weiter und du siehst das Urteil zu deinem Satz. Sonst siehst du, was bei ihr ankam,
  verlierst ein Herz und versuchst es noch einmal. Grammatikfehler kosten kein Herz.
- Ohne Herzen kippst du vom Stuhl, verschwindest unter Brötchen oder landest an der Endstation bei den Kühen. Am Ende
  steht je Bedürfnis dein Satz mit der Verbesserung.
- Die geprüften Sätze kommen in den Lernstand wie bei "Ganze Sätze". Level und Termine bleiben, das Spiel selbst wird
  nicht gespeichert.
- `node tools/szene_messen.mjs esstisch` (oder `baeckerei`, `bus`) misst mit dem echten Modell, ob die Figur den Lerner beim
  Wort nimmt, ohne etwas zu speichern.

## Mit Ana reden

Ana ist eine KI-Lehrerin mit Stimme und Gesicht. Der Weg führt über "Assistent" in der Leiste, nur am PC selbst mit dem Programm und angemeldet.
Am Handy fehlt ohne `https` das Mikrofon.

- **Vorher:** Die App wählt fünf bis acht fällige oder oft falsche Karten. Ana richtet sich nach Niveau, Lernplan und Lernakte.
- **Dabei:** Sie stellt kleine Fragen und verbessert Fehler. "Gesagt" und "Richtig" stehen unter dem Bild.
- **Danach:** Der Text des Gesprächs wird gespeichert, kein Ton. Der Assistent wertet ihn aus, ergänzt die Lernakte, setzt Termine mit "Rückgängig" und schlägt Karten
  vor, auf Wunsch als eigene Gruppe. Level ändert ein Gespräch nie.
- **Frühere Gespräche** (die letzten 100) lassen sich ansehen und löschen. Im Chat geht auch "leg mir Karten aus dem letzten Gespräch mit Ana an".
- **Grenzen:** 5 Minuten je Gespräch, im Kalendermonat höchstens 10 Gespräche und 3 USD (`LIMIT` in `tools/coach/ana.mjs`). Gezählt wird in `~/.portugues-trainer/ana.json`.
  Der Betrag ist aus dem gemeldeten Verbrauch gerechnet, die echte Rechnung steht bei Google. Kommt keine Meldung, zählt der vorgemerkte
  Betrag von 0,35 USD. Deshalb zeigt die App am Monatsanfang nur 8 Gespräche an.
- **Verlass dich nicht auf jede Verbesserung:** Im Test mit einer Computerstimme verbesserte Ana 4 von 6 eingebauten Fehlern, richtige Sätze ließ sie in Ruhe. Einmal war
  ihre Verbesserung selbst falsch ("vou" statt "fui" nach "ontem"). Manche Fehler hört
  die Spracherkennung nicht. Eine Note für die Aussprache gibt es deshalb nicht.
- **An Google gehen** deine Stimme, die gewählten Wörter samt falscher Eingaben, bis zu sechs Einträge der Lernakte (ohne "Sonstiges") und das Profil (Niveau, wofür und warum du lernst, laufende Lernwoche). Im Gratis-Tarif darf Google das zur Verbesserung seiner Produkte nutzen. **An Simli** geht Anas Stimme.
  **An OpenAI** gehen danach zur Auswertung die Mitschrift, die Karten, die ganze Lernakte und das Profil.

Einrichten, einmalig:

1. Schlüssel von [Google AI Studio](https://aistudio.google.com/apikey) und für das Gesicht von [Simli](https://app.simli.com) anlegen.
2. In eine Datei `.env` im Ordner über diesem Repo schreiben: `GEMINI_GRATIS_KEY=...` und `SIMLI_API_KEY=...`. Umgebungsvariablen gehen auch.
3. Für das Gesicht in `tools/gesicht` einmal `npm ci --ignore-scripts` ausführen. Ohne diesen Schritt ist Ana nur zu hören.

Eine bessere Stimme oder ein anderes Modell wird in `VOICE` in `tools/coach/ana.mjs` eingetragen, mit den Preisen dazu. Ein anderer Anbieter braucht eine neue Verbindung in
`app/js/voice.js` (Stimme) oder `tools/gesicht/gesicht.js` (Gesicht).

## Gemeinsamer Lernstand

Kommt die App vom Programm, liegt der Lernstand auf dem PC und gilt für PC und Handy, auch ohne `--heimnetz`.

- **Umzug am PC:** Beim ersten Öffnen unter http://localhost:8765/ übernimmt das Programm den Stand aus diesem Browser.
  Dort bleibt er als Reserve liegen, wird aber nicht mehr weitergeführt.
- **Beide Geräte gleichzeitig:** Jede Änderung setzt auf dem neuesten Stand auf, auch ein Auftrag des Assistenten.
  Ändern beide dieselbe Karte, fragt die App nach. Eine offene Seite zeigt Neues, sobald man zu ihr zurückkehrt.
- **Ordner `~/.portugues-trainer`:** `stand.json` (Lernstand), `fotos/`, `geraete.json` (verbundene Geräte, vom Zugang nur
  der Hash) und `sicherung-….json`. Eine Sicherungskopie entsteht beim Umzug, vor jedem "Wiederherstellen" und vor der ersten
  Änderung am Tag (`sicherung-tag-….json`, die letzten 14 bleiben).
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
Nach 90 Tagen ohne Nutzung braucht ein Gerät einen neuen Code.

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
| `app/js/images.js` | freie Bilder von Wikimedia, Zeichnungen von ARASAAC |
| `app/js/app.js`, `dom.js`, `theme.js` | Oberfläche. Die Seite erlaubt nur Skripte aus `app/` (`index.html`) |
| `app/sw.js` | Offline-Betrieb: erst das Netz, nach 4 Sekunden ohne Antwort die gespeicherte Fassung |
| `app/js/memory.js` | Memory: Regeln ohne Oberfläche und Zeitgeber |
| `app/js/memory-view.js` | Memory: Auswahl und Spiel |
| `app/js/agent.js` | Assistent: Ablauf und Werkzeuge |
| `app/js/changes.js` | Änderungen eines Auftrags übernehmen und zurücknehmen |
| `app/js/record-view.js` | Seite "Lernakte" |
| `app/js/chat.js` | Chat |
| `app/js/ask.js` | strukturierte Antworten vom Modell: prüfen, einmal wiederholen |
| `app/js/plan.js` | Tagesplan: Kandidaten, Anfrage, einmal am Tag |
| `app/js/review.js` | Erklärung eines Fehlers, Auswertung nach der Runde |
| `app/js/tutor-view.js` | Oberfläche dazu |
| `app/js/photo.js` | Foto wird Karte: Anfrage, Prüfung, vorhandene Karte erkennen |
| `app/js/photo-view.js` | Oberfläche dazu |
| `app/js/sentences.js` | ganze Sätze: Anfragen an das Modell, Prüfung der Antworten, Runde |
| `app/js/sentences-view.js` | Oberfläche der Satzübung und des Satztests |
| `app/js/satztest.js` | 20 Testsätze und Auswertung |
| `app/js/scene.js` | Überlebens-Spiel: Anfrage an die Figur, Spielregeln und Mengentexte ohne Oberfläche |
| `app/js/scenes.js` | die Szenen als Daten: Figur, Handlungen, Bedürfnisse |
| `app/js/scene-view.js` | Oberfläche dazu |
| `app/js/talk.js` | Mit Ana reden: Anweisung, Wortwahl, Mitschrift, Auswertung |
| `app/js/voice.js`, `sound.js`, `microphone.js` | Verbindung zur Stimme und Umrechnen des Tons |
| `app/js/talk-view.js` | Oberfläche dazu |
| `app/js/coverage.js`, `haeufig.js` | Abdeckung der Alltagssprache: Rechnung und Wortliste |
| `app/js/progress-view.js` | Ansicht "Fortschritt" |
| `app/js/profile.js` | Einstufung: feste Regeln für Niveau, Wochen und Tagesrunde |
| `app/js/placement.js` | Kurztest: Anfragen an das Modell, Prüfung der Antworten, Ablauf |
| `app/js/placement-skill.js` | der Text für das Modell |
| `app/js/placement-view.js` | Oberfläche der Einstufung, auch ohne Assistenten |
| `app/js/coach.js` | Verbindung zum lokalen Programm |
| `tools/coach/server.mjs` | Programm auf dem PC: Start, Zugriffsregeln, Endpunkte |
| `tools/coach/stand.mjs`, `datei.mjs` | gemeinsamer Lernstand und Fotos als Dateien |
| `tools/coach/geraete.mjs`, `netz.mjs` | Kopplung und Adresse im Heimnetz |
| `tools/coach/anmeldung.mjs`, `modell.mjs` | Anmeldung bei ChatGPT und Anfragen an das Modell |
| `tools/coach/ana.mjs` | Zugänge für Ana, Grenze für Gespräche und Kosten |
| `tools/gesicht/` | Anas Gesicht, eigene Pakete |
| `tools/coach/fehler.mjs` | Fehlermeldungen ohne Geheimnisse, Zeitgrenze für Anfragen nach außen |
| `tools/make_seed.mjs`, `check_words.mjs` | erzeugt die Startkarten samt Bildnachweis, vergleicht sie mit Wiktionary |
| `tools/make_frequency.mjs` | erzeugt die Liste der häufigsten Wörter |
| `tools/szene_messen.mjs` | misst eine Spielszene mit festen Sätzen am echten Modell |
| `tools/make_icons.py` | erzeugt die App-Symbole |

## Wie der Assistent arbeitet

- **Schleife:** `agent.js` schickt Nachricht und Werkzeuge an das Modell, führt dessen Aufrufe aus und wiederholt das,
  bis eine Antwort kommt. Das passiert auf einer Kopie des Lernstands.
- **Werkzeuge:** eine Auswahl der `commands` (`description`, `params`, `run(state, args)`), dazu Bildersuche und
  Lernrunde. Parameter werden vor dem Ausführen geprüft. Bilder wählt das Modell nur per Kennung aus der Suche.
  Die Lernakte darf es lesen und ändern (`getNotes`, `addNote`, `editNote`). Vor dem Löschen (`removeNote`) und vor
  Änderungen an Einträgen des Nutzers fragt die App.
  Termine setzt es mit `setDue`. Tagesplan speichern ist kein Werkzeug.
- **Einzelfragen:** Plan, Erklärung, Auswertung, Sätze und Foto sind je eine Anfrage mit genau einem Werkzeug (`ask.js`).
  Die App prüft jedes Feld, bevor sie etwas zeigt oder speichert.
- **Anbieter:** steckt hinter einer Funktion, `ask({ instructions, input, tools }, signal)` in `chat.js`. Sie liefert
  die Ausgabe des Modells in der Form der OpenAI Responses API. Für einen anderen Anbieter wird nur sie getauscht.
- **Schlüssel:** Der Zugangsschlüssel des Anbieters gehört auf einen kleinen Server, nie in die App.
- **Regeln:** Level und richtig oder falsch entscheidet nur `learn.js`. `submitAnswer` ist kein Werkzeug. Termine setzt
  `learn.js` nach festen Abständen; Assistent und Nutzer dürfen sie ändern, `rise` merkt sich den Termin der festen Regel.

## Wie der gemeinsame Lernstand arbeitet

- **Eine Tür:** Alle Änderungen laufen über `update(action)` in `store.js`. `action` arbeitet auf einer Kopie, die erst
  nach dem Speichern gilt.
- **Nummer:** Jeder gespeicherte Stand hat eine zufällige Nummer. `POST /coach/save` schreibt nur, wenn die Seite die
  aktuelle kennt, sonst kommt 409. Dann holt `store.js` den frischen Stand und führt dieselbe `action` noch einmal aus.
- **Offene Formulare:** Übernommen werden nur geänderte Felder (`changes.js`), `due` und `rise` nur zusammen. Hat ein anderes Gerät dasselbe Feld
  geändert, bleibt das Formular mit einem Hinweis offen.
- **Zugriff:** Je Adresse läuft ein eigener Server. Über `127.0.0.1` kommt nur dieser PC, über die Heimnetz-Adresse
  braucht jeder Endpunkt außer `access` und `pair` ein gekoppeltes Gerät. Anmelden, Abmelden und Geräte gehen dort nie.
