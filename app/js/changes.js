// Was hat ein Auftrag des Agenten geaendert? Der Agent arbeitet auf einer Kopie des Lernstands.
// Erst der fertige Unterschied kommt in den echten Stand, der sich inzwischen weiterbewegt haben kann
// (der Nutzer lernt nebenher). Deshalb nie ganze Karten ueberschreiben: Level und Faelligkeit bleiben, wie sie sind.
import { MAX_NOTES } from './commands.js';
import { normalize } from './learn.js';

const FIELDS = { groups: ['name'], cards: ['groupId', 'pt', 'de', 'media', 'hint'], notes: ['text'] };
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Liste von { list, index, before, after }. before fehlt bei Neuem, after bei Geloeschtem.
export function diff(before, after) {
  return Object.entries(FIELDS).flatMap(([list, fields]) => {
    // Aeltere Lernstaende haben noch keine Notizen.
    const [had, has] = [before[list] ?? [], after[list] ?? []];
    const old = new Map(had.map((item) => [item.id, item]));
    const kept = new Set(has.map((item) => item.id));
    const removed = had.flatMap((item, index) => (kept.has(item.id) ? [] : [{ list, index, before: item }]));
    const rest = has.flatMap((item, index) => {
      const was = old.get(item.id);
      if (!was) return [{ list, index, after: item }];
      return fields.some((field) => !equal(was[field], item[field])) ? [{ list, index, before: was, after: item }] : [];
    });
    return [...removed, ...rest];
  });
}

export const invert = (changes) => changes.map((c) => ({ ...c, before: c.after, after: c.before }));

// Wendet die Aenderungen an und liefert, wie viele nicht mehr passten. Der Stand bleibt immer gueltig:
// keine Karte ohne Gruppe, und was der Nutzer inzwischen angelegt oder umgeschrieben hat, wird nicht ueberschrieben.
export function applyChanges(state, changes) {
  const added = changes.filter((c) => !c.before);
  const edited = changes.filter((c) => c.before && c.after);
  const removed = changes.filter((c) => !c.after);
  const hasGroup = (id) => state.groups.some((g) => g.id === id);
  let skipped = 0;

  for (const list of ['groups', 'cards']) {
    for (const { index, after } of added.filter((c) => c.list === list)) {
      if (state[list].some((item) => item.id === after.id) || (list === 'cards' && !hasGroup(after.groupId))) skipped += 1;
      else state[list].splice(index, 0, structuredClone(after));
    }
  }
  // Notizen stehen nach der Zeit, nicht nach dem Platz. Steht derselbe Text schon da, ist nichts zu tun.
  const notes = changes.filter((c) => c.list === 'notes');
  for (const { after } of added.filter((c) => c.list === 'notes')) {
    state.notes ??= [];
    if (!state.notes.some((n) => n.id === after.id || normalize(n.text) === normalize(after.text))) state.notes.push(structuredClone(after));
  }
  for (const { list, before, after } of edited) {
    const item = (state[list] ?? []).find((i) => i.id === before.id);
    for (const field of FIELDS[list]) {
      if (equal(before[field], after[field])) continue;
      if (item && equal(item[field], before[field]) && (field !== 'groupId' || hasGroup(after.groupId))) item[field] = structuredClone(after[field]);
      else skipped += 1;
    }
  }
  for (const { list, before } of [...removed].sort((a, b) => (a.list === 'cards' ? 0 : 1) - (b.list === 'cards' ? 0 : 1))) {
    // In der Gruppe liegt noch etwas, das der Auftrag nicht kannte.
    if (list === 'groups' && state.cards.some((c) => c.groupId === before.id)) skipped += 1;
    else state[list] = (state[list] ?? []).filter((item) => item.id !== before.id);
  }
  // Erst jetzt kuerzen: Rueckgaengig bringt eine verdraengte Notiz zurueck und nimmt die neue wieder heraus.
  if (notes.length) state.notes = state.notes.sort((a, b) => a.t - b.t).slice(-MAX_NOTES);
  return skipped;
}
