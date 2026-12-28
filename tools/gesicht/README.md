# Coach-Test: mit einem lebensechten Gesicht reden

Kleiner Test am PC, getrennt vom Trainer. Er beantwortet eine Frage: Fühlt sich ein Gespräch mit Stimme und Gesicht gut
genug an, um den Coach richtig zu bauen? Er kennt weder Karten noch Lernstand und speichert nichts.

## Einmal einrichten

1. **Stimme:** einen Schlüssel aus [Google AI Studio](https://aistudio.google.com/apikey). Hängt am Projekt eine
   Abrechnung, kostet jedes Gespräch etwas (siehe "Obergrenze"). Ohne Abrechnung bleibt es beim Gratis-Tarif.
2. **Gesicht:** Bei [Simli](https://app.simli.com) ein Konto im Gratis-Tarif anlegen (laut Preisseite 50 Minuten im Monat,
   Stand 28.12.2026) und den API-Schlüssel kopieren. Keinen Tarif kaufen. Ohne diesen Schlüssel läuft nur die Stimme.
3. Beide in eine `.env`-Datei außerhalb dieses Repos eintragen:

```
GEMINI_GRATIS_KEY=...
SIMLI_API_KEY=...
```

4. In diesem Ordner `npm ci --ignore-scripts` ausführen.

## Starten

```
node --env-file=<Pfad zur .env> tools/gesicht/server.mjs
```

Dann http://localhost:8770/ in Chrome öffnen, Kopfhörer aufsetzen, "Gespräch starten". Ein Gespräch endet nach 5 Minuten
von selbst. Unter dem Gesicht steht, wie lange Stimme und Gesicht nach deinem Satz auf sich warten lassen (ungefähr).

## Obergrenze

Höchstens 7 Gespräche, damit der Test unter 2 USD bleibt (Nutzerentscheidung 2026-12-28). Volle 5 Minuten kosten
hochgerechnet rund 0,25 USD: Gemini berechnet den bisherigen Verlauf bei jeder Antwort neu. Gemessen am 28.12.2026 mit
`gemini-live-1`: 55 Sekunden mit vier Antworten, rund 0,02 USD. Gezählt wird jeder Start in `~/.portugues-trainer/coach-test.json`, auch ein gescheiterter. Das ist eine
Bremse in diesem Programm, keine Sperre bei Google.

## Was wohin geht

- Deine Stimme an Google. Im bezahlten Tarif nutzt Google sie laut Preisseite nicht zur Verbesserung seiner Produkte, im
  Gratis-Tarif schon.
- Anas Stimme an Simli, daraus entsteht das Video.
- Die Schlüssel bleiben im Programm. Die Seite bekommt nur Zugänge für ein einzelnes Gespräch.

## Dateien

`server.mjs` Zugänge, Seite und Anweisung an Ana, `seite.js` Gespräch, `ton.js` Tonformate, `mikro.js` Mikrofon.
`package.json` gilt nur für diesen Ordner: Der Trainer selbst braucht weiter keine Zusatzpakete.
