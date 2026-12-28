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

// Fuer den Vergleich zweier Karten: "o avô" und "a avó" sind zwei Woerter. Ein fehlender Artikel oder ein Wort ganz ohne
// Akzente ("maca" zu "a maçã") trennt nicht.
const KIND = { o: 'm', um: 'm', a: 'f', uma: 'f', os: 'mm', as: 'ff' };
const forms = (pt) => pt.split('/').map((side) => {
  const text = side.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const [, article, word] = /^(o|a|os|as|um|uma) (.+)$/.exec(text) ?? [null, '', text];
  return { word, plain: normalize(side), kind: KIND[article] };
});
const same = (a, b) => a.plain === b.plain && (!a.kind || !b.kind || a.kind === b.kind)
  && (a.word === b.word || a.word === a.plain || b.word === b.plain);

// Merkt sich Woerter. has findet dasselbe Wort, auch eine der Formen in "obrigado / obrigada".
export function wordSet(list = []) {
  const known = new Map();
  const add = (pt) => forms(pt).forEach((form) => known.set(form.plain, [...known.get(form.plain) ?? [], form]));
  list.forEach(add);
  return { add, has: (pt) => forms(pt).some((form) => known.get(form.plain)?.some((other) => same(form, other))) };
}
export const sameWord = (one, other) => wordSet([one]).has(other);

// Vorschlaege ohne die, die es als Karte schon gibt, und ohne Doppelte.
export function newCards(suggestions, cards) {
  const taken = wordSet(cards.map((c) => c.pt));
  return suggestions.filter(({ pt }) => {
    if (pt.split('/').some((side) => !normalize(side)) || taken.has(pt)) return false;
    taken.add(pt);
    return true;
  });
}

// "obrigado / obrigada" laesst beide Formen gelten, auch beide zusammen oder kurz als "obrigado/a".
export function isCorrect(expected, answer) {
  const right = expected.split('/').map(normalize);
  const [first, ...rest] = String(answer).split('/').map(normalize);
  return first !== '' && right.includes(first) && rest.every((side) => right.includes(side) || (right.length > 1 && /^[ao]?$/.test(side)));
}

// Akzente zaehlen nicht, aber "avó" statt "avô" ist ein anderes Wort: Liefert die Karte, die der Lerner damit genau
// getroffen hat, sonst undefined. Ohne Akzente getippt heisst nur bequem, nicht verwechselt.
export function mixedUp(cards, card, answer) {
  const typed = forms(String(answer)).map((form) => (form.word === form.plain ? '' : form.word)).filter(Boolean);
  const has = (pt, word) => forms(pt).some((form) => form.word === word);
  const wrong = typed.filter((word) => !has(card.pt, word));
  return cards.find((other) => other.id !== card.id && wrong.some((word) => has(other.pt, word)));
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
