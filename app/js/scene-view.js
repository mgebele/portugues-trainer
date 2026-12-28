// Oberflaeche zum Ueberlebens-Spiel. Die Regeln stehen in scene.js, Figur und Texte einer Szene in scenes.js. Wird erst bei Bedarf geladen.
import { needSignIn } from './coach.js';
import { commands } from './commands.js';
import { button, cheer, h } from './dom.js';
import { askReaction, createScene, HEARTS, serving } from './scene.js';
import { ask, pt, verdictNodes } from './sentences-view.js';
import { checkSentence, MAX_ANSWER, plain } from './sentences.js';
import { hush, speak, speechProblem } from './speech.js';
import * as store from './store.js';

// broke: Das zuletzt verlorene Herz zerbricht sichtbar.
const heartRow = (left, broke) => h('span', { class: 'hearts', role: 'img', 'aria-label': `${left} von ${HEARTS} Herzen` },
  Array.from({ length: HEARTS }, (_, i) => h('span', { class: i < left ? '' : broke && i === left ? 'gone broke' : 'gone', 'aria-hidden': 'true' }, i < left ? '♥' : '♡')));

// Je Schauplatz eine Funktion. stage(served): Bild unter der Sprechblase, served ist das Bild der Handlung.
// fall(): das letzte Herz ist weg. end(face): Bild auf der Ergebnisseite, nach fall().
// air: nur am Tisch, haengt am Gesicht der Figur.

// Am Ende ohne Herzen: der gefallene Gast neben dem Gesicht der Figur.
const fainted = (guest, ...face) => h('div', { class: 'table fainted', 'aria-hidden': 'true' }, guest, h('span', { class: 'face' }, ...face));

// Der Gast am Tisch. fall: vom Stuhl gekippt, Vovo faechelt ihm Luft zu.
const seat = () => {
  const guest = h('span', { class: 'guest' }, '🧑');
  const el = h('span', { class: 'seat' }, guest, h('span', {}, '🪑'));
  const air = h('span', { class: 'air', 'aria-hidden': 'true' });
  return {
    air,
    stage: (served) => h('div', { class: 'table', 'aria-hidden': 'true' }, el, h('div', { class: 'top' }, h('span', {}, '🍽️'), served)),
    fall() {
      guest.textContent = '😵';
      el.classList.add('fallen');
      air.textContent = '💨';
    },
    end: (face) => fainted(el, face, air),
  };
};

// Der Gast vor der Theke. fall: unter einem Berg Broetchen begraben.
const shopper = () => {
  const guest = h('span', {}, '🧑');
  const el = h('span', { class: 'shopper' }, guest);
  return {
    stage: (served) => h('div', { class: 'counter', 'aria-hidden': 'true' }, h('div', { class: 'goods' }, served), el),
    fall() {
      guest.textContent = '😵';
      // Drei Reihen, die unterste faellt zuerst.
      el.append(h('span', { class: 'heap' }, [2, 4, 6].map((n, row) => h('span', { style: `--i:${2 - row}` }, '🥖'.repeat(n)))));
    },
    end: (face) => fainted(el, face),
  };
};

// Der Gast im Bus. fall: kein Halt mehr, der Bus faehrt bis zur Endstation zu den Kuehen.
const rider = () => {
  const guest = h('span', {}, '🧑');
  const cows = h('span', { class: 'cows', hidden: true }, '🚏🐄🐄');
  const aboard = h('div', { class: 'aboard' }, guest);
  const el = h('div', { class: 'road', 'aria-hidden': 'true' },
    h('div', { class: 'bus' }, h('div', { class: 'panes' }, Array.from({ length: 4 }, () => h('i'))), aboard),
    cows);
  return {
    stage(served) {
      aboard.append(served);
      return el;
    },
    fall() {
      guest.textContent = '😵';
      cows.hidden = false;
      el.classList.add('fallen');
    },
    end: () => el,
  };
};

const PLACES = { table: seat, counter: shopper, bus: rider };

// Was die Figur bringt. Mehrere Stueck liegen als Haufen da, Abgewogenes ist so gross wie die Menge.
const dish = (icon, { drawn, more, size }) => h('span', { class: drawn > 1 ? 'dish pile many' : 'dish', style: size && `font-size:${size}rem` },
  drawn > 1 ? Array.from({ length: drawn }, () => h('span', {}, icon)) : icon,
  more ? h('b', {}, `+ ${more.toLocaleString('de-DE')}`) : null);

const listenTo = (sentence, after) => {
  const listen = button('🔊', () => { speak(sentence); after?.(); }, 'link');
  listen.setAttribute('aria-label', `Vorlesen: ${sentence}`);
  return listen;
};

// scene: Eintrag aus SCENES. home(): zur Startseite. busy(ja): darf der Assistent die Ansicht wechseln?
// Liefert { node, leave }. leave bricht laufende Anfragen ab, danach wird nichts mehr gezeichnet oder gespeichert.
export function sceneView({ scene, home, busy }) {
  const { view } = scene;
  const node = h('div', { class: 'esstisch' });
  const abort = new AbortController();
  const { signal } = abort;
  const draw = (...nodes) => node.replaceChildren(...nodes.filter(Boolean));
  let game = null;
  let listed = () => {}; // zeichnet die Uebersicht neu, wenn ein Urteil spaet kommt

  async function load() {
    busy(true);
    draw(h('div', { class: 'bar' }, button('Zurück', home, 'link')),
      h('p', { class: 'muted center', role: 'status' }, view.loading));
    try {
      await needSignIn(signal);
    } catch (error) {
      if (signal.aborted) return;
      busy(false);
      return draw(h('section', { class: 'panel' },
        h('h2', {}, scene.title),
        h('p', { class: 'problem', role: 'alert' }, error.message),
        h('div', { class: 'row' }, button('Nochmal versuchen', load, 'primary'), button('Zur Übersicht', home))));
    }
    if (!signal.aborted) start();
  }

  function start() {
    game = createScene(scene);
    listed = () => {};
    busy(true);
    step();
  }

  // Urteil abwarten, zeigen und speichern. Der Zug ist da schon gewertet.
  async function judge(turn, checking, show) {
    const result = await checking;
    if (signal.aborted) return;
    turn.check = result;
    show();
    listed();
    if (!result) return;
    try {
      await store.update((draft) => commands.logSentence.run(draft, { situation: turn.need.task, answer: turn.answer, ...result }));
    } catch (error) {
      if (signal.aborted) return;
      turn.unsaved = `Nicht gespeichert: ${error.message}`;
      show();
      listed();
    }
  }

  function step() {
    const need = game.current;
    if (!need) return finish();
    let running = false;
    let answered = false; // Treffer oder kein Herz mehr: Der Knopf heisst "Weiter".

    const hearts = h('span', {}, heartRow(game.hearts));
    const progress = h('progress', { max: game.total, value: game.solved, 'aria-label': 'Erfüllte Wünsche' });

    // ---------- Szene ----------

    const german = h('p', { class: 'translation', hidden: true }, need.saysDe);
    const translate = button('Auf Deutsch', () => {
      german.hidden = !german.hidden;
      translate.setAttribute('aria-expanded', String(!german.hidden));
    }, 'link');
    translate.setAttribute('aria-expanded', 'false');
    const voice = h('p', { class: 'translation' });
    const place = PLACES[view.place]();
    const served = h('span', { class: 'served' });
    const outcome = h('div', { class: 'outcome', 'aria-live': 'polite' });
    const picture = h('section', { class: 'scene' },
      h('div', { class: 'granny' },
        h('span', { class: 'face', 'aria-hidden': 'true' }, view.face, place.air),
        h('div', { class: 'bubble' },
          h('p', {}, pt('strong', need.says)),
          german,
          h('div', { class: 'tools' }, listenTo(need.says, () => { voice.textContent = speechProblem(); }), translate),
          voice)),
      place.stage(served),
      outcome);

    // ---------- Eingabe ----------

    const input = h('textarea', {
      class: 'answer', rows: 2, maxLength: MAX_ANSWER, lang: 'pt-BR', placeholder: 'Dein Satz auf Portugiesisch',
      'aria-label': 'Dein Satz auf Portugiesisch', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'send',
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
        e.preventDefault();
        if (!e.repeat) form.requestSubmit();
      },
    });
    const words = h('ul', { class: 'words', hidden: true }, need.words.map((w) => h('li', {}, pt('strong', w.pt), ` - ${w.de}`)));
    const help = button('Hilfe', () => {
      words.hidden = !words.hidden;
      help.setAttribute('aria-expanded', String(!words.hidden));
    }, 'link');
    help.setAttribute('aria-expanded', 'false');
    const solution = h('div', { class: 'solution', 'aria-live': 'polite' });
    const notes = h('div', { 'aria-live': 'polite' });
    const submit = h('button', { class: 'primary' }, 'Sagen');

    function unlock() {
      running = false;
      submit.disabled = false;
      input.readOnly = answered;
      submit.textContent = answered ? 'Weiter' : 'Sagen';
    }

    // Nach einem Treffer steht hier das Urteil. Nach einem Fehlgriff bleibt es verborgen, es wuerde die Loesung verraten.
    function show(turn) {
      const unchecked = turn.check === null ? h('p', { class: 'muted' }, 'Diesen Satz konnte ich nicht prüfen, er wird nicht gespeichert.') : null;
      const unsaved = turn.unsaved ? h('p', { class: 'problem' }, turn.unsaved) : null;
      if (!turn.hit) return notes.replaceChildren(...[unchecked, unsaved].filter(Boolean));
      if (turn.check) solution.className = `solution ${turn.check.correct ? 'right' : 'wrong'}`;
      solution.replaceChildren(...[...(turn.check ? verdictNodes(turn.answer, turn.check) : [unchecked]), unsaved].filter(Boolean));
    }

    let judged = null; // Urteil zu einem Satz, auf den die Figur wegen eines Fehlers nicht reagiert hat
    async function say(e) {
      e.preventDefault();
      if (running) return;
      if (answered) return step();
      const answer = input.value.trim();
      if (!plain(answer)) return input.focus();
      running = true;
      submit.disabled = true;
      input.readOnly = true;
      notes.replaceChildren();
      served.replaceChildren();
      outcome.className = 'outcome';
      outcome.replaceChildren(h('p', { class: 'muted' }, view.listening));
      // Beides gleichzeitig. Die Reaktion der Figur wartet nicht auf die Satzpruefung.
      const check = () => checkSentence(ask, { task: need.check, answer }, signal).catch(() => null);
      const checking = judged?.answer === answer ? judged.checking.then((found) => found ?? check()) : check();
      let reaction;
      try {
        reaction = await askReaction(ask, scene, { says: need.says, answer }, signal);
      } catch (error) {
        if (signal.aborted) return;
        // Der Zug zaehlt nicht: kein Herz weg, der Satz bleibt stehen, sein Urteil gilt fuer den naechsten Versuch.
        judged = { answer, checking };
        unlock();
        outcome.replaceChildren(h('p', { class: 'problem' }, error.message));
        return input.focus();
      }
      if (signal.aborted) return;
      const turn = game.turn(answer, reaction);
      const action = scene.actions[reaction.action];
      const shown = serving(action, reaction.amount);
      answered = turn.hit || !game.hearts;
      served.replaceChildren(dish(action.icon, shown));
      outcome.className = `outcome ${turn.hit ? 'right' : 'wrong'}`;
      outcome.replaceChildren(...[
        h('p', { class: 'verdict' }, shown.text),
        turn.hit ? null : h('p', {}, reaction.action === 'versteht_nicht'
          ? 'Sie weiß nicht, was du möchtest. Ist jedes Wort Portugiesisch?' : `${view.arrived}: "${reaction.heard}"`),
        turn.hit ? null : h('p', { class: 'muted' }, game.hearts
          ? `Ein Herz weg, noch ${game.hearts}. Sag es anders.`
          : view.lastHeart),
      ].filter(Boolean));
      if (turn.hit) {
        progress.value = game.solved;
        help.hidden = words.hidden = true; // Platz fuer das Urteil
        solution.replaceChildren(h('p', { class: 'muted' }, 'Dein Satz wird geprüft…'));
      } else {
        hearts.replaceChildren(heartRow(game.hearts, true));
        if (!game.hearts) place.fall();
      }
      unlock();
      input.focus({ preventScroll: true }); // Nach einem Treffer heisst die Eingabetaste "Weiter".
      picture.scrollIntoView({ block: 'nearest' });
      judge(turn, checking, () => show(turn));
    }

    const form = h('form', { class: 'card', onsubmit: say },
      h('p', { class: 'task' }, need.task), help, words, input, submit, notes, solution); // Urteil unter dem Knopf, damit er bleibt, wo er ist
    draw(
      h('div', { class: 'bar' },
        button('Beenden', home, 'link'),
        h('span', { class: 'muted' }, `${scene.title} · ${game.solved + 1} von ${game.total}`),
        hearts),
      progress,
      picture,
      form);
    input.focus();
  }

  // ---------- Ende ----------

  function entry({ need, answer, hit, check, unsaved }) {
    const better = (label) => h('p', {}, `${label} `, pt('strong', check.improved), ' ', listenTo(check.improved));
    let verdict;
    if (check === undefined) verdict = h('p', { class: 'muted' }, 'Wird noch geprüft…');
    else if (!check) verdict = h('p', { class: 'muted' }, hit ? 'Nicht geprüft.' : 'Nicht geprüft, darum gibt es hier keinen Vorschlag.');
    else if (!hit) verdict = check.correct ? h('p', { class: 'muted' }, 'Der Satz stimmt, passt hier aber nicht.') : better('So hättest du es sagen können:');
    else verdict = check.correct ? h('p', { class: 'muted' }, 'Ohne Fehler.') : better('Besser:');
    return h('li', {},
      h('p', { class: 'muted' }, need.task),
      h('p', {}, hit ? 'Dein Satz: ' : 'Dein letzter Versuch: ', pt('span', answer)),
      verdict,
      unsaved ? h('p', { class: 'problem' }, unsaved) : null);
  }

  function finish() {
    busy(false);
    const won = game.result === 'won';
    const turns = game.summary();
    const list = h('ul', { class: 'errors' });
    listed = () => list.replaceChildren(...turns.map(entry));
    listed();
    const place = PLACES[view.place]();
    if (!won) place.fall();
    const again = button('Nochmal spielen', start, 'primary');
    draw(h('section', { class: 'panel center result' },
      won ? cheer() : place.end(view.face),
      h('h2', {}, won ? view.won : view.lost),
      h('p', {}, won
        ? `${view.who} hat alle ${game.total} Wünsche verstanden. Übrige Herzen: ${game.hearts} von ${HEARTS}.`
        : `${view.rescue} Erfüllte Wünsche: ${game.solved} von ${game.total}.`),
      list,
      h('div', { class: 'row' }, again, button('Zur Übersicht', home))));
    window.scrollTo(0, 0);
    node.closest('main')?.scrollTo(0, 0);
    again.focus({ preventScroll: true });
  }

  load();
  return { node, leave: () => { abort.abort(); hush(); } };
}
