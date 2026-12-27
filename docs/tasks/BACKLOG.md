# Taskboard Português Trainer

| ID | Titel | Gehört zu | Warum nötig | Weiter, wenn | Status | Freigabe | Aufwand | Nächster Schritt |
|---|---|---|---|---|---|---|---|---|
| PT-1 | ChatGPT als Sprachcoach: erster Test am PC | - | - | - | ERLEDIGT (27.12.2026) | freigegeben am 27.12.2026 | mittel | - |
| PT-2 | Spielidee: Überlebens-Simulation mit Figur | - | - | du willst damit starten | PAUSIERT (Idee für später) | - | groß | Nach PT-1 eine Szene entwerfen |
| PT-3 | Spielidee: gegen andere spielen | - | - | du willst damit starten | PAUSIERT (Idee für später) | - | groß | Erst klären, welches Spiel sinnvoll ist |
| PT-4 | Agent als Zentrum der App: erste Stufe am PC | - | Der Coach antwortet bisher nur auf Knopfdruck. Der Nutzer will einen Agenten, der alles sieht und das Lernen steuert. | - | VORSCHLAG | wartet auf Freigabe | mittel | Nutzer entscheidet über das Konzept |

### PT-1: ChatGPT als Sprachcoach: erster Test am PC

Aufgenommen auf Wunsch des Nutzers. Geplant von: Claude Code, Modell Claude Sonnet 5.6 (claude-sonnet-5-6), 2026-12-27.

**Ziel und Nutzen:** Der Nutzer meldet sich mit dem eigenen ChatGPT-Abo an. ChatGPT liest die bisherigen Antworten,
erklärt Fehler, gibt Tipps und schlägt die Wörter für morgen vor. So lässt sich prüfen, ob der Coach beim Lernen hilft.

**Stand der Regeln bei OpenAI (gelesen am 2026-12-27, vor dem Bauen erneut prüfen):**

- Das Abo nutzen dürfen Open-Source-Programme, persönliche lokal laufende Projekte und ausgewählte private Apps.
  Für bezahlte oder im Internet betriebene Apps gibt es ein [Antragsformular](https://openai.com/form/sign-in-with-chatgpt-interest/).
- Die Anmeldung braucht ein kleines Programm auf dem PC, das auf `127.0.0.1` antwortet. Die Webseite auf dem Handy
  kann das allein nicht.
- Quellen: [Token sharing](https://developers.openai.com/siwc/token-sharing-open-source),
  [Cookbook](https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt).

**Betroffene Dateien:** neues lokales Programm unter `tools/coach/`, `app/js/commands.js` (`snapshot` als Eingabe),
`app/js/app.js` (ein Knopf und die Anzeige), README.

**Eingabe:** `commands.snapshot.run(state)` liefert `{ groups, cards: [{id, groupId, pt, de, level, due}], mistakes }`.
Die vollständigen Antworten stehen in `state.log`. Testkommando: `node --test` (am 2026-12-27: 16 Tests grün).

**Gehört nicht dazu:** die Version auf dem Handy, Spracheingabe, Bilder oder Videos erzeugen.
Zur Spracheingabe: Der Nutzer zweifelt, dass sie ohne LLM gut genug ist (2026-12-27).

**Goal:** Fertig, wenn am PC (1) die Anmeldung mit ChatGPT klappt, (2) nach Klick aus den echten Antworten Tipps und
eine Wortliste für morgen erscheinen, (3) die App ohne Anmeldung unverändert läuft, (4) kein Schlüssel oder Token im
Repo liegt und (5) `node --test` grün ist. Sonst Stopp nach 15 Runden.

**Größe:** mittel

**Schon entschieden:**

- Das LLM schlägt vor, Level und Fälligkeit entscheidet weiter `app/js/learn.js`. Grund: feste, prüfbare Regeln.
- Kein Zugangsschlüssel in der veröffentlichten App. Grund: Die Seite ist für jeden lesbar.
- Der Anbieter bleibt austauschbar. Für das Handy wäre Gemini mit kleinem Server möglich. Das kostet eventuell Geld
  und braucht vorher ein Ja des Nutzers.

**Darf selbst entscheiden:** Aufbau des lokalen Programms, Wortlaut der Anweisung an das LLM, Darstellung der Tipps.
Als Zusatzpaket nur das offizielle OpenAI-SDK, falls nötig.

**Vor dem Start klären (Nutzer):** Welches ChatGPT-Abo hast du und willst du dafür nutzen? Die Antworten aus der App
gehen dabei an OpenAI.

**Stand 2026-12-27:** Gebaut und mit nachgestellten OpenAI-Antworten getestet (31 Tests grün). Offen ist nur der Test
mit echtem Konto: Goal 1 und 2. Start: `node tools/coach/server.mjs`, dann http://localhost:8765/. Der Nutzer hat ein
ChatGPT-Plus-Abo.

**Test des Nutzers am 2026-12-27:** Anmeldung, Tipps und Wortliste funktionieren mit echtem Konto. Dabei lief GPT-6.3
Astra, weil das Programm das erste Modell der Liste nahm. Nutzerentscheidung: immer das günstigste Modell. Seitdem fest
GPT-6 Luna mit wenig Nachdenken, ohne Ausweichen. Urteil des Nutzers zu den Tipps damit: gut genug.

Ausgeführt von: Claude Code, claude-opus-5-6, Thinking unbekannt; Abnahme: Claude Code, claude-opus-5-6, Thinking hoch; Qualität: mittel, teures Modell gewählt und bei der Abnahme übersehen

### PT-2: Spielidee: Überlebens-Simulation mit Figur

Idee des Nutzers vom 2026-12-27. Notiert von: Claude Code, Modell Claude Sonnet 5.6 (claude-sonnet-5-6).

**Idee:** Eine Figur braucht etwas. Du musst es auf Portugiesisch sagen, z. B. dass du Durst hast und Wasser trinken
willst. Gelingt das nicht, passiert der Figur etwas, zum Beispiel verdurstet sie.

**Einschätzung (Empfehlung, keine Entscheidung):** Das übt selbst formulieren statt wiedererkennen. Ein LLM kann
bewerten, ob der Satz verständlich war, und erklären, was falsch war. Vorschlag: Bei Fehlern bringt die Figur erst das
Falsche, erst nach mehreren Versuchen geht es schief. Erster Schnitt: eine Szene am Esstisch mit fünf Bedürfnissen.

**Größe:** groß. **Vor dem Start:** Ja des Nutzers, Aufgabe genauer planen und Fragenprobe.

### PT-3: Spielidee: gegen andere spielen

Idee des Nutzers vom 2026-12-27, ausdrücklich für die Zukunft. Notiert von: Claude Code, Modell Claude Sonnet 5.6
(claude-sonnet-5-6).

**Idee:** Online gegen andere spielen, falls es ein sinnvolles Spiel dafür gibt.

**Einschätzung (Empfehlung, keine Entscheidung):** Online braucht einen Server und Konten und ist damit deutlich
aufwendiger. Billiger zum Ausprobieren wäre ein Duell zu zweit an einem Handy.

**Größe:** groß. **Vor dem Start:** Ja des Nutzers, Aufgabe genauer planen und Fragenprobe.

### PT-4: Agent als Zentrum der App: erste Stufe am PC

Vorschlag von: Claude Code, Modell Claude Opus 5.6 (claude-opus-5-6), 2026-12-27. Anlass: Wunsch des Nutzers, dass ein
Agent im Mittelpunkt steht, alles sieht und alles steuern kann. Ohne Agent bleibt die Basis nutzbar.

**Ablauf einer Lernrunde:**

1. App öffnen: Der Agent liest Karten, Antworten und seine Notizen und stellt die Runde für heute zusammen, mit einem
   Satz Begründung.
2. Üben: Prüfen läuft sofort und ohne KI. Bei einem Fehler kommt die Erklärung des Agenten nach, ohne aufzuhalten.
3. Nach der Runde: kurze Auswertung, Vorschläge für neue Karten, Notiz für das nächste Mal.
4. Jederzeit: Textfeld für Fragen und Aufträge, z. B. "leg mir 10 Wörter fürs Badezimmer an".

**Rechte:**

| Aktion | Agent |
|---|---|
| Alles lesen, Runde zusammenstellen, erklären, Notizen schreiben | darf er allein |
| Karten und Gruppen anlegen oder ändern | erst nach Antippen des Nutzers |
| Löschen | nur mit Rückfrage je Fall |
| Level, Fälligkeit und richtig/falsch | nie, das bleibt in `app/js/learn.js` |

**Aufbau:** Die Schleife des Agenten läuft in der App (`app/js/agent.js`), seine Werkzeuge sind die `commands`. Dazu
kommen Werkzeuge für Runde, Bildsuche und Notizen. Der Anbieter steckt hinter einer einzigen Funktion: am PC das lokale
Programm mit ChatGPT, am Handy später ein anderer. Notizen sind sichtbar und löschbar. Ohne Anbieter wählt `learn.js`
die Karten wie bisher.

**Erste Stufe (Goal):** Am PC (1) stellt der Agent eine Runde zusammen und begründet sie, (2) erklärt er einen Fehler
während der Runde, (3) schreibt er danach eine Notiz, die er beim nächsten Start nutzt, (4) schlägt er Karten vor, die
erst nach Antippen gespeichert werden, (5) läuft die App ohne Agent wie heute und (6) ist `node --test` grün. Sonst
Stopp nach 15 Runden.

**Größe:** mittel. **Gehört nicht dazu:** Handy, Sprache, Spiele (PT-2, PT-3).

**Schon entschieden:** fest GPT-6 Luna, kein Ausweichen auf teurere Modelle (Nutzer, 2026-12-27).

**Größtes Risiko:** Am Handy gibt es den Agenten damit noch nicht, und PC und Handy haben getrennte Lernstände.
**Vor dem Start:** Ja des Nutzers und Fragenprobe.
