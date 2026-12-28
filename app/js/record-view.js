// Seite "Lernakte": Zahlen aus dem Protokoll und darunter die Eintraege nach Thema. Geht auch ohne den Assistenten.
import { commands, MAX_NOTE, statistics, TOPICS, topicOf } from './commands.js';
import { button, cardOffer, date, h } from './dom.js';
import { newCards } from './learn.js';
import { currentWeek, LEVELS, planOver } from './profile.js';

// Niveau und Lernplan, auch nach der Einstufung gezeigt. setLevel(level) speichert, redraw() zeichnet neu.
// assistant: Ist der Assistent da? order: siehe cardOffer.
export function profilePanels({ profile, cards, assistant, order, setLevel, redraw, now = Date.now() }) {
  const { level, by, sure, reason, strengths, gaps, plan } = profile;
  const problem = h('p', { class: 'problem', role: 'alert' });
  const select = h('select', {
    onchange: async () => {
      try {
        await setLevel(select.value);
        redraw();
      } catch (error) {
        select.value = level;
        problem.textContent = `Das ging nicht: ${error.message}`;
      }
    },
  }, LEVELS.map((value) => h('option', { value }, value === 'A0' ? 'A0 (noch nichts)' : value)));
  select.value = level;
  const points = (title, list) => (list?.length
    ? [h('p', { class: 'muted' }, title), h('ul', { class: 'points' }, list.map((point) => h('li', {}, point)))] : []);

  // Eine Woche: Die Woerter, die noch keine Karten sind, werden es erst nach dem Antippen.
  function week({ title, goal, grammar, words }, i, running) {
    const fresh = newCards(words, cards);
    const known = words.filter((w) => !fresh.includes(w));
    return h('details', { open: running },
      h('summary', {}, `Woche ${i + 1}: ${title}`, running ? h('span', { class: 'now' }, 'Diese Woche') : null),
      h('p', {}, goal),
      h('p', {}, h('span', { class: 'muted' }, 'Grammatik: '), grammar),
      fresh.length ? [h('p', { class: 'muted' }, 'Neue Wörter:'), ...cardOffer(fresh, order)]
        : h('p', { class: 'muted' }, 'Alle Wörter dieser Woche sind schon Karten.'),
      fresh.length && known.length ? h('p', { class: 'muted' }, `Schon Karten: ${known.map((w) => w.pt).join(', ')}`) : null);
  }

  const running = currentWeek(profile, now)?.number;
  return [
    h('section', { class: 'panel' },
      h('h2', {}, 'Dein Niveau'),
      h('p', { class: 'level' }, level),
      h('p', { class: 'muted' }, by === 'test' ? `Aus dem Kurztest, ${sure ? 'sicher' : 'ungefähr'}.` : 'Von dir gewählt.'),
      reason ? h('p', {}, reason) : null,
      points('Das kannst du', strengths),
      points('Das fehlt noch', gaps),
      h('p', { class: 'muted' }, 'Eine Schätzung für Wortschatz, Lesen und Schreiben, kein Sprachtest.'),
      h('label', {}, 'Niveau ändern', select),
      problem),
    h('section', { class: 'panel weeks' },
      h('h2', {}, 'Lernplan'),
      plan ? [
        planOver(profile, now) ? h('p', {}, `Die vier Wochen sind vorbei. ${assistant ? 'Stufe dich neu ein, dann bekommst du einen neuen Plan.' : 'Einen neuen Plan gibt es mit dem Assistenten.'}`) : null,
        ...plan.weeks.map((item, i) => week(item, i, running === i + 1)),
      ] : h('p', { class: 'muted' }, assistant
        ? 'Noch kein Lernplan. Mit "Neu einstufen" macht der Assistent einen.'
        : 'Ohne Assistenten gibt es nur deine eigene Einschätzung, ohne Lernplan.')),
  ];
}

// state: der aktuelle Stand. levels: Uebersicht der Karten je Level. run(name, args) und edit(base, name, args) wie in
// app.js. redraw(): Seite neu zeichnen. restart(): neu einstufen. assistant und order: siehe profilePanels.
export function recordView({ state, levels, run, edit, redraw, restart, assistant, order }) {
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
    ...(state.profile ? [
      ...profilePanels({
        profile: state.profile, cards: state.cards, assistant, order, redraw,
        setLevel: (level) => run('setLevel', { level }),
      }),
      h('div', { class: 'row restart' }, button('Neu einstufen', restart)),
    ] : []),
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
