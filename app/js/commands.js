// Alle Aktionen der App an einer Stelle. Die Oberflaeche ruft sie auf;
// der Agent bekommt eine Auswahl davon als Werkzeuge (siehe agent.js).
// Jede Aktion nimmt und liefert reine JSON-Daten.
import { isCorrect, isDue, afterAnswer, normalize, termOf } from './learn.js';
import { LEVELS, profileData } from './profile.js';

export const MAX_NOTES = 60; // Eintraege der Lernakte
export const MAX_NOTE = 300; // Zeichen je Eintrag
export const TOPICS = ['Fehler', 'Fortschritt', 'Alltag', 'Ziele', 'Sonstiges'];
export const MAX_GAMES = 50; // Memory-Spiele im Lernstand
export const MAX_TALKS = 100; // Gespraeche mit Ana im Lernstand
// Aeltere Notizen haben weder Thema noch Herkunft: Sie stehen unter "Sonstiges" und gelten als vom Assistenten.
export const topicOf = (note) => (TOPICS.includes(note.topic) ? note.topic : 'Sonstiges');

// Ist die Lernakte zu voll, fallen die aeltesten Eintraege des Assistenten weg, nie die des Nutzers.
export function trimNotes(notes) {
  let over = notes.length - MAX_NOTES;
  return over > 0 ? [...notes].sort((a, b) => a.t - b.t).filter((n) => n.by === 'user' || over-- <= 0) : notes;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function required(value, name) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(`${name} fehlt`);
  return text;
}

// Im Alltag gelernte Woerter landen ohne Umweg in der Gruppe "Alltag".
export const findEveryday = ({ groups }) => groups.find((g) => g.name === 'Alltag');
export const everydayGroup = (state) => findEveryday(state) ?? commands.addGroup.run(state, { name: 'Alltag' });

function noteText(value) {
  const text = required(value, 'Eintrag');
  if (text.length > MAX_NOTE) throw new Error(`Ein Eintrag hat höchstens ${MAX_NOTE} Zeichen`);
  return text;
}

function noteTopic(value) {
  if (!TOPICS.includes(value)) throw new Error(`Thema muss eines davon sein: ${TOPICS.join(', ')}`);
  return value;
}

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

  setDue: {
    description: 'Festlegen, wann Karten wiederkommen: day als JJJJ-MM-TT, von heute bis in 365 Tagen. Das Level bleibt.',
    params: { cardIds: 'string[]', day: 'string' },
    run(state, { cardIds, day }, now = Date.now()) {
      if (!cardIds.length) throw new Error('cardIds ist leer');
      const due = termOf(day, now);
      for (const card of cardIds.map((id) => findCard(state, id))) {
        card.rise ??= card.due; // der Termin der festen Regel, siehe learn.js
        card.due = due;
      }
    },
  },

  submitAnswer: {
    description: 'Antwort pruefen, protokollieren und das Level nach den festen Regeln anpassen.',
    params: { cardId: 'string', answer: 'string' },
    run(state, { cardId, answer }, now = Date.now()) {
      const card = findCard(state, cardId);
      const correct = isCorrect(card.pt, answer);
      state.log.push({ t: now, cardId, pt: card.pt, answer, correct, level: card.level, due: isDue(card, now) });
      const next = afterAnswer(card, correct, now);
      if (next.rise === undefined) delete card.rise;
      Object.assign(card, next);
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

  logGame: {
    description: 'Ein beendetes Memory-Spiel festhalten. Aendert weder Level noch Faelligkeit.',
    params: { cards: 'number', firstTry: 'number', missed: 'string[]' },
    run(state, { cards, firstTry, missed }, now = Date.now()) {
      // Aeltere Lernstaende haben das Feld noch nicht.
      state.games = [...(state.games ?? []), { t: now, cards, firstTry, missed }].slice(-MAX_GAMES);
    },
  },

  getGames: {
    description: 'Die letzten Memory-Spiele, neueste zuerst: Zeitpunkt, Kartenzahl, beim ersten Griff gefunden, Woerter mit Fehlgriff.',
    params: { limit: 'number?' },
    run(state, { limit = 10 } = {}) {
      return (state.games ?? []).slice(-Math.max(1, limit)).reverse();
    },
  },

  saveTalk: {
    description: 'Ein Gespraech mit Ana festhalten, mit derselben id auch mehrmals. Aendert weder Level noch Faelligkeit.',
    params: { id: 'string', seconds: 'number', lines: '{who, text}[]', corrections: '{said, right, why}[]', cardIds: 'string[]' },
    run(state, { id, seconds, lines, corrections, cardIds }, now = Date.now()) {
      const others = (state.talks ?? []).filter((t) => t.id !== id);
      const talk = { id, t: now, seconds, lines, corrections, cardIds, summary: '' };
      // Aeltere Lernstaende haben das Feld noch nicht.
      state.talks = [...others, talk].slice(-MAX_TALKS);
      return talk;
    },
  },

  summarizeTalk: {
    description: 'Die Auswertung zu einem Gespraech festhalten, mit vorgeschlagenen Karten.',
    params: { id: 'string', summary: 'string', cards: '{pt, de}[]', group: 'string' },
    run(state, { id, summary, cards, group }) {
      const talk = (state.talks ?? []).find((t) => t.id === id);
      if (talk) Object.assign(talk, { summary, cards, group }); // sonst inzwischen geloescht
    },
  },

  getTalks: {
    description: 'Die letzten gesprochenen Gespraeche mit der Lehrerin Ana, neueste zuerst: Zeitpunkt, Mitschrift, Verbesserungen, Auswertung. Die Mitschrift stammt aus einer Spracherkennung und kann Fehler glaetten.',
    params: { limit: 'number?' },
    run(state, { limit = 3 } = {}) {
      return (state.talks ?? []).slice(-Math.max(1, limit)).reverse();
    },
  },

  removeTalk: {
    description: 'Ein Gespraech mit Ana loeschen.',
    params: { id: 'string' },
    run(state, { id }) {
      state.talks = (state.talks ?? []).filter((t) => t.id !== id);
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
    description: 'Die Lernakte: was du und der Nutzer ueber ihn festgehalten habt, neueste zuerst.',
    params: {},
    run(state) {
      return [...(state.notes ?? [])].reverse().sort((a, b) => b.t - a.t);
    },
  },

  addNote: {
    description: `Etwas ueber den Lerner in die Lernakte schreiben, z. B. eine Reise oder eine Schwaeche. Ein kurzer deutscher Satz, hoechstens ${MAX_NOTE} Zeichen. topic: ${TOPICS.join(', ')}.`,
    params: { text: 'string', topic: 'string?' },
    // by: 'user' oder 'assistant'. Kein Parameter fuer das Modell.
    run(state, { text, topic = 'Sonstiges', by = 'assistant' }, now = Date.now()) {
      const note = { id: newId(), t: now, text: noteText(text), topic: noteTopic(topic), by };
      // Aeltere Lernstaende haben das Feld noch nicht.
      const old = state.notes ?? [];
      const same = old.find((n) => normalize(n.text) === normalize(note.text));
      if (same) return by === 'user' ? Object.assign(same, { topic: note.topic, by }) : same;
      const next = trimNotes([...old, note]);
      if (next.length > MAX_NOTES || !next.includes(note)) {
        throw new Error(`Die Lernakte ist voll: ${MAX_NOTES} Einträge. Erst muss der Nutzer einen löschen.`);
      }
      state.notes = next;
      return note;
    },
  },

  editNote: {
    description: 'Einen Eintrag der Lernakte aendern, id aus getNotes. Was null ist, bleibt.',
    params: { id: 'string', text: 'string?', topic: 'string?' },
    run(state, { id, text, topic, by = 'assistant' }, now = Date.now()) {
      const note = (state.notes ?? []).find((n) => n.id === id);
      if (!note) throw new Error(`Eintrag nicht gefunden: ${id}`);
      const next = { text: text === undefined ? note.text : noteText(text), topic: topic === undefined ? topicOf(note) : noteTopic(topic) };
      if (next.text === note.text && next.topic === topicOf(note)) return note;
      // Was der Nutzer selbst umschreibt, ist ab dann seins. Seine Eintraege bleiben seine.
      return Object.assign(note, next, { t: now, by: by === 'user' ? by : note.by ?? 'assistant' });
    },
  },

  removeNote: {
    description: 'Einen Eintrag der Lernakte loeschen.',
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

  saveProfile: {
    description: 'Das Ergebnis einer Einstufung speichern. seen: das Profil, das der Nutzer dabei vor sich hatte.',
    params: { profile: 'object', seen: 'object?' },
    // false: Inzwischen steht ein anderes Profil da, etwa vom anderen Geraet. Es bleibt.
    run(state, { profile, seen = null }) {
      if (state.profile && JSON.stringify(state.profile) !== JSON.stringify(seen)) return false;
      state.profile = structuredClone(profile);
      return true;
    },
  },

  setLevel: {
    description: 'Der Nutzer aendert sein Niveau. Lernplan, Staerken und Luecken bleiben, die Begruendung entfaellt.',
    params: { level: 'string' },
    run(state, { level }) {
      if (!LEVELS.includes(level)) throw new Error(`Niveau muss eines davon sein: ${LEVELS.join(', ')}`);
      if (!state.profile) throw new Error('Es gibt noch keine Einstufung');
      if (state.profile.level === level) return;
      const { reason, sure, ...rest } = state.profile;
      state.profile = { ...rest, level, by: 'selbst' };
    },
  },

  getProfile: {
    description: 'Niveau, Lernzweck und laufende Woche des Lernplans aus der Einstufung. profil ist null, wenn es keine gibt.',
    params: {},
    run(state, args, now = Date.now()) {
      return { profil: profileData(state.profile, now) ?? null };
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

// Zahlen fuer die Seite "Lernakte", gerechnet aus dem Protokoll.
export function statistics(state) {
  const answers = state.log.length;
  return {
    answers,
    right: answers ? Math.round((100 * state.log.filter((e) => e.correct).length) / answers) : 0,
    mistakes: commands.getMistakes.run(state, { limit: 5 }),
  };
}
