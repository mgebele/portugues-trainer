// Regeln fuer das Memory. Ohne DOM und ohne Zeitgeber, der Zufall kommt von aussen. Level und Termine aendert hier nichts.
import { normalize } from './learn.js';

export const SIZES = [12, 20, 40];
export const MIN_CARDS = 4;
export const MAX_TRIES = 2; // Fehlgriffe, bis die App die richtige Karte zeigt

// Sekunden zum Einpraegen.
export const countdown = (cards) => (cards <= 12 ? 10 : cards <= 20 ? 16 : 30);

const picture = (media) => (media?.type === 'emoji' ? media.text : media?.url ?? media?.blobId);

// Karten, die mitspielen koennen: mit Bild, Emoji oder Video, jedes Wort und jedes Bild nur einmal.
export function playable(cards) {
  const words = new Set();
  const pictures = new Set();
  return cards.filter((card) => {
    const [word, image] = [normalize(card.pt), picture(card.media)];
    if (!image || words.has(word) || pictures.has(image)) return false;
    words.add(word);
    pictures.add(image);
    return true;
  });
}

export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Zufaellige Auswahl fuer ein Spiel. Die Reihenfolge ist die der Plaetze.
export const pickCards = (cards, size, random = Math.random) => playable(shuffle(cards, random)).slice(0, size);

// Ein Spiel: current ist die gesuchte Karte (null am Ende), tap(id) der Griff zu einer Karte.
export function createGame(cards, random = Math.random) {
  let queue = shuffle(cards, random); // Reihenfolge der Woerter, unabhaengig von den Plaetzen
  const open = new Set();
  const missed = new Map(); // Karten mit mindestens einem Fehlgriff, in der Reihenfolge des ersten
  let tries = 0; // Fehlgriffe beim gesuchten Wort, seit es an der Reihe ist
  let misses = 0;
  let firstTry = 0;
  let streak = 0;
  let bestStreak = 0;

  return {
    cards,
    get current() { return queue[0] ?? null; },
    get open() { return open.size; },
    get streak() { return streak; },

    // null: Der Griff zaehlt nicht (Karte schon offen, unbekannt, Spiel zu Ende). Sonst { result, card, target }:
    // 'right' richtig, 'wrong' daneben, 'reveal' zweimal daneben: target zeigen, sein Wort kommt ans Ende.
    tap(id) {
      const target = queue[0];
      const card = cards.find((c) => c.id === id);
      if (!target || !card || open.has(id)) return null;
      if (card === target) {
        queue = queue.slice(1);
        open.add(id);
        tries = 0;
        // Wer einmal daneben lag, zaehlt nicht mehr als erster Griff, auch nach dem Zurueckstellen.
        streak = missed.has(id) ? 0 : streak + 1;
        if (!missed.has(id)) firstTry += 1;
        bestStreak = Math.max(bestStreak, streak);
        return { result: 'right', card, target };
      }
      misses += 1;
      tries += 1;
      streak = 0;
      missed.set(target.id, target);
      if (tries < MAX_TRIES) return { result: 'wrong', card, target };
      queue = [...queue.slice(1), target];
      tries = 0;
      return { result: 'reveal', card, target };
    },

    summary: () => ({ total: cards.length, firstTry, misses, bestStreak, missed: [...missed.values()] }),
  };
}
