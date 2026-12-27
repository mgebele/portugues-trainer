# Taskboard Português Trainer

| ID | Titel | Gehört zu | Warum nötig | Weiter, wenn | Status | Freigabe | Aufwand | Nächster Schritt |
|---|---|---|---|---|---|---|---|---|
| PT-1 | ChatGPT als Sprachcoach: erster Test am PC | - | - | du hast einmal Tipps mit dem günstigen Modell geholt | OFFEN (läuft mit echtem Konto, günstiges Modell noch nicht getestet) | freigegeben am 27.12.2026 | mittel | Nutzer startet das Programm neu und holt Tipps |
| PT-2 | Spielidee: Überlebens-Simulation mit Figur | - | - | du willst damit starten | PAUSIERT (Idee für später) | - | groß | Nach PT-1 eine Szene entwerfen |
| PT-3 | Spielidee: gegen andere spielen | - | - | du willst damit starten | PAUSIERT (Idee für später) | - | groß | Erst klären, welches Spiel sinnvoll ist |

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
GPT-6 Luna mit wenig Nachdenken, ohne Ausweichen. Offen: ob die Tipps damit gut genug sind.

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
