// Seite "Lernakte": Zahlen aus dem Protokoll und darunter die Eintraege nach Thema. Geht auch ohne den Assistenten.
import { commands, MAX_NOTE, statistics, TOPICS, topicOf } from './commands.js';
import { button, date, h } from './dom.js';

// state: der aktuelle Stand. levels: Uebersicht der Karten je Level. run(name, args) und edit(base, name, args) wie in
// app.js. redraw(): Seite neu zeichnen.
export function recordView({ state, levels, run, edit, redraw }) {
  const { answers, right, mistakes } = statistics(state);
  const saved = commands.getNotes.run(state);

  // Formular zum Eintragen und Aendern. save(text, topic) liefert eine Meldung, wenn etwas nicht ging.
  function form(note, save, ...extra) {
    const text = h('textarea', { rows: 3, required: true, maxLength: MAX_NOTE, value: note?.text ?? '' });
    const topic = h('select', {}, TOPICS.map((t) => h('option', { value: t }, t)));
    topic.value = note ? topicOf(note) : 'Sonstiges';
    const problem = h('p', { class: 'problem', role: 'alert' });
    return h('form', {
      class: 'fields',
      onsubmit: async (e) => {
        e.preventDefault();
        problem.textContent = '';
        try {
          const left = await save(text.value, topic.value);
          if (left) alert(left);
          redraw();
        } catch (error) {
          problem.textContent = `Das ging nicht: ${error.message}`;
        }
      },
    }, h('label', {}, note ? 'Eintrag' : 'Neuer Eintrag', text), h('label', {}, 'Thema', topic),
    h('div', { class: 'row' }, h('button', { class: 'primary' }, note ? 'Speichern' : 'Eintragen'), extra), problem);
  }

  function entry(note) {
    const item = h('li', {});
    const remove = async () => {
      if (!confirm(`Eintrag "${note.text}" löschen?`)) return;
      try {
        await run('removeNote', { id: note.id });
        redraw();
      } catch (error) {
        alert(`Das ging nicht: ${error.message}`);
      }
    };
    const change = () => {
      const base = state; // Stand, den der Nutzer beim Aendern vor sich hat
      item.replaceChildren(form(note, async (text, topic) => (
        await edit(base, 'editNote', { id: note.id, text, topic, by: 'user' })
          ? 'Dieser Eintrag wurde inzwischen auch woanders geändert oder gelöscht. Deine Änderung wurde nicht gespeichert.' : ''),
      button('Abbrechen', redraw)));
      item.querySelector('textarea').focus();
    };
    item.append(
      h('p', {}, note.text),
      h('div', { class: 'bar' },
        h('small', { class: 'muted' }, `${note.by === 'user' ? 'Von dir' : 'Vom Assistenten'}, ${date(note.t)}`),
        h('span', {},
          h('button', { type: 'button', class: 'link', 'aria-label': `Ändern: ${note.text}`, onclick: change }, 'Ändern'),
          h('button', { type: 'button', class: 'link', 'aria-label': `Löschen: ${note.text}`, onclick: remove }, 'Löschen'))));
    return item;
  }

  return [
    h('h2', {}, 'Lernakte'),
    h('section', { class: 'panel' },
      h('p', {}, answers ? `${answers} ${answers === 1 ? 'Antwort' : 'Antworten'}, davon ${right} % richtig.` : 'Noch keine Antworten.'),
      levels,
      mistakes.length ? h('p', { class: 'muted' }, 'Häufigste Fehler') : null,
      mistakes.length ? h('ul', { class: 'mistakes' }, mistakes.map((m) => h('li', {},
        h('strong', { lang: 'pt-BR' }, m.pt), ` - ${m.de}, ${m.wrong}-mal falsch`))) : null),
    h('p', { class: 'muted' }, 'Was du und der Assistent über dein Lernen festhalten. Nutzt du ihn, richtet er sich danach, und die Einträge gehen an OpenAI.'),
    h('section', { class: 'panel' }, form(null, async (text, topic) => { await run('addNote', { text, topic, by: 'user' }); return ''; })),
    ...TOPICS.flatMap((topic) => {
      const entries = saved.filter((note) => topicOf(note) === topic);
      return entries.length ? [h('h3', {}, topic), h('ul', { class: 'list record' }, entries.map(entry))] : [];
    }),
  ];
}
