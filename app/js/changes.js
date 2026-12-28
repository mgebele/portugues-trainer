// Was hat ein Auftrag des Agenten geaendert? Der Agent arbeitet auf einer Kopie des Lernstands.
// Erst der fertige Unterschied kommt in den echten Stand, der sich inzwischen weiterbewegt haben kann
// (der Nutzer lernt nebenher). Deshalb nie ganze Karten ueberschreiben. Das Level aendert hier nichts.
import { trimNotes } from './commands.js';
import { normalize } from './learn.js';

// Je Liste die Felder, die ein Auftrag aendern darf. Was zusammen in einer Klammer steht, gilt ganz oder gar nicht.
const FIELDS = {
  groups: [['name']],
  cards: [['groupId'], ['pt'], ['de'], ['media'], ['hint'], ['due', 'rise']],
  notes: [['text', 'topic', 'by', 't']],
};
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const same = (a, b, fields) => fields.every((field) => equal(a[field], b[field]));
const answered = (state, id) => (state.log ?? []).filter((entry) => entry.cardId === id).length;

// Liste von { list, index, before, after }. before fehlt bei Neuem, after bei Geloeschtem.
export function diff(before, after) {
  return Object.entries(FIELDS).flatMap(([list, groups]) => {
    // Aeltere Lernstaende haben noch keine Notizen.
    const [had, has] = [before[list] ?? [], after[list] ?? []];
    const old = new Map(had.map((item) => [item.id, item]));
    const kept = new Set(has.map((item) => item.id));
    const removed = had.flatMap((item, index) => (kept.has(item.id) ? [] : [{ list, index, before: item }]));
    const rest = has.flatMap((item, index) => {
      const was = old.get(item.id);
      if (!was) return [{ list, index, after: item }];
      if (groups.every((fields) => same(was, item, fields))) return [];
      // answered: wie oft die Karte bis hierhin beantwortet war, siehe unten.
      return [{ list, index, before: was, after: item, ...(list === 'cards' && { answered: answered(before, item.id) }) }];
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
  const written = [];
  for (const { after } of added.filter((c) => c.list === 'notes')) {
    state.notes ??= [];
    if (state.notes.some((n) => n.id === after.id || normalize(n.text) === normalize(after.text))) continue;
    state.notes.push(structuredClone(after));
    written.push(after.id);
  }
  for (const { list, before, after, answered: known } of edited) {
    const item = (state[list] ?? []).find((i) => i.id === before.id);
    for (const fields of FIELDS[list]) {
      if (same(before, after, fields)) continue;
      // Hat der Nutzer die Karte inzwischen beantwortet, gilt beim Termin seine Antwort.
      const fits = item && same(item, before, fields)
        && (fields[0] !== 'groupId' || hasGroup(after.groupId))
        && (fields[0] !== 'due' || !(answered(state, before.id) > known));
      if (!fits) {
        skipped += 1;
        continue;
      }
      for (const field of fields) {
        if (after[field] === undefined) delete item[field];
        else item[field] = structuredClone(after[field]);
      }
    }
  }
  for (const { list, before } of [...removed].sort((a, b) => (a.list === 'cards' ? 0 : 1) - (b.list === 'cards' ? 0 : 1))) {
    const item = (state[list] ?? []).find((i) => i.id === before.id);
    // In der Gruppe liegt noch etwas, das der Auftrag nicht kannte, oder der Eintrag wurde inzwischen umgeschrieben.
    const taken = list === 'groups' && state.cards.some((c) => c.groupId === before.id);
    // Die Karte liegt inzwischen in einer anderen Gruppe: Sie geht nicht mit ihrer alten unter.
    const moved = list === 'cards' && item && item.groupId !== before.groupId && removed.some((c) => c.list === 'groups' && c.before.id === before.groupId);
    if (taken || moved || (list === 'notes' && item && !same(item, before, FIELDS.notes[0]))) skipped += 1;
    else state[list] = (state[list] ?? []).filter((i) => i.id !== before.id);
  }
  // Erst jetzt kuerzen: Rueckgaengig bringt eine verdraengte Notiz zurueck und nimmt die neue wieder heraus.
  if (notes.length) {
    state.notes = trimNotes((state.notes ?? []).sort((a, b) => a.t - b.t));
    skipped += written.filter((id) => !state.notes.some((n) => n.id === id)).length;
  }
  return skipped;
}
