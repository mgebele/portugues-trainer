// Feste Lernregeln. Ohne DOM und ohne Speicher, damit sie testbar bleiben.
export const MASTERED = 4;
// Wartezeit nach richtiger Antwort, je Level davor: naechster Tag, eine Woche, "sitzt" nach 30 Tagen, danach alle 90.
const WAIT_DAYS = { 1: 1, 2: 7, 3: 30, 4: 90 };
const MAX_AHEAD = 365; // Tage, so weit geht ein Termin von Hand

export function normalize(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(o|a|os|as|um|uma) (?=\S)/, '');
}

// Woran dasselbe Wort erkannt wird. "obrigado / obrigada" zaehlt beide Formen.
export const forms = (pt) => pt.split('/').map(normalize);

// Vorschlaege ohne die, die es als Karte schon gibt, und ohne Doppelte.
export function newCards(suggestions, cards) {
  const taken = new Set(cards.flatMap((c) => forms(c.pt)));
  return suggestions.filter(({ pt }) => {
    const own = forms(pt);
    if (own.some((form) => !form || taken.has(form))) return false;
    own.forEach((form) => taken.add(form));
    return true;
  });
}

// "obrigado / obrigada" laesst beide Formen gelten.
export function isCorrect(expected, answer) {
  const given = normalize(answer);
  return given !== '' && expected.split('/').some((v) => normalize(v) === given);
}

// Gelernte Karten mit due 0 (aus aelteren Staenden) haben keinen Termin.
export function isDue(card, now) {
  return card.due <= now && (card.level < MASTERED || card.due > 0);
}

export function startOfDayIn(now, days) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

export const day = (ms) => new Date(ms).toLocaleDateString('sv-SE'); // JJJJ-MM-TT in Ortszeit

// Ein selbst gesetzter Termin, von heute bis in einem Jahr.
export function termOf(value, now) {
  const ms = new Date(`${value}T00:00`).getTime();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || day(ms) !== value) throw new Error(`Kein Datum (JJJJ-MM-TT): ${value}`);
  if (ms < startOfDayIn(now, 0) || ms > startOfDayIn(now, MAX_AHEAD)) throw new Error(`Der Termin muss zwischen heute und in ${MAX_AHEAD} Tagen liegen`);
  return ms;
}

// Nur eine faellige Antwort aendert etwas, freies Ueben nie. rise ist der Termin der festen Regel, wenn jemand die Karte
// umgeplant hat: Richtig davor hebt das Level nicht. Fehlt rise im Ergebnis, faellt es weg.
export function afterAnswer(card, correct, now) {
  if (!isDue(card, now)) return card;
  const { rise, ...rest } = card;
  // Was sass und nicht mehr sitzt, geht zurueck auf Level 3 und bleibt faellig. Level 1 bis 3 bleiben.
  if (!correct) return card.level < MASTERED ? card : { ...rest, level: MASTERED - 1 };
  if (rise > now) return { ...rest, due: rise };
  return { ...rest, level: Math.min(card.level + 1, MASTERED), due: startOfDayIn(now, WAIT_DAYS[card.level]) };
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
