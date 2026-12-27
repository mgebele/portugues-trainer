import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEntry, suggestPortuguese, suggestGerman } from '../app/js/dictionary.js';

// Aufbau wie auf de.wiktionary.org, gekuerzt.
const bank = `== Bank ({{Sprache|Deutsch}}) ==
=== {{Wortart|Substantiv|Deutsch}}, {{f}}, ''Bänke'' ===
{{Ü-Tabelle|1|G=[[Sitzgelegenheit]] für mehrere Personen|Ü-Liste=
*{{en}}: {{Ü|en|bench}}
*{{pt}}: {{Ü|pt|banco}} {{m}}
}}
=== {{Wortart|Substantiv|Deutsch}}, {{f}}, ''Banken'' ===
{{Ü-Tabelle|1|G=Geldinstitut|Ü-Liste=
*{{pt}}: {{Ü|pt|banco}} {{m}}, {{Ü|pt|casa bancária}} {{f}}
}}
== Bank ({{Sprache|Niederländisch}}) ==
*{{pt}}: {{Ü|pt|falsch}}`;

const page = (title, wikitext, index) => ({ title, index, revisions: [{ slots: { main: { content: wikitext } } }] });
const noun = (genus, ...translations) => `== x ({{Sprache|Deutsch}}) ==
=== {{Wortart|Substantiv|Deutsch}}, {{${genus}}} ===
{{Ü-Tabelle|1|G=Bedeutung|Ü-Liste=
*{{pt}}: ${translations.map((t) => `{{Ü|pt|${t}}}`).join(', ')}
}}`;

test('liest nur den deutschen Abschnitt, mit Artikel und Bedeutung', () => {
  const found = parseEntry(bank);
  assert.deepEqual(found.map((e) => e.pt), ['banco', 'banco', 'casa bancária']);
  assert.deepEqual(found[0], { pt: 'banco', ptArticle: 'o', article: 'die', region: '', gloss: 'Sitzgelegenheit für mehrere Personen', meaning: 1 });
});

test('Deutsch nach Portugiesisch: ohne deutschen Artikel, doppelte Woerter nur einmal', async () => {
  let asked;
  const found = await suggestPortuguese('die bank', async (host, params) => { asked = params.titles; return [page('Bank', bank)]; });
  assert.equal(asked, 'bank|Bank');
  assert.deepEqual(found.map((s) => s.value), ['o banco', 'a casa bancária']);
});

test('Brasilien zuerst, andere Laender zuletzt und beschriftet', async () => {
  const wikitext = `== Kühlschrank ({{Sprache|Deutsch}}) ==
=== {{Wortart|Substantiv|Deutsch}}, {{m}} ===
{{Ü-Tabelle|1|G=Gerät|Ü-Liste=
*{{pt}}: {{Ü|pt|refrigerador}} {{m}}; ''{{L|Angola}}:'' {{Ü|pt|geleira}} {{f}}; ''[[Brasilien]]:'' {{Ü|pt|geladeira}} {{f}}
}}`;
  const found = await suggestPortuguese('Kühlschrank', async () => [page('Kühlschrank', wikitext)]);
  assert.deepEqual(found.map((s) => s.value), ['a geladeira', 'o refrigerador', 'a geleira']);
  assert.equal(found[0].note, 'Brasilien · Gerät');
});

test('doppelte Woerter behalten den Platz des ersten Treffers', async () => {
  const get = async () => [page('essen', noun('n', 'comer', 'tomar', 'comer'))];
  assert.deepEqual((await suggestPortuguese('essen', get)).map((s) => s.value), ['comer', 'tomar']);
});

test('Portugiesisch nach Deutsch: nur exakt dieses Wort', async () => {
  const get = async () => [
    page('Adamsapfel', noun('m', 'maçã de Adão'), 1),
    page('Apfel', noun('m', 'maçã'), 2),
  ];
  assert.deepEqual((await suggestGerman('a maçã', get)).map((s) => s.value), ['der Apfel']);
});

test('Akzente unterscheiden avô und avó, ohne Akzent getippt geht trotzdem', async () => {
  const get = async () => [page('Oma', noun('f', 'avó'), 1), page('Opa', noun('m', 'avô'), 2)];
  assert.deepEqual((await suggestGerman('o avô', get)).map((s) => s.value), ['der Opa']);
  assert.deepEqual((await suggestGerman('avo', get)).map((s) => s.value), ['die Oma', 'der Opa']);
});

test('ohne Eintrag kommt eine leere Liste', async () => {
  assert.deepEqual(await suggestPortuguese('Gibtsnicht', async () => [{ title: 'Gibtsnicht', missing: true }]), []);
  assert.deepEqual(await suggestGerman('  ', async () => assert.fail('keine Anfrage noetig')), []);
});
