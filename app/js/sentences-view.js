// Oberflaeche zu sentences.js und satztest.js. Wird erst geladen, wenn jemand Saetze ueben will.
import { callCoach } from './coach.js';
import { commands } from './commands.js';
import { button, cheer, h } from './dom.js';
import { expectation, headline, outcome, reportText, runTest } from './satztest.js';
import { checkSentence, createRound, makeSituations, MAX_ANSWER, plain, sameSentence } from './sentences.js';
import { speak, speechProblem } from './speech.js';
import * as store from './store.js';

const ask = async (request, signal) => (await callCoach('respond', request, signal)).output;
const pt = (tag, content) => h(tag, { lang: 'pt-BR' }, content);

async function needSignIn(signal) {
  const status = await callCoach('status', {}, signal);
  if (!status.signedIn || !status.plan) {
    throw new Error('Du bist noch nicht bei ChatGPT angemeldet. Öffne den Assistenten (breit rechts, schmal unten) und folge dort der Anmeldung.');
  }
}

const errorList = (errors) => h('ul', { class: 'errors' }, errors.map((e) => h('li', {},
  h('p', {}, pt('strong', e.right), ' statt ', pt('span', e.found)),
  h('p', {}, e.why),
  h('p', { class: 'muted' }, `Denkfehler: ${e.thinking}`))));

function verdictNodes(answer, { correct, understandable, improved, errors, tip }) {
  const label = !correct ? 'Besser:' : !sameSentence(answer, improved) ? 'Auch möglich:' : answer === improved ? '' : 'So schreibt man es:';
  return [
    h('p', { class: 'verdict' }, correct ? 'Richtig' : 'Noch nicht richtig'),
    correct ? null : h('p', {}, understandable ? 'Man versteht dich trotzdem.' : 'So versteht man dich wahrscheinlich nicht.'),
    label ? h('p', { class: 'muted' }, label) : null,
    h('div', { class: 'word sentence' }, pt('strong', improved), button('🔊 Anhören', () => speak(improved))),
    speechProblem() ? h('p', { class: 'muted' }, speechProblem()) : null,
    errors.length ? errorList(errors) : null,
    h('p', { class: 'tip' }, `Tipp: ${tip}`),
  ].filter(Boolean);
}

// topic: freiwilliges Thema. home(): zur Startseite. busy(ja): darf der Assistent die Ansicht wechseln?
// Liefert { node, leave }. leave bricht laufende Anfragen ab.
export function sentencesView({ topic, home, busy }) {
  const node = h('div', {});
  const abort = new AbortController();
  const { signal } = abort;
  const draw = (...nodes) => node.replaceChildren(...nodes.filter(Boolean));
  let round = null;
  let judged = false; // wurde in dieser Runde schon ein Satz geprueft?

  async function load() {
    busy(true);
    draw(h('div', { class: 'bar' }, button('Zurück', home, 'link')),
      h('p', { class: 'muted center', role: 'status' }, 'Denkt sich fünf Situationen aus…'));
    try {
      await needSignIn(signal);
      await store.sync().catch(console.warn); // auch die Fehler vom anderen Geraet kennen
      round = createRound(await makeSituations(ask, store.state, topic, signal));
    } catch (error) {
      if (signal.aborted) return;
      busy(false);
      return draw(h('section', { class: 'panel' },
        h('h2', {}, 'Ganze Sätze'),
        h('p', { class: 'problem', role: 'alert' }, error.message),
        h('div', { class: 'row' }, button('Nochmal versuchen', load, 'primary'), button('Zur Übersicht', home))));
    }
    if (!signal.aborted) step();
  }

  function step() {
    const situation = round.current;
    if (!situation) return finish();
    let checked = false;
    let running = false;

    const input = h('textarea', {
      class: 'answer', rows: 2, maxLength: MAX_ANSWER, lang: 'pt-BR', placeholder: 'Dein Satz auf Portugiesisch',
      'aria-label': 'Dein Satz auf Portugiesisch', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'send',
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
        e.preventDefault();
        if (!e.repeat) form.requestSubmit();
      },
    });
    const words = h('ul', { class: 'words', hidden: true }, situation.words.map((w) => h('li', {}, pt('strong', w.pt), ` - ${w.de}`)));
    const help = button('Hilfe', () => {
      words.hidden = !words.hidden;
      help.setAttribute('aria-expanded', String(!words.hidden));
    }, 'link');
    help.setAttribute('aria-expanded', 'false');
    const solution = h('div', { class: 'solution', 'aria-live': 'polite' });
    const submit = h('button', { class: 'primary' }, 'Prüfen');
    const again = button('Nochmal versuchen', () => {
      checked = false;
      again.hidden = true;
      submit.textContent = 'Prüfen';
      input.readOnly = false;
      solution.className = 'solution';
      solution.replaceChildren();
      input.focus();
    });
    again.hidden = true;

    async function check(e) {
      e.preventDefault();
      if (running) return;
      if (checked) {
        round.next();
        return step();
      }
      const answer = input.value.trim();
      if (!plain(answer)) return input.focus();
      running = true;
      submit.disabled = true;
      input.readOnly = true;
      solution.replaceChildren(h('p', { class: 'muted' }, 'Prüft…'));
      let result;
      let note = null;
      try {
        result = await checkSentence(ask, { task: situation.task, answer }, signal);
      } catch (error) {
        if (signal.aborted) return;
        // Der Satz bleibt stehen, erneut pruefen geht.
        running = false;
        submit.disabled = false;
        input.readOnly = false;
        solution.replaceChildren(h('p', { class: 'problem' }, error.message));
        return input.focus();
      }
      try {
        await store.update((draft) => commands.logSentence.run(draft, { situation: situation.task, answer, ...result }));
      } catch (error) {
        note = h('p', { class: 'problem' }, `Nicht gespeichert: ${error.message}`);
      }
      if (signal.aborted) return;
      round.judged(result);
      judged = checked = true;
      running = false;
      submit.disabled = false;
      submit.textContent = 'Weiter';
      again.hidden = result.correct;
      solution.className = `solution ${result.correct ? 'right' : 'wrong'}`;
      solution.replaceChildren(...verdictNodes(answer, result), ...(note ? [note] : []));
      input.focus({ preventScroll: true }); // Eingabetaste heisst jetzt "Weiter"
      solution.scrollIntoView({ block: 'start' });
    }

    const form = h('form', { class: 'card', onsubmit: check },
      h('p', { class: 'task' }, situation.task), help, words, input, solution, submit, again);
    draw(
      h('div', { class: 'bar' },
        button('Beenden', () => (judged ? finish() : home()), 'link'),
        h('span', { class: 'muted' }, `Ganze Sätze · ${round.done} von ${round.total}`)),
      h('progress', { max: round.total, value: round.done }),
      form);
    input.focus();
  }

  function finish() {
    abort.abort(); // eine laufende Pruefung zaehlt nicht mehr
    busy(false);
    const { total, solved, firstTry, missed } = round.summary();
    const back = button('Zur Übersicht', home, 'primary');
    draw(h('section', { class: 'panel center' },
      solved === total ? cheer() : null,
      h('h2', {}, solved === total ? 'Geschafft' : 'Runde beendet'),
      h('p', {}, `${solved} von ${total} Sätzen richtig, davon ${firstTry} beim ersten Versuch.`),
      missed.length ? h('ul', { class: 'errors' }, missed.map((m) => h('li', {}, h('p', { class: 'muted' }, m.task), pt('p', m.improved)))) : null,
      back));
    back.focus();
  }

  load();
  return { node, leave: () => abort.abort() };
}

// Nur am PC unter #satztest: Wie gut beurteilt das Modell die vorbereiteten Saetze?
export function testView({ home }) {
  const abort = new AbortController();
  const status = h('p', { class: 'muted', role: 'status' });
  const output = h('div', {});
  const start = button('20 Sätze prüfen', run, 'primary');

  async function copy(report, message) {
    const content = reportText(report);
    try {
      await navigator.clipboard.writeText(content);
      message.textContent = 'Kopiert.';
    } catch {
      const area = h('textarea', { class: 'copy', rows: 10, readOnly: true, value: content, 'aria-label': 'Ergebnis als Text' });
      message.replaceChildren('Bitte selbst kopieren:', area);
      area.select();
    }
  }

  function show(report) {
    const message = h('p', { class: 'muted', 'aria-live': 'polite' });
    output.replaceChildren(
      h('p', { class: 'verdict' }, headline(report)),
      h('p', {}, `Technische Fehler: ${report.failed}`),
      h('div', { class: 'row' }, button('Ergebnis kopieren', () => copy(report, message))),
      message,
      h('ul', { class: 'report' }, report.results.map((r) => h('li', { class: r.hit ? 'right' : 'wrong' },
        h('p', { class: 'verdict' }, outcome(r)),
        h('p', {}, r.task),
        h('p', {}, 'Satz: ', pt('span', r.answer)),
        h('p', { class: 'muted' }, `Erwartet: ${expectation(r)}`),
        r.error ? h('p', { class: 'problem' }, r.error) : [
          h('p', {}, `Urteil: ${r.feedback.correct ? 'richtig' : 'falsch'}`),
          h('p', {}, 'Verbessert: ', pt('span', r.feedback.improved)),
          r.feedback.errors.length ? errorList(r.feedback.errors) : null,
        ]))));
  }

  async function run() {
    start.disabled = true;
    output.replaceChildren();
    status.textContent = 'Prüft…';
    try {
      await needSignIn(abort.signal);
      const report = await runTest(ask, { signal: abort.signal, onProgress: (n) => { status.textContent = `${n} von 20 geprüft…`; } });
      status.textContent = 'Fertig. Nichts wurde gespeichert.';
      show(report);
    } catch (error) {
      if (abort.signal.aborted) return;
      status.textContent = error.message;
    }
    start.disabled = false;
  }

  const node = h('div', {},
    h('div', { class: 'bar' }, button('Zurück', home, 'link')),
    h('section', { class: 'panel' },
      h('h2', {}, 'Satztest'),
      h('p', {}, '20 vorbereitete Sätze, 10 richtig und 10 mit Fehler, geprüft wie in der Übung. Nutzt das Kontingent deines ChatGPT-Abos.'),
      h('p', { class: 'muted' }, 'Gezählt wird nur das Urteil richtig oder falsch. Ob die Erklärung stimmt, siehst du in der Liste.'),
      h('div', { class: 'row' }, start),
      status,
      output));
  return { node, leave: () => abort.abort() };
}
