// Feste Lernregeln. Ohne DOM und ohne Speicher, damit sie testbar bleiben.
export const MASTERED = 4;
// Wartezeit nach bestandenem Level: 1 -> 2 naechster Tag, 2 -> 3 eine Woche.
const WAIT_DAYS = { 1: 1, 2: 7 };

export function normalize(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(o|a|os|as|um|uma) (?=\S)/, '');
}

// "obrigado / obrigada" laesst beide Formen gelten.
export function isCorrect(expected, answer) {
  const given = normalize(answer);
  return given !== '' && expected.split('/').some((v) => normalize(v) === given);
}

export function isDue(card, now) {
  return card.level < MASTERED && card.due <= now;
}

function startOfDayIn(now, days) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

// Nur eine faellige, richtige Antwort hebt das Level. Freies Ueben aendert nichts.
export function afterAnswer(card, correct, now) {
  if (!correct || !isDue(card, now)) return card;
  const days = WAIT_DAYS[card.level];
  return { ...card, level: card.level + 1, due: days ? startOfDayIn(now, days) : 0 };
}

// Faellige Karten des niedrigsten faelligen Levels: Level 1 kommt vor Level 2.
export function sessionCards(cards, now) {
  const due = cards.filter((c) => isDue(c, now));
  const level = Math.min(...due.map((c) => c.level));
  return due.filter((c) => c.level === level);
}

// Richtig: raus. Falsch: ans Ende, bis alle sitzen.
export function nextQueue([head, ...rest], correct) {
  return correct ? rest : [...rest, head];
}
