# Coach-Test: mit einem lebensechten Gesicht reden

Kleiner Test am PC, getrennt vom Trainer. Er beantwortet eine Frage: Fühlt sich ein Gespräch mit Stimme und Gesicht gut
genug an, um den Coach richtig zu bauen? Er kennt weder Karten noch Lernstand und speichert nichts.

## Einmal einrichten

1. **Stimme:** In [Google AI Studio](https://aistudio.google.com/apikey) einen Schlüssel in einem **neuen Projekt ohne
   Abrechnung** anlegen. Nur dann bleibt es beim Gratis-Tarif.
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

## Was wohin geht

- Deine Stimme an Google. Im Gratis-Tarif darf Google sie zur Verbesserung seiner Produkte nutzen.
- Anas Stimme an Simli, daraus entsteht das Video.
- Die Schlüssel bleiben im Programm. Die Seite bekommt nur Zugänge für ein einzelnes Gespräch.
- Steht der Gemini-Schlüssel noch unter einem anderen Namen in der `.env`, lehnt das Programm ihn ab: Er könnte zu einem
  Projekt mit Guthaben gehören. Ob ein Projekt wirklich ohne Abrechnung ist, kann es nicht prüfen.

## Dateien

`server.mjs` Zugänge, Seite und Anweisung an Ana, `seite.js` Gespräch, `ton.js` Tonformate, `mikro.js` Mikrofon.
`package.json` gilt nur für diesen Ordner: Der Trainer selbst braucht weiter keine Zusatzpakete.
