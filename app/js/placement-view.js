// Oberflaeche der Einstufung: Fragen, Kurztest, Ergebnis. Geht auch ohne den Assistenten, dann nur mit den Fragen.
import { callCoach, needSignIn } from './coach.js';
import { button, cheer, h } from './dom.js';
import { LEVEL_TEXT, LEVELS, levelName, MAX_FREE, MINUTES, readQuestions, selfProfile, testProfile } from './profile.js';
import { profilePanels } from './record-view.js';

const ask = async (request, signal) => (await callCoach('respond', request, signal)).output;
const KINDS = {
  verstehen: 'Was heißt das auf Deutsch?',
  nennen: 'Wie sagt man das auf Portugiesisch?',
  satz: 'Schreib einen Satz auf Portugiesisch.',
  text: 'Lies den Text. Antworte auf Deutsch.',
};

// Eine Auswahl aus Knoepfen, options: [Wert, ...Inhalt].
function choices(cls, label, options, selected, pick) {
  const buttons = options.map(([value, ...content]) => h('button', {
    type: 'button', 'aria-pressed': String(value === selected),
    onclick: (e) => {
      pick(value);
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === e.currentTarget));
    },
  }, content));
  return h('div', { class: cls, role: 'group', 'aria-label': label }, buttons);
}

// assistant: Ist der Assistent da? getState, run, sync wie in app.js. order: siehe cardOffer in dom.js.
// home(), record(): Ansicht wechseln. busy(ja): darf der Assistent die Ansicht wechseln?
// Liefert { node, leave }. leave bricht ab: Gespeichert wird erst am Ende.
export function placementView({ assistant, getState, run, sync, order, home, record, busy }) {
  const node = h('div', {});
  const abort = new AbortController();
  const { signal } = abort;
  const draw = (...nodes) => node.replaceChildren(...nodes.filter(Boolean));
  const top = () => node.closest('main')?.scrollTo(0, 0) ?? window.scrollTo(0, 0);
  const bar = (label) => h('div', { class: 'bar' }, button('Abbrechen', home, 'link'), h('span', { class: 'muted' }, label));
  let answers = null; // zu den Fragen
  let test = null; // createPlacement
  let tools = null; // placement.js, erst mit dem Assistenten geladen
  let seen = null; // das Profil, das beim Start da war
  let profile = null; // das fertige Ergebnis

  function intro() {
    let minutes = 10;
    let self = '';
    let starting = false;
    const why = h('textarea', { rows: 2, maxLength: MAX_FREE, placeholder: 'Zum Beispiel: für die Familie, eine Reise oder die Arbeit' });
    const who = h('input', { maxLength: MAX_FREE, placeholder: 'Zum Beispiel: Gespräche beim Essen' });
    const problem = h('p', { class: 'problem', role: 'alert' });

    async function start(e) {
      e.preventDefault();
      if (starting) return;
      try {
        answers = readQuestions({ why: why.value, who: who.value, minutes, self });
      } catch (error) {
        problem.textContent = error.message;
        return;
      }
      starting = true;
      await sync().catch(console.warn); // vielleicht hat das andere Geraet schon eingestuft
      try {
        if (assistant) tools = await import('./placement.js');
      } catch (error) {
        console.warn(error);
        problem.textContent = 'Der Kurztest lässt sich gerade nicht laden. Läuft das Programm auf dem PC noch?';
        starting = false;
        return;
      }
      if (signal.aborted) return;
      seen = structuredClone(getState().profile ?? null);
      const question = assistant || !seen?.plan
        ? 'Neu einstufen? Das Ergebnis ersetzt dein Niveau und deinen Lernplan. Gespeichert wird erst am Ende.'
        : 'Neu einstufen? Dein Lernplan wird dabei gelöscht. Einen neuen gibt es nur mit dem Assistenten.';
      if (seen && !confirm(question)) {
        starting = false;
        return;
      }
      if (!assistant) {
        profile = selfProfile(answers, Date.now());
        return save();
      }
      test = tools.createPlacement(ask, answers, getState().cards);
      advance();
    }

    draw(
      bar('Einstufung'),
      h('h2', {}, 'Wo stehst du?'),
      h('form', { class: 'fields', onsubmit: start, noValidate: true },
        h('label', {}, 'Warum lernst du Portugiesisch?', why),
        h('label', {}, 'Für wen oder welche Situationen? (freiwillig)', who),
        h('p', { class: 'label' }, 'Wie viele Minuten hast du am Tag?'),
        choices('pills', 'Minuten am Tag', MINUTES.map((m) => [m, String(m)]), minutes, (value) => { minutes = value; }),
        h('p', { class: 'label' }, 'Was kannst du schon?'),
        choices('choices', 'Was du schon kannst', LEVELS.map((level) => [level,
          h('strong', {}, levelName(level)), h('span', {}, LEVEL_TEXT[level])]), self, (value) => { self = value; }),
        h('p', { class: 'muted' }, assistant
          ? 'Danach kommen zehn kleine Aufgaben. Du musst nichts nachschlagen. Deine Angaben, deine Antworten und die portugiesischen Wörter deiner Karten gehen an OpenAI. Schreib keine Namen oder Adressen hinein.'
          : 'Ohne Assistenten gibt es nur deine eigene Einschätzung, ohne Kurztest und ohne Lernplan. Nichts geht an OpenAI.'),
        problem,
        h('button', { class: 'primary' }, assistant ? 'Los geht\'s' : 'Speichern')));
    top();
  }

  function waiting(message, cancel = true) {
    draw(cancel ? bar('Einstufung') : null,
      h('section', { class: 'panel center', role: 'status' },
        h('div', { class: 'thinking', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
        h('p', { class: 'muted' }, message)));
    top();
  }

  function failed(message, retry) {
    const again = button('Nochmal versuchen', retry, 'primary');
    draw(h('section', { class: 'panel' },
      h('h2', {}, 'Einstufung'),
      h('p', { class: 'problem', role: 'alert' }, message),
      h('p', { class: 'muted' }, 'Deine Antworten sind noch da. Gespeichert ist noch nichts.'),
      h('div', { class: 'row' }, again, button('Abbrechen', home))));
    again.focus();
  }

  async function advance() {
    waiting(['Stellt deine ersten Aufgaben zusammen…', 'Schaut sich deine Antworten an…',
      'Schaut sich deine Antworten an…', 'Schreibt deinen Lernplan…'][test.blocks]);
    try {
      await needSignIn(signal);
      await test.step(signal);
    } catch (error) {
      if (!signal.aborted) failed(error.message, advance);
      return;
    }
    if (signal.aborted) return;
    if (!test.result) return task(test.tasks, []);
    profile = testProfile(answers, test.result, Date.now());
    save();
  }

  // Eine Aufgabe je Bildschirm. given: die Antworten dieses Blocks bisher.
  function task(tasks, given) {
    const { kind, task: question, pt } = tasks[given.length];
    const number = test.before + given.length + 1;
    const german = kind === 'verstehen' || kind === 'text';
    const input = h(kind === 'satz' || kind === 'text' ? 'textarea' : 'input', {
      class: 'answer', maxLength: tools.MAX_ANSWER, lang: german ? 'de' : 'pt-BR',
      placeholder: german ? 'Auf Deutsch' : 'Auf Portugiesisch', 'aria-label': german ? 'Antwort auf Deutsch' : 'Antwort auf Portugiesisch',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'next',
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
        e.preventDefault();
        if (!e.repeat) form.requestSubmit();
      },
    });
    let answered = false;
    function next(answer) {
      if (answered) return;
      answered = true;
      const all = [...given, answer];
      if (all.length < tasks.length) return task(tasks, all);
      test.answer(all);
      advance();
    }
    const form = h('form', {
      class: 'card',
      onsubmit: (e) => {
        e.preventDefault();
        if (!input.value.trim()) return input.focus();
        next({ text: input.value });
      },
    },
    h('p', { class: 'task' }, KINDS[kind]),
    pt ? h('p', { class: 'prompt', lang: 'pt-BR' }, pt) : null,
    question ? h('p', { class: kind === 'nennen' ? 'prompt' : 'question-text' }, question) : null,
    input,
    h('button', { class: 'primary' }, 'Weiter'),
    button('Weiß ich nicht', () => next({ unknown: true })));
    draw(
      bar(`Aufgabe ${number} von ${tools.TASKS}`),
      h('progress', { max: tools.TASKS, value: number - 1 }),
      form);
    top();
    input.focus({ preventScroll: true });
  }

  // Erst hier wird etwas gespeichert.
  async function save() {
    waiting('Speichert…', false);
    let saved;
    try {
      await sync().catch(console.warn);
      if (signal.aborted) return;
      saved = await run('saveProfile', { profile, seen });
    } catch (error) {
      if (!signal.aborted) failed(`Nicht gespeichert: ${error.message}`, save);
      return;
    }
    if (signal.aborted) return;
    if (saved) {
      busy(false);
      return result();
    }
    draw(h('section', { class: 'panel' },
      h('h2', {}, 'Schon eingestuft'),
      h('p', {}, 'Inzwischen wurde woanders eine Einstufung gespeichert, etwa am anderen Gerät. Welche soll gelten?'),
      h('div', { class: 'row' },
        button('Die neue von hier', () => { seen = structuredClone(getState().profile); save(); }, 'primary'),
        button('Die andere behalten', record))));
    top();
  }

  function result() {
    const current = getState().profile;
    draw(
      h('section', { class: 'panel center' }, cheer(), h('h2', {}, 'Dein Stand ist gespeichert')),
      ...profilePanels({
        profile: current, cards: getState().cards, assistant, order,
        setLevel: (level) => run('setLevel', { level }),
        redraw: result,
      }),
      h('div', { class: 'row' }, button('Zur Übersicht', home, 'primary'), button('Zur Lernakte', record)));
  }

  intro();
  return { node, leave: () => abort.abort() };
}
