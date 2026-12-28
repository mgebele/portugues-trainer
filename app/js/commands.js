// Alle Aktionen der App an einer Stelle. Die Oberflaeche ruft sie auf;
// der Agent bekommt eine Auswahl davon als Werkzeuge (siehe agent.js).
// Jede Aktion nimmt und liefert reine JSON-Daten.
import { isCorrect, isDue, afterAnswer, normalize } from './learn.js';

export const MAX_NOTES = 20;
export const MAX_NOTE = 300; // Zeichen je Notiz

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function required(value, name) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${name} fehlt`);
  return text;
}

// Im Alltag gelernte Woerter landen ohne Umweg in der Gruppe "Alltag".
export const findEveryday = ({ groups }) => groups.find((g) => g.name === 'Alltag');
export const everydayGroup = (state) => findEveryday(state) ?? commands.addGroup.run(state, { name: 'Alltag' });

function findCard(state, id) {
  const card = state.cards.find((c) => c.id === id);
  if (!card) throw new Error(`Karte nicht gefunden: ${id}`);
  return card;
}

export const commands = {
  addGroup: {
    description: 'Neue Kartengruppe anlegen.',
    params: { name: 'string' },
    run(state, { name }) {
      const group = { id: newId(), name: required(name, 'Gruppenname') };
      state.groups.push(group);
      return group;
    },
  },

  removeGroup: {
    description: 'Gruppe samt ihrer Karten loeschen.',
    params: { groupId: 'string' },
    run(state, { groupId }) {
      state.groups = state.groups.filter((g) => g.id !== groupId);
      state.cards = state.cards.filter((c) => c.groupId !== groupId);
    },
  },

  saveCard: {
    description: 'Karte anlegen (ohne id) oder aendern (mit id). Der Lernstand bleibt beim Aendern erhalten.',
    params: { id: 'string?', groupId: 'string', pt: 'string', de: 'string', media: '{type, url|blobId}?', hint: 'boolean?' },
    run(state, { id, groupId, pt, de, media = null, hint = false }) {
      if (!state.groups.some((g) => g.id === groupId)) throw new Error('Gruppe nicht gefunden');
      const fields = { groupId, pt: required(pt, 'Portugiesisch'), de: required(de, 'Deutsch'), media, hint };
      if (id) return Object.assign(findCard(state, id), fields);
      const card = { id: newId(), ...fields, level: 1, due: 0 };
      state.cards.push(card);
      return card;
    },
  },

  removeCard: {
    description: 'Eine Karte loeschen.',
    params: { id: 'string' },
    run(state, { id }) {
      findCard(state, id);
      state.cards = state.cards.filter((c) => c.id !== id);
    },
  },

  submitAnswer: {
    description: 'Antwort pruefen, protokollieren und das Level nach den festen Regeln anpassen.',
    params: { cardId: 'string', answer: 'string' },
    run(state, { cardId, answer }, now = Date.now()) {
      const card = findCard(state, cardId);
      const correct = isCorrect(card.pt, answer);
      state.log.push({ t: now, cardId, pt: card.pt, answer, correct, level: card.level, due: isDue(card, now) });
      Object.assign(card, afterAnswer(card, correct, now));
      return { correct, card };
    },
  },

  logSentence: {
    description: 'Einen geprueften Satz festhalten. Aendert weder Level noch Faelligkeit.',
    params: { situation: 'string', answer: 'string', improved: 'string', understandable: 'boolean', correct: 'boolean', errors: '{found, right, why, thinking}[]', tip: 'string' },
    run(state, { situation, answer, improved, understandable, correct, errors, tip }, now = Date.now()) {
      // Aeltere Lernstaende haben das Feld noch nicht.
      (state.sentences ??= []).push({ t: now, situation, answer, improved, understandable, correct, errors, tip });
    },
  },

  getSentences: {
    description: 'Die letzten geuebten Saetze, neueste zuerst: Zeitpunkt, Aufgabe, Eingabe, verbesserter Satz, Urteil, Fehler.',
    params: { limit: 'number?' },
    run(state, { limit = 20 } = {}) {
      return (state.sentences ?? []).slice(-Math.max(1, limit)).reverse();
    },
  },

  getMistakes: {
    description: 'Karten mit den meisten Fehlern, samt den falschen Eingaben.',
    params: { limit: 'number?' },
    run(state, { limit = 20 } = {}) {
      const byCard = new Map();
      for (const entry of state.log) {
        if (entry.correct) continue;
        const item = byCard.get(entry.cardId) ?? { cardId: entry.cardId, wrong: 0, answers: [] };
        item.wrong += 1;
        item.answers.push(entry.answer);
        byCard.set(entry.cardId, item);
      }
      return [...byCard.values()]
        .flatMap((item) => {
          const card = state.cards.find((c) => c.id === item.cardId);
          return card ? [{ ...item, pt: card.pt, de: card.de, answers: item.answers.slice(-5) }] : [];
        })
        .sort((a, b) => b.wrong - a.wrong)
        .slice(0, limit);
    },
  },

  getAnswers: {
    description: 'Die letzten Antworten, neueste zuerst: Zeitpunkt, Karte, Eingabe, richtig oder falsch, Level davor.',
    params: { limit: 'number?' },
    run(state, { limit = 50 } = {}) {
      return state.log.slice(-Math.max(1, limit)).reverse()
        .map(({ t, cardId, pt, answer, correct, level }) => ({ t, cardId, pt, answer, correct, level }));
    },
  },

  getNotes: {
    description: 'Deine Notizen ueber den Lerner, neueste zuerst.',
    params: {},
    run(state) {
      return [...(state.notes ?? [])].reverse();
    },
  },

  addNote: {
    description: `Etwas ueber den Lerner fuer spaeter merken, z. B. eine Reise oder eine Schwaeche. Ein kurzer deutscher Satz, hoechstens ${MAX_NOTE} Zeichen.`,
    params: { text: 'string' },
    run(state, { text }, now = Date.now()) {
      const note = { id: newId(), t: now, text: required(text, 'Notiz') };
      if (note.text.length > MAX_NOTE) throw new Error(`Eine Notiz hat höchstens ${MAX_NOTE} Zeichen`);
      const same = (state.notes ?? []).find((n) => normalize(n.text) === normalize(note.text));
      if (same) return same;
      // Aeltere Lernstaende haben das Feld noch nicht. Die aeltesten fallen weg.
      state.notes = [...(state.notes ?? []), note].slice(-MAX_NOTES);
      return note;
    },
  },

  removeNote: {
    description: 'Eine Notiz loeschen.',
    params: { id: 'string' },
    run(state, { id }) {
      state.notes = (state.notes ?? []).filter((n) => n.id !== id);
    },
  },

  savePlan: {
    description: 'Die Runde fuer einen Tag festhalten. Gibt es fuer den Tag schon eine andere als die ersetzte, bleibt diese.',
    params: { day: 'string', title: 'string', reason: 'string', cardIds: 'string[]', replaces: 'number?' },
    run(state, { day, title, reason, cardIds, replaces }, now = Date.now()) {
      if (state.plan?.day !== day || state.plan.t === replaces) state.plan = { t: now, day, title, reason, cardIds, done: false };
      return state.plan;
    },
  },

  finishPlan: {
    description: 'Die Runde fuer heute ist geschafft.',
    params: { t: 'number' },
    run(state, { t }) {
      if (state.plan?.t === t) state.plan.done = true;
    },
  },

  snapshot: {
    description: 'Lernstand: Gruppen, Karten mit Level, haeufigste Fehler. Ohne Bilder.',
    params: {},
    run(state) {
      return {
        groups: state.groups,
        cards: state.cards.map(({ id, groupId, pt, de, level, due }) => ({ id, groupId, pt, de, level, due })),
        mistakes: commands.getMistakes.run(state),
      };
    },
  },
};
