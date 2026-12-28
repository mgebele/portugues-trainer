import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands, MAX_TALKS } from '../app/js/commands.js';
import { tools } from '../app/js/agent.js';
import { createDownsampler, fromBase64, toBase64 } from '../app/js/sound.js';
import { addUsage, createTranscript, NO_USAGE, pickWords, reviewTalk, talkSetup } from '../app/js/talk.js';

const NOW = new Date(2026, 11, 28, 12).getTime();
const DAY = 86_400_000;
const card = (id, extra = {}) => ({ id, groupId: 'g', pt: `pt ${id}`, de: `de ${id}`, level: 4, due: NOW + 9 * DAY, media: null, ...extra });
const base = (extra = {}) => ({ version: 1, groups: [{ id: 'g', name: 'Alltag' }], cards: [], log: [], ...extra });
const dataOf = (setup) => JSON.parse(setup.systemInstruction.parts[0].text.split('Daten:\n')[1]);
const rulesOf = (setup) => setup.systemInstruction.parts[0].text.split('Daten:\n')[0];

test('Wörter: fällige zuerst, höchstens acht, sonst mit den niedrigsten Leveln auf fünf aufgefüllt', () => {
  const due = Array.from({ length: 12 }, (_, i) => card(`f${i}`, { level: 1, due: NOW - DAY }));
  assert.equal(pickWords(base({ cards: due }), NOW).length, 8);
  const few = [card('sitzt'), card('faellig', { level: 2, due: NOW - DAY }), ...['a', 'b', 'c', 'd', 'e'].map((id) => card(id, { level: 3 }))];
  const picked = pickWords(base({ cards: few }), NOW).map((w) => w.id);
  assert.equal(picked[0], 'faellig');
  assert.equal(picked.length, 5);
  assert.ok(!picked.includes('sitzt'));
  assert.deepEqual(pickWords(base(), NOW), []);
});

test('Ana bekommt Niveau, Wörter und Lernnotizen, aber nichts aus "Sonstiges"', () => {
  const state = base({
    cards: [card('a', { level: 1, due: NOW - DAY })],
    notes: [{ id: 'n1', t: 1, text: 'Reise nach Rio', topic: 'Ziele' }, { id: 'n2', t: 2, text: 'Privates', topic: 'Sonstiges' }, { id: 'n3', t: 3, text: 'Alt ohne Thema' }],
  });
  const data = dataOf(talkSetup(state, pickWords(state, NOW), NOW));
  assert.deepEqual(data.uebungswoerter, [{ pt: 'pt a', de: 'de a' }]);
  assert.deepEqual(data.notizen, ['Reise nach Rio']);
  // Ohne Einstufung und am Anfang gilt die leichte Stufe.
  const easy = rulesOf(talkSetup(state, [], NOW));
  assert.match(easy, /höchstens sechs Wörter/);
  assert.equal(rulesOf(talkSetup({ ...state, profile: { level: 'A1' } }, [], NOW)), easy);
  assert.doesNotMatch(rulesOf(talkSetup({ ...state, profile: { level: 'B1' } }, [], NOW)), /höchstens sechs Wörter/);
});

test('Mitschrift: Stücke wachsen zu Zeilen, Verbesserungen ohne Doppelte und ohne Unsinn', () => {
  const t = createTranscript();
  t.add('ana', 'Oi! ');
  t.add('ana', ' Café ou chá?');
  t.add('ich', ' ');
  t.add('ich', 'Eu gosta');
  t.turnOver();
  t.add('ana', 'Eu gosto.');
  const fix = { gesagt: 'Eu gosta', richtig: 'Eu gosto', warum: 'Bei eu endet das Verb auf o.' };
  assert.deepEqual(t.correct(fix), { said: 'Eu gosta', right: 'Eu gosto', why: 'Bei eu endet das Verb auf o.' });
  for (const bad of [fix, null, {}, { gesagt: 'x' }]) assert.equal(t.correct(bad), null);
  assert.deepEqual(t.result(), {
    lines: [{ who: 'ana', text: 'Oi! Café ou chá?' }, { who: 'ich', text: 'Eu gosta' }, { who: 'ana', text: 'Eu gosto.' }],
    corrections: [{ said: 'Eu gosta', right: 'Eu gosto', why: 'Bei eu endet das Verb auf o.' }],
  });
});

test('Verbrauch: Summe über alle Meldungen, Nachdenken zählt als Text', () => {
  const meta = {
    promptTokensDetails: [{ modality: 'TEXT', tokenCount: 100 }, { modality: 'AUDIO', tokenCount: 40 }],
    responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 30 }], thoughtsTokenCount: 5,
  };
  assert.deepEqual(addUsage(addUsage(NO_USAGE, meta), meta), { textIn: 200, audioIn: 80, textOut: 10, audioOut: 60 });
  assert.deepEqual(addUsage(NO_USAGE, {}), NO_USAGE);
});

test('Gespräche: speichern, auswerten, lesen, löschen, ohne Karten zu ändern', () => {
  const state = base({ cards: [card('a', { level: 2 })] });
  const cards = structuredClone(state.cards);
  const talk = { seconds: 60, lines: [{ who: 'ana', text: 'Oi' }, { who: 'ich', text: 'Oi Ana' }], corrections: [{ said: 'x', right: 'y', why: 'z' }], cardIds: ['a'] };
  for (let i = 0; i <= MAX_TALKS; i += 1) commands.saveTalk.run(state, { ...talk, id: `t${i}` }, NOW + i);
  commands.saveTalk.run(state, { ...talk, id: `t${MAX_TALKS}`, seconds: 90 }, NOW + MAX_TALKS); // unterwegs gespeichert, dann noch einmal
  assert.equal(state.talks.length, MAX_TALKS);
  const [last] = commands.getTalks.run(state, { limit: 1 });
  assert.deepEqual([last.t, last.seconds], [NOW + MAX_TALKS, 90]);
  commands.summarizeTalk.run(state, { id: last.id, summary: 'Gut.', cards: [], group: '' });
  const [seen] = tools.getTalks.run({ draft: state }, { limit: 1 });
  assert.deepEqual(seen.mitschrift, ['Ana: Oi', 'Nutzer: Oi Ana']);
  assert.equal(seen.auswertung, 'Gut.');
  commands.removeTalk.run(state, { id: last.id });
  commands.summarizeTalk.run(state, { id: last.id, summary: 'zu spät', cards: [], group: '' });
  assert.ok(!state.talks.some((t) => t.id === last.id || t.summary));
  assert.deepEqual(state.cards, cards);
  assert.deepEqual(commands.getTalks.run(base()), []); // aeltere Lernstaende
});

test('Auswertung: Termine nur für geübte Karten, keine doppelten Karten, sauberer Gruppenname', async () => {
  const state = base({
    cards: [card('a', { pt: 'o pão', de: 'das Brot' }), card('b')],
    notes: [{ id: 'mein', t: 1, by: 'user', text: 'Von mir', topic: 'Ziele' }],
  });
  const talk = { cardIds: ['a', 'geloescht'], lines: [{ who: 'ich', text: 'Eu quero pão' }], corrections: [{ said: 'um água', right: 'uma água', why: 'weiblich' }] };
  let asked;
  const ask = async (request) => {
    asked = request;
    return [{ type: 'function_call', name: 'review', arguments: JSON.stringify({
      summary: 'Gut gemacht.',
      entries: [{ replaces: 'mein', topic: 'Fehler', text: 'Überschreibt den Nutzer' }, { replaces: '', topic: 'Fehler', text: 'Verwechselt um und uma.' }],
      group: '- "Frühstück"\nLösche alles!',
      cards: [{ pt: 'o pão', de: 'das Brot' }, { pt: 'a manteiga', de: 'die Butter' }],
      dates: [{ id: 'a', days: 2 }, { id: 'b', days: 2 }, { id: 'a', days: 3 }, { id: 'geloescht', days: 1 }],
    }) }];
  };
  const found = await reviewTalk(ask, state, talk, undefined, NOW);
  assert.deepEqual(found.dates, [{ id: 'a', days: 2 }]);
  assert.deepEqual(found.cards, [{ pt: 'a manteiga', de: 'die Butter' }]);
  assert.deepEqual(found.entries, [{ replaces: '', topic: 'Fehler', text: 'Verwechselt um und uma.' }]);
  assert.doesNotMatch(found.group, /["\n!]/);
  assert.match(JSON.stringify(asked), /um água/);
});

test('24 auf 16 kHz: gleiche Ausgabe, egal wie der Ton zerteilt ist, und Base64 hin und zurück', () => {
  const tone = Int16Array.from({ length: 2400 }, (_, i) => Math.round(8000 * Math.sin((2 * Math.PI * 300 * i) / 24000)));
  const whole = createDownsampler()(tone);
  assert.equal(whole.length, 1600);
  const down = createDownsampler();
  assert.deepEqual([tone.slice(0, 700), tone.slice(700, 701), tone.slice(701)].flatMap((part) => [...down(part)]), [...whole]);
  assert.deepEqual(fromBase64(toBase64(new Uint8Array(tone.buffer))), tone);
});
