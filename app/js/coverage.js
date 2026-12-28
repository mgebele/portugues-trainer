// Welchen Teil der Alltagssprache die Karten abdecken. Ohne DOM und ohne Speicher, damit es testbar bleibt.
import { MASTERED, day, startOfDayIn } from './learn.js';
import list, { CHECKED, EXCLUDED, TOTAL } from './haeufig.js';

const ARTICLE = /^(o|a|os|as|um|uma) (?=\S)/; // am Anfang freiwillig, zaehlt deshalb nicht

const rows = list.trim().split('\n').map((line) => line.split(' '));
const counts = new Map(rows.map(([word, count]) => [word, Number(count)]));

// Akzente bleiben ("e" und "é" sind zwei Woerter), deshalb nicht normalize() aus learn.js.
const tokens = (text) => text.toLowerCase().normalize('NFC').match(/\p{L}+/gu) ?? [];

// Die Woerter einer Karte, bei "obrigado / obrigada" die beider Seiten.
export const words = (pt) => pt.split('/').flatMap((side) => tokens(side.trim().toLowerCase().replace(ARTICLE, '')));

const wordsOf = (cards) => new Set(cards.flatMap((card) => words(card.pt)));
const share = (set) => [...set].reduce((sum, word) => sum + (counts.get(word) ?? 0), 0) / TOTAL;

// Anteile von 0 bis 1. "Im Lernen" ist Level 2 und 3, ohne die Woerter, die schon sitzen.
export function coverage(cards) {
  const known = wordsOf(cards.filter((c) => c.level >= MASTERED));
  const learning = wordsOf(cards.filter((c) => c.level > 1 && c.level < MASTERED));
  return { known: share(known), learning: share(new Set([...learning].filter((word) => !known.has(word)))) };
}

// "Sitzt" ueber die Zeit: ein Punkt { t, value } je Tag mit Antworten und einer fuer heute.
// Leer, solange es keine zwei Tage mit Antworten gibt.
export function curve({ cards, log }, now) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const entries = log.filter((e) => byId.has(e.cardId)).sort((a, b) => a.t - b.t);
  if (new Set(entries.map((e) => day(e.t))).size < 2) return [];

  // Von hinten: Welches Level stand beim naechsten Eintrag derselben Karte, sonst heute?
  const later = new Map(cards.map((c) => [c.id, c.level]));
  const after = [];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    after[i] = later.get(entries[i].cardId);
    later.set(entries[i].cardId, entries[i].level);
  }

  const sitting = new Set();
  const points = new Map(); // Tagesbeginn -> Wert am Abend
  entries.forEach((e, i) => {
    // Richtig auf Level 3 hebt nicht immer: Bei vorgezogenem Termin (rise) bleibt die Karte dort.
    if (e.due && e.correct && e.level === MASTERED - 1 && after[i] >= MASTERED) sitting.add(e.cardId);
    if (e.due && !e.correct && e.level >= MASTERED) sitting.delete(e.cardId);
    if (i + 1 === entries.length || day(entries[i + 1].t) !== day(e.t)) {
      points.set(startOfDayIn(e.t, 0), share(wordsOf([...sitting].map((id) => byId.get(id)))));
    }
  });
  points.set(startOfDayIn(now, 0), coverage(cards).known); // am Ende gilt, was heute ist
  return [...points].map(([t, value]) => ({ t, value }));
}

// Die haeufigsten Woerter, die auf keiner Karte stehen, auch nicht als Artikel.
export function nextWords(cards, limit = 10) {
  const taken = new Set(cards.flatMap((card) => tokens(card.pt)));
  return rows.slice(0, CHECKED).map(([word]) => word).filter((word) => !taken.has(word) && !EXCLUDED.has(word)).slice(0, limit);
}
