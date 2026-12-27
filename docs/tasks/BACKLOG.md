# Taskboard Português Trainer

| ID | Titel | Gehört zu | Warum nötig | Weiter, wenn | Status | Freigabe | Aufwand | Nächster Schritt |
|---|---|---|---|---|---|---|---|---|
| PT-1 | ChatGPT als Sprachcoach: erster Test am PC | - | - | - | OFFEN | wartet auf Freigabe | mittel | Vor dem Start die zwei Fragen im Abschnitt klären |

### PT-1: ChatGPT als Sprachcoach: erster Test am PC

Aufgenommen auf Wunsch des Nutzers. Geplant von: Claude Code, Modell Claude Sonnet 5.6 (claude-sonnet-5-6), 2026-12-27.

**Ziel und Nutzen:** Der Nutzer meldet sich mit dem eigenen ChatGPT-Abo an. ChatGPT liest die bisherigen Antworten,
erklärt Fehler, gibt Tipps und schlägt die Wörter für morgen vor. So lässt sich prüfen, ob der Coach beim Lernen hilft.

**Stand der Regeln bei OpenAI (gelesen am 2026-12-27, vor dem Bauen erneut prüfen):**

- Das Abo nutzen dürfen Open-Source-Programme und lokal laufende Programme. Für bezahlte oder im Internet betriebene
  Apps gibt es ein [Antragsformular](https://openai.com/form/sign-in-with-chatgpt-interest/).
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

**Vor dem Start klären (Nutzer):**

1. Hast du ein ChatGPT-Abo (Plus oder Pro), das du dafür nutzen willst? Die Antworten des Nutzers gehen dabei an OpenAI.
2. Soll das Projekt eine Open-Source-Lizenz bekommen? Heute ist der Code öffentlich, hat aber keine Lizenz.
