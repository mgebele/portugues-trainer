// Oberflaeche. Aendert Daten nur ueber commands (siehe commands.js).
import { applyChanges, diff } from './changes.js';
import { commands, everydayGroup, findEveryday } from './commands.js';
import { MASTERED, day, isDue, sessionCards, nextQueue, startOfDayIn, mixedUp } from './learn.js';
import * as store from './store.js';
import { state } from './store.js'; // immer der aktuelle Stand, nur zum Lesen
import { speak, speechProblem } from './speech.js';
import { suggestGerman, suggestPortuguese } from './dictionary.js';
import { coachAvailable } from './coach.js';
import { button, cheer, date, h } from './dom.js';
import { MIN_CARDS } from './memory.js';
import { gameCards, memoryPanel, memoryView } from './memory-view.js';
import { recordView } from './record-view.js';
import { planOver } from './profile.js';
import { orderText, progressView, summary } from './progress-view.js';
import { isDrawing, isWikimedia, searchImages, wiki } from './images.js';

const root = document.querySelector('main');

// Gemeinsamer Stand beim Programm auf dem PC: { local, offer, notice }. null: eigener Stand in diesem Browser.
let shared = null;

// Zeichnet die offene Ansicht neu, wenn der Agent etwas geaendert hat. Leer, solange der Nutzer lernt oder ein Formular ausfuellt.
let redraw = null;
// Raeumt die offene Ansicht auf, wenn eine andere kommt, z. B. um laufende Anfragen abzubrechen.
let leave = null;
let assistant = false; // Der Chat ist da, dann gibt es auch Satzuebung und Ueberlebens-Spiel.
let tutor = null; // Tagesplan, Erklaerung und Auswertung (tutor-view.js), nur mit dem Assistenten.
let photoEntry = null; // "Foto wird Karte" (photo-view.js), nur mit dem Assistenten und angemeldet sichtbar.
let order = null; // Auftrag an den Assistenten, siehe chat.js.
let signedIn = false; // bei ChatGPT angemeldet, erst dann nimmt der Assistent Auftraege an
let drawnOn = ''; // Tag, an dem die Ansicht gezeichnet wurde: Ueber Nacht werden Karten faellig.
let quiet = false; // Die Ansicht wird nur neu gezeichnet, nicht neu geoeffnet: dann ohne Einblenden.

// Zeichnet, ohne dass die Seite noch einmal einblendet.
function quietly(draw) {
  quiet = true;
  try {
    draw();
  } finally {
    quiet = false;
  }
}

const show = (...nodes) => {
  leave?.();
  leave = null;
  redraw = null;
  root.classList.toggle('enter', !quiet);
  root.replaceChildren(...nodes.flat().filter(Boolean));
  if (document.activeElement === document.body) root.focus({ preventScroll: true }); // sonst beginnt die Tabtaste ganz oben
  drawnOn = day(Date.now());
  window.scrollTo(0, 0);
  root.scrollTo(0, 0); // neben dem Chat scrollt nur dieser Bereich
};
const isWeb = (url) => /^https?:\/\//i.test(url ?? '');
const cardsOf = (groupId) => state.cards.filter((c) => c.groupId === groupId);

const run = (name, args) => store.update((draft) => commands[name].run(draft, args));

// Fuer Formulare und Rueckfragen: base ist der Stand, den der Nutzer dabei vor sich hatte. Uebernommen wird nur, was er
// daran geaendert hat. Liefert, wie viel nicht mehr passte, weil dieselbe Stelle inzwischen anderswo geaendert wurde.
async function edit(base, name, args) {
  const after = structuredClone(base);
  commands[name].run(after, args);
  const changes = diff(base, after);
  return changes.length ? store.update((draft) => applyChanges(draft, changes)) : 0;
}

// Fuer Knoepfe ohne eigenen Platz fuer Meldungen.
const tried = (action) => async (e) => {
  try {
    await action(e);
  } catch (error) {
    alert(`Das ging nicht: ${error.message}`);
  }
};

// ---------- Bilder, GIFs, Videos ----------

const blobUrls = new Map();

function mediaNode(media, alt = '') {
  if (!media) return h('div', { class: 'media empty' }, 'Kein Bild');
  if (media.type === 'emoji') return h('div', { class: 'media emoji' }, media.text);
  const el = media.type === 'video'
    ? h('video', { autoplay: true, loop: true, muted: true, playsInline: true })
    : h('img', { alt });
  if (media.blobId) {
    if (blobUrls.has(media.blobId)) el.src = blobUrls.get(media.blobId);
    else store.getMedia(media.blobId).then((blob) => {
      if (!blob) return el.dispatchEvent(new Event('error')); // wie ein Bild, das nicht laedt
      blobUrls.set(media.blobId, URL.createObjectURL(blob));
      el.src = blobUrls.get(media.blobId);
    }).catch((error) => {
      console.warn(error);
      el.dispatchEvent(new Event('error'));
    });
  } else {
    // Wikimedia und ARASAAC erlauben CORS; so kann der Service Worker die Bilder sauber zwischenspeichern.
    if (isWikimedia(media.url) || isDrawing(media.url)) el.crossOrigin = 'anonymous';
    el.src = media.url;
  }
  return h('div', { class: isDrawing(media.url) ? 'media drawing' : 'media' }, el);
}

function creditNode(credit) {
  if (!credit) return null;
  const text = ['Bild:', credit.author, credit.license].filter(Boolean).join(' ');
  return h('p', { class: 'credit' },
    isWeb(credit.source) ? h('a', { href: credit.source, target: '_blank', rel: 'noopener' }, text) : text);
}

// ---------- Startseite ----------

function levelBar(cards) {
  const names = ['Level 1', 'Level 2', 'Level 3', 'Sitzt'];
  const counts = names.map((_, i) => cards.filter((c) => c.level === i + 1).length);
  // Balken: Sitzt zuerst, dann Level 3 und 2. Level 1 ist der leere Rest.
  const part = (level) => {
    const span = h('span', { class: `l${level}` });
    span.style.width = `${cards.length ? (100 * counts[level - 1]) / cards.length : 0}%`;
    return span;
  };
  return h('div', {},
    h('div', { class: 'meter', role: 'img', 'aria-label': `${counts[3]} von ${cards.length} Karten sitzen` }, part(4), part(3), part(2)),
    h('div', { class: 'levels' }, names.map((name, i) =>
      h('div', {}, h('strong', {}, String(counts[i])), h('span', { class: `l${i + 1}` }, name)))));
}

function groupPanel(group) {
  const cards = cardsOf(group.id);
  const due = sessionCards(cards, Date.now());
  const waiting = cards.filter((c) => c.level < MASTERED || c.due).map((c) => c.due); // ohne die Gelernten ohne Termin
  const sitting = cards.every((c) => c.level === MASTERED);
  let status = 'Noch keine Karten';
  if (due.length) status = `${due.length} Karten fällig (${due[0].level < MASTERED ? `Level ${due[0].level}` : 'Wiederholung'})`;
  else if (waiting.length) status = `${sitting ? 'Alle Karten sitzen. ' : ''}Weiter am ${new Date(Math.min(...waiting)).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}`;
  else if (cards.length) status = 'Alle Karten sitzen';

  return h('section', { class: 'panel' },
    h('h2', {}, group.name),
    h('p', { class: 'muted' }, status),
    cards.length ? levelBar(cards) : null,
    h('div', { class: 'row' },
      due.length ? button('Lernen', () => startSession(group.name, due), 'primary') : null,
      !due.length && cards.length ? button('Frei üben', () => startSession(group.name, cards)) : null,
      button('Karten', () => showGroup(group.id))));
}

// Solange es keine Einstufung gibt und wenn ihr Plan abgelaufen ist.
function placementPanel() {
  const over = planOver(state.profile, Date.now());
  if (state.profile && !over) return null;
  return h('section', { class: 'panel' },
    h('h2', {}, over ? 'Dein Lernplan ist zu Ende' : 'Wo stehst du?'),
    h('p', { class: 'muted' }, over
      ? `Die vier Wochen sind vorbei. ${assistant ? 'Stufe dich neu ein, dann bekommst du einen neuen Plan.' : 'Einen neuen Plan gibt es mit dem Assistenten.'}`
      : assistant ? 'Ein paar Fragen und zehn kleine Aufgaben. Daraus wird dein Lernplan für vier Wochen.'
        : 'Ein paar Fragen. Du schätzt selbst ein, was du schon kannst.'),
    h('div', { class: 'row' }, button(over ? 'Neu einstufen' : 'Einstufung starten', tried(startPlacement), 'primary')));
}

function showHome() {
  const mistakes = commands.getMistakes.run(state).map((m) => state.cards.find((c) => c.id === m.cardId));
  const fileInput = h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: (e) => restore(e.target.files[0]) });
  const newGroup = h('input', { placeholder: 'Neue Gruppe', 'aria-label': 'Name der neuen Gruppe', required: true });

  show(
    shared?.notice ? h('p', { class: 'problem' }, shared.notice) : null,
    shared?.offer ? offerPanel() : null,
    tutor?.today,
    h('div', { class: 'quick' }, button('Neues Wort', tried(() => quickAdd()), 'primary'), photoEntry),
    placementPanel(),
    memoryPanel({ groups: state.groups, cards: state.cards, choice: memoryChoice, start: startMemory }),
    assistant ? h('section', { class: 'panel' },
      h('h2', {}, 'Überlebens-Spiel'),
      h('p', { class: 'muted' }, 'Sag auf Portugiesisch, was du brauchst. Du wirst beim Wort genommen.'),
      h('div', { class: 'row' }, [['esstisch', '🍽️ Am Esstisch'], ['baeckerei', '🥖 In der Bäckerei'], ['bus', '🚌 Im Bus']]
        .map(([id, title]) => button(title, tried(() => startScene(id)), 'primary')))) : null,
    // Nur am PC selbst: Im Heimnetz gibt es kein Mikrofon.
    assistant && shared?.local ? h('section', { class: 'panel' },
      h('h2', {}, 'Mit Ana reden'),
      h('p', { class: 'muted' }, 'Ein kurzes Gespräch mit einer KI-Lehrerin. Sie übt deine fälligen Wörter und zeigt dir deine Fehler.'),
      h('div', { class: 'row' }, button('Zu Ana', tried(startTalk), 'primary'))) : null,
    state.groups.map(groupPanel),
    assistant ? h('section', { class: 'panel' },
      h('h2', {}, 'Ganze Sätze'),
      h('p', { class: 'muted' }, 'Fünf kleine Alltagssituationen. Du schreibst, der Assistent erklärt deine Fehler.'),
      h('div', { class: 'row' }, button('Sätze üben', tried(() => startSentences()), 'primary'))) : null,
    mistakes.length ? h('section', { class: 'panel' },
      h('h2', {}, 'Meine Fehler'),
      h('p', { class: 'muted', lang: 'pt-BR' }, mistakes.slice(0, 5).map((c) => c.pt).join(', ')),
      h('div', { class: 'row' }, button('Fehler üben', () => startSession('Meine Fehler', mistakes)))) : null,
    h('form', {
      class: 'row',
      onsubmit: tried(async (e) => { e.preventDefault(); const g = await run('addGroup', { name: newGroup.value }); showGroup(g.id); }),
    }, newGroup, h('button', {}, 'Anlegen')),
    h('section', { class: 'panel' },
      h('h2', {}, 'Fortschritt'),
      h('p', { class: 'muted' }, summary(state.cards)),
      h('div', { class: 'row' }, button('Fortschritt ansehen', showProgress))),
    h('section', { class: 'panel record-link' },
      h('h2', {}, 'Lernakte'),
      h('p', { class: 'muted' }, 'Deine Zahlen und was über dein Lernen festgehalten ist.'),
      h('div', { class: 'row' }, button('Lernakte öffnen', showRecord))),
    h('footer', {},
      h('p', { class: 'muted' }, !shared ? 'Dein Lernstand liegt nur auf diesem Gerät.'
        : shared.local ? 'Dein Lernstand liegt auf diesem PC. Verbundene Geräte nutzen denselben.' : 'Dein Lernstand liegt auf deinem PC.'),
      h('div', { class: 'row' }, button('Sichern', tried(backup), 'link'), button('Wiederherstellen', () => fileInput.click(), 'link'),
        shared?.local ? button('Handy verbinden', tried(showDevices), 'link') : null),
      fileInput));
  redraw = showHome;
  tutor?.check();
}

function showRecord() {
  show(
    h('div', { class: 'bar' }, button('Zurück', showHome, 'link')),
    recordView({
      state, levels: levelBar(state.cards), run, edit, assistant, order,
      restart: tried(startPlacement),
      redraw: () => {
        const [top, y] = [root.scrollTop, window.scrollY];
        quietly(showRecord);
        root.scrollTop = top;
        window.scrollTo(0, y);
      },
    }));
  redraw = showRecord;
}

// Wie viel Alltagssprache die Karten abdecken, siehe coverage.js.
function showProgress() {
  show(
    h('div', { class: 'bar' }, button('Zurück', showHome, 'link')),
    progressView({
      state,
      now: Date.now(),
      onOrder: signedIn ? (words) => order(orderText(words)) : null,
      onWord: tried((word) => quickAdd(null, word)),
    }));
  redraw = showProgress;
}

// picked: ein schon gewaehltes Foto fuer die neue Karte.
async function quickAdd(picked = null, word = '') {
  const group = findEveryday(state) ?? await store.update(everydayGroup);
  showForm(group.id, null, '', picked, word);
}

const size = ({ cards, log }) => `${cards.length} Karten, ${log.length} Antworten`;
const refusedText = (n) => (n ? `${n === 1 ? 'Ein eigenes Foto oder Video konnte' : `${n} eigene Fotos oder Videos konnten`} nicht übernommen werden (Format oder Größe). Die Karten sind da.` : '');

// In diesem Browser liegt noch ein eigener Stand, der nie in den gemeinsamen gekommen ist.
function offerPanel() {
  const { offer } = shared;
  return h('section', { class: 'panel' },
    h('h2', {}, 'Alter Lernstand in diesem Browser'),
    h('p', {}, `Hier liegen noch ${size(offer)}. Der gemeinsame Stand hat ${size(state)}.`),
    h('div', { class: 'row' },
      button('Alten Stand übernehmen', tried(async () => {
        if (!confirm(`Den gemeinsamen Lernstand (${size(state)}) durch den alten aus diesem Browser (${size(offer)}) ersetzen? Das gilt für PC und Handy. Vorher entsteht auf dem PC eine Sicherungskopie.`)) return;
        const { moveIn } = await import('./shared.js');
        const { refused } = await moveIn({ shared: shared.backend, own: store.own, state: offer, save: store.replace });
        shared = { ...shared, offer: null, notice: refusedText(refused) };
        showHome();
      })),
      button('Nicht mehr fragen', tried(async () => {
        await store.own.markMoved();
        shared = { ...shared, offer: null };
        showHome();
      }))));
}

async function showDevices() {
  const { devicesView } = await import('./devices.js');
  show(h('div', { class: 'bar' }, button('Zurück', showHome, 'link')), devicesView());
  redraw = () => {}; // aktualisiert sich selbst
}

async function backup() {
  const link = h('a', {
    href: URL.createObjectURL(await store.exportBackup()),
    download: `portugues-sicherung-${new Date().toISOString().slice(0, 10)}.json`,
  });
  link.click();
}

async function restore(file) {
  if (!file) return;
  try {
    const data = await store.readBackup(file);
    if (!confirm(shared
      ? `Sicherung laden (${size(data.state)})? Sie ersetzt den gemeinsamen Lernstand für PC und Handy (${size(state)}). Vorher entsteht auf dem PC eine Sicherungskopie.`
      : `Sicherung mit ${data.state.cards.length} Karten laden? Der jetzige Stand wird ersetzt.`)) return;
    const refused = await store.restoreBackup(data);
    if (shared) shared.notice = refusedText(refused);
    showHome();
  } catch (error) {
    alert(`Wiederherstellen ging nicht: ${error.message}`);
  }
}

// ---------- Lernen ----------

// plan: Zeitpunkt des Tagesplans, wenn die Runde aus ihm kommt.
function startSession(title, cards, plan) {
  const queue = cards.map((c) => c.id).sort(() => Math.random() - 0.5);
  showCard({ title, queue, total: queue.length, plan, answers: [] });
}

function showCard(session) {
  // Nur die erste Karte blendet die ganze Seite ein, danach dreht sich nur noch die Karte.
  if (session.shown !== undefined && !quiet) return quietly(() => showCard(session));
  // Der Agent kann inzwischen Karten der Runde geloescht haben.
  const queue = session.queue.filter((id) => state.cards.some((c) => c.id === id));
  session = { ...session, queue, total: session.total - session.queue.length + queue.length };
  if (!session.queue.length) {
    // Die Auswertung kommt nach und steht unter dem Knopf, damit er nicht wegspringt.
    const review = session.answers.some((a) => !a.correct) ? tutor?.review(session.answers) : null;
    show(h('section', { class: 'panel center' },
      cheer(),
      h('h2', {}, 'Geschafft'),
      h('p', {}, `Alle ${session.total} Karten richtig.`),
      button('Zur Übersicht', showHome, 'primary'),
      review));
    redraw = () => {}; // Runde vorbei, eine neue darf beginnen
    if (session.plan && session.total) run('finishPlan', { t: session.plan }).then(() => tutor?.check(), console.warn);
    return;
  }
  const card = state.cards.find((c) => c.id === session.queue[0]);
  let result = null;

  const input = h('input', {
    class: 'answer', placeholder: 'Auf Portugiesisch', 'aria-label': 'Antwort auf Portugiesisch', lang: 'pt-BR',
    autocomplete: 'off', autocapitalize: 'off', spellcheck: false,
  });
  const submit = h('button', { class: 'primary' }, 'Prüfen');
  const solution = h('div', { class: 'solution', 'aria-live': 'polite' });
  const hint = card.hint ? h('p', { class: 'hint' }, card.de)
    : button('Deutsch zeigen', (e) => e.target.replaceWith(h('p', { class: 'hint' }, card.de)), 'link');

  async function check(e) {
    e.preventDefault();
    if (result) return showCard({ ...session, queue: nextQueue(session.queue, result.correct) });
    if (!state.cards.some((c) => c.id === card.id)) return showCard(session);
    if (!input.value.trim()) return input.focus();
    submit.disabled = true;
    try {
      result = await run('submitAnswer', { cardId: card.id, answer: input.value });
    } catch (error) {
      if (!state.cards.some((c) => c.id === card.id)) return showCard(session); // inzwischen am anderen Geraet geloescht
      solution.className = 'solution wrong';
      solution.replaceChildren(h('p', {}, `Nicht gespeichert: ${error.message}`));
      return;
    } finally {
      submit.disabled = false;
    }
    const { pt, de } = result.card;
    const other = result.correct ? mixedUp(state.cards, result.card, input.value) : null;
    session.answers.push({ id: card.id, pt, de, answer: input.value, correct: result.correct });
    submit.textContent = 'Weiter';
    input.readOnly = true;
    solution.className = `solution ${result.correct ? 'right' : 'wrong'}`;
    solution.replaceChildren(...[
      h('p', { class: 'verdict' }, result.correct ? 'Richtig' : 'Noch nicht richtig'),
      h('div', { class: 'word' }, h('strong', { lang: 'pt-BR' }, pt), button('🔊 Anhören', () => speak(pt))),
      h('p', {}, de),
      other ? h('p', { class: 'mixed' }, 'Achtung: ', h('strong', { lang: 'pt-BR' }, other.pt), ` bedeutet "${other.de}".`) : null,
      speechProblem() ? h('p', { class: 'muted' }, speechProblem()) : null,
      creditNode(card.media?.credit),
    ].filter(Boolean));
    // Die Erklaerung kommt nach. Unter "Weiter", damit der Knopf bleibt, wo er ist. Wer weitergeht, bricht sie ab.
    const explanation = !result.correct && form.isConnected ? tutor?.explain(result.card, input.value) : null;
    if (explanation) {
      form.append(explanation.node);
      leave = explanation.stop;
    }
    root.scrollTo(0, root.scrollHeight); // "Weiter" soll neben dem Chat sichtbar sein; ohne Chat scrollt root nicht
    speak(pt);
  }

  const form = h('form', { class: 'card', onsubmit: check }, mediaNode(card.media), hint, input, solution, submit);
  const done = session.total - session.queue.length;
  const progress = h('progress', { max: session.total, value: session.shown ?? done, 'aria-label': 'Fortschritt der Runde' });
  session.shown = done;
  show(
    h('div', { class: 'bar' },
      button('Beenden', showHome, 'link'),
      h('span', { class: 'muted' }, `${session.title} · ${done} von ${session.total}`)),
    progress,
    form);
  input.focus();
  // Erst nach dem ersten Zeichnen, damit sich der Balken sichtbar fuellt.
  requestAnimationFrame(() => requestAnimationFrame(() => { progress.value = done; }));
}

// ---------- Memory ----------

const memoryChoice = { groupId: '', size: 12 };

function startMemory() {
  const cards = gameCards(state.cards, memoryChoice);
  if (cards.length < MIN_CARDS) return showHome(); // inzwischen geloescht
  const view = memoryView({
    cards: structuredClone(cards),
    mediaNode,
    save: (result) => run('logGame', result),
    over: () => { redraw = () => {}; }, // Spiel vorbei, eine neue Runde darf beginnen
    home: showHome,
    again: startMemory,
  });
  show(view.node); // waehrend des Spiels bleibt redraw leer: nichts zeichnet die Seite neu
  leave = view.leave;
  view.start();
}

// ---------- Ganze Saetze ----------

// Braucht den Assistenten, deshalb erst bei Bedarf geladen.
async function startSentences(topic) {
  const { sentencesView } = await import('./sentences-view.js');
  const view = sentencesView({ topic, home: showHome, busy: (on) => { redraw = on ? null : () => {}; } });
  show(view.node);
  leave = view.leave;
}

// ---------- Ueberlebens-Spiel ----------

// Braucht den Assistenten, deshalb erst bei Bedarf geladen.
async function startScene(id) {
  const [{ sceneView }, { SCENES }] = await Promise.all([import('./scene-view.js'), import('./scenes.js')]);
  const view = sceneView({ scene: SCENES.find((s) => s.id === id), home: showHome, busy: (on) => { redraw = on ? null : () => {}; } });
  show(view.node);
  leave = view.leave;
}

// ---------- Mit Ana reden ----------

// Braucht das Programm auf dem PC, deshalb erst bei Bedarf geladen.
async function startTalk() {
  const { talkView } = await import('./talk-view.js');
  const view = talkView({
    getState: () => state, run, review: tutor.reviewConversation, order, home: showHome,
    busy: (on) => { redraw = on ? null : () => {}; },
  });
  show(view.node);
  leave = view.leave;
}

// ---------- Einstufung ----------

async function startPlacement() {
  const { placementView } = await import('./placement-view.js');
  const view = placementView({
    assistant, getState: () => state, run, sync: store.sync, order, home: showHome, record: showRecord,
    busy: (on) => { redraw = on ? null : () => {}; },
  });
  show(view.node);
  leave = view.leave;
}

// Messung mit dem echten Modell, nur am PC selbst unter #satztest.
async function openSentenceTest() {
  if (location.hash !== '#satztest' || !shared?.local) return;
  history.replaceState(null, '', './');
  const { testView } = await import('./sentences-view.js');
  const view = testView({ home: showHome });
  show(view.node);
  leave = view.leave;
}

// ---------- Karten verwalten ----------

function showGroup(groupId) {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return showHome();
  const cards = cardsOf(groupId);
  const base = state;
  const term = (card) => (isDue(card, Date.now()) ? 'fällig' : card.due ? date(card.due) : '');
  show(
    h('div', { class: 'bar' }, button('Zurück', showHome, 'link')),
    h('h2', {}, group.name),
    h('div', { class: 'row' }, button('Neue Karte', () => showForm(groupId), 'primary')),
    h('ul', { class: 'list' }, cards.map((card) => h('li', {},
      h('button', { type: 'button', onclick: () => showForm(groupId, card) },
        mediaNode(card.media),
        h('span', {}, h('strong', { lang: 'pt-BR' }, card.pt), h('small', {}, card.de)),
        h('span', { class: 'term' }, h('small', {}, card.level < MASTERED ? `Level ${card.level}` : 'Sitzt'), h('small', {}, term(card))))))),
    button('Gruppe löschen', tried(async () => {
      if (!confirm(`Gruppe "${group.name}" mit ${cards.length} Karten löschen? Das kann man nicht rückgängig machen.`)) return;
      if (!await edit(base, 'removeGroup', { groupId })) return showHome();
      showGroup(groupId);
      alert(`In "${group.name}" sind inzwischen neue Karten. Diese und die Gruppe sind noch da.`);
    }), 'link danger'));
  redraw = () => showGroup(groupId);
}

async function shrink(file, max = 1000) {
  if (!/^image\/(jpe?g|png|webp|heic|heif)$/i.test(file.type)) return file; // GIFs und Videos bleiben
  const image = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = h('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // Durchsichtiges wuerde in JPEG sonst schwarz
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const small = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  return small && small.size < file.size ? small : file;
}

const isVideo = (nameOrType) => /^video\/|\.(mp4|webm|mov)(\?|$)/i.test(nameOrType);

// Legt eine gewaehlte Datei ab und liefert das Bildfeld der Karte.
async function storeMedia(type, file) {
  const blobId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  await store.putMedia(blobId, await shrink(file));
  return { type, blobId };
}

function showForm(groupId, card = null, saved = '', picked = null, word = '') {
  let base = state;
  let media = card?.media ?? null;
  let file = null;
  let previewUrl = null;

  const pt = h('input', { value: card?.pt ?? word, required: true, lang: 'pt-BR', autocapitalize: 'off' });
  const de = h('input', { value: card?.de ?? '', required: true, lang: 'de' });
  const group = h('select', {}, state.groups.map((g) => h('option', { value: g.id }, g.name)));
  group.value = card?.groupId ?? groupId;
  const hint = h('input', { type: 'checkbox', checked: card?.hint ?? false });
  // Naechster Termin. Ein vergangener zeigt heute, leer heisst: keiner gesetzt.
  const planned = card?.due ? day(Math.max(card.due, Date.now())) : '';
  const term = card ? h('input', { type: 'date', value: planned, min: day(Date.now()), max: day(startOfDayIn(Date.now(), 365)) }) : null;
  const preview = h('div', {}, mediaNode(media));
  const results = h('div', { class: 'results' });
  const message = h('p', { class: 'muted', 'aria-live': 'polite' }, saved);

  // Ist nur eines der beiden Woerter da, schlaegt das Woerterbuch das andere vor.
  const suggestions = h('div', { class: 'suggest', 'aria-live': 'polite' });
  let asked = '';

  let searched = '';
  let searches = 0;
  function offerImages() {
    const term = de.value.trim();
    const key = `${pt.value.trim()} ${term}`;
    if (card || media || !term || !pt.value.trim() || key === searched) return;
    searched = key;
    search();
  }

  async function suggest() {
    offerImages();
    const [from, to, lookup] = pt.value.trim() ? [pt, de, suggestGerman] : [de, pt, suggestPortuguese];
    const term = from.value.trim();
    const key = term && !to.value.trim() ? `${from.lang} ${term}` : '';
    if (key && key === asked) return;
    asked = key;
    suggestions.replaceChildren();
    if (!key) return;
    const note = (text) => suggestions.replaceChildren(h('p', { class: 'muted' }, text));
    note('Suche Vorschlag…');
    try {
      const found = await lookup(term, wiki);
      if (asked !== key) return; // inzwischen wurde etwas anderes getippt
      if (!found.length) return note('Kein Vorschlag im Wörterbuch. Bitte selbst eintragen.');
      suggestions.replaceChildren(
        ...found.map((s) => h('button', {
          type: 'button',
          onclick: () => { to.value = s.value; asked = ''; suggestions.replaceChildren(); offerImages(); },
        }, h('strong', { lang: to.lang }, s.value), s.note ? h('small', {}, s.note) : null)),
        h('p', { class: 'credit' },
          h('a', { href: 'https://de.wiktionary.org', target: '_blank', rel: 'noopener' }, 'Vorschläge: Wiktionary, CC BY-SA')));
    } catch (error) {
      console.warn(error);
      if (asked !== key) return;
      asked = '';
      note('Vorschlag ging nicht. Bist du online? Du kannst das Wort auch selbst eintragen.');
    }
  }

  for (const field of [pt, de]) {
    field.addEventListener('change', suggest);
    // Eingabetaste holt erst den Vorschlag, statt das halbe Formular abzuschicken.
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || (pt.value.trim() && de.value.trim())) return;
      e.preventDefault();
      suggest();
    });
  }

  function choose(next, nextFile = null) {
    media = next;
    file = nextFile;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = file ? URL.createObjectURL(file) : null;
    preview.replaceChildren(mediaNode(file ? { type: media.type, url: previewUrl } : media));
  }

  const pick = (e) => {
    const picked = e.target.files[0];
    if (picked) choose({ type: isVideo(picked.type) ? 'video' : 'image' }, picked);
  };
  const upload = h('input', { type: 'file', accept: 'image/*,video/*', onchange: pick });
  // Eigener Knopf: Die Dateiauswahl von Android bietet die Kamera nicht immer an.
  const camera = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: pick });
  camera.setAttribute('capture', 'environment');
  const link = h('input', {
    type: 'url', placeholder: 'https://…',
    onchange: (e) => {
      const url = e.target.value.trim();
      if (isWeb(url)) choose({ type: isVideo(url) ? 'video' : 'image', url });
      else if (url) message.textContent = 'Der Link muss mit http:// oder https:// beginnen.';
    },
  });

  async function search() {
    const term = de.value.replace(/^(der|die|das) /i, '').trim() || pt.value.trim();
    if (!term) { message.textContent = 'Erst ein Wort eintragen.'; return; }
    message.textContent = 'Suche…';
    const turn = ++searches;
    try {
      const found = await searchImages(term, pt.value);
      if (turn !== searches) return; // inzwischen laeuft eine neuere Suche
      message.textContent = found.length ? '' : 'Nichts gefunden.';
      results.replaceChildren(...found.map((m) => h('button', { type: 'button', onclick: () => choose(m) },
        h('img', { src: m.url, alt: 'Vorschlag', crossOrigin: 'anonymous', class: isDrawing(m.url) ? 'drawing' : '' }))));
    } catch (error) {
      if (turn === searches) message.textContent = `Suche ging nicht: ${error.message}`;
    }
  }

  async function save(e) {
    e.preventDefault();
    const another = e.submitter?.value === 'another';
    try {
      if (file) {
        media = await storeMedia(media.type, file);
        file = null;
      }
      const fields = { id: card?.id, groupId: group.value, pt: pt.value, de: de.value, media, hint: hint.checked };
      // Zweites Speichern nach einem Konflikt: Was der Nutzer nicht angefasst hat, bleibt, wie es inzwischen ist.
      const current = card && base.cards.find((c) => c.id === card.id);
      if (current && current !== card) {
        if (fields.groupId === card.groupId) fields.groupId = current.groupId;
        if (fields.media === card.media) fields.media = current.media;
        for (const key of ['pt', 'de', 'hint']) if (fields[key] === card[key]) fields[key] = current[key];
      }
      if (!card) await run('saveCard', fields);
      else {
        let left = await edit(base, 'saveCard', fields);
        if (term.value && term.value !== planned) left += await edit(base, 'setDue', { cardIds: [card.id], day: term.value });
        if (left) {
          // Eingaben stehen lassen. Erst ein zweites Speichern ueberschreibt, was jetzt dort steht.
          base = state;
          const other = state.cards.find((c) => c.id === card.id);
          message.textContent = other
            ? `Diese Karte wurde inzwischen auch woanders geändert oder beantwortet. Dort steht jetzt: ${other.pt} - ${other.de}. Noch einmal "Speichern" übernimmt deine Eingaben.`
            : 'Diese Karte wurde inzwischen gelöscht.';
          return;
        }
      }
    } catch (error) {
      message.textContent = `Speichern ging nicht: ${error.message}`;
      return;
    }
    if (another) showForm(group.value, null, `"${pt.value}" gespeichert.`);
    else showGroup(group.value);
  }

  show(
    h('div', { class: 'bar' }, button('Zurück', () => showGroup(groupId), 'link')),
    h('h2', {}, card ? 'Karte ändern' : 'Neue Karte'),
    h('form', { class: 'fields', onsubmit: save },
      card ? null : h('p', { class: 'muted' }, 'Ein Wort eintragen, das andere schlägt die App vor.'),
      h('label', {}, 'Portugiesisch', pt),
      h('label', {}, 'Deutsch', de),
      suggestions,
      h('label', {}, 'Gruppe', group),
      term ? h('label', {}, `Nächster Termin${isDue(card, Date.now()) ? ' (jetzt fällig)' : ''}`, term) : null,
      preview,
      h('div', { class: 'row' }, button('Foto aufnehmen', () => camera.click()), button('Freies Bild suchen', search), camera),
      message,
      results,
      h('label', {}, 'Foto, GIF oder kurzes Video vom Gerät', upload),
      h('label', {}, 'Oder Link zu einem Bild', link),
      h('label', { class: 'check' }, hint, 'Deutsch schon vor der Antwort zeigen'),
      h('div', { class: 'row' },
        h('button', { class: 'primary', value: 'save' }, 'Speichern'),
        card ? null : h('button', { value: 'another' }, 'Speichern und nächste')),
      card ? button('Karte löschen', tried(async () => {
        if (!confirm(`Karte "${card.pt}" löschen?`)) return;
        await edit(base, 'removeCard', { id: card.id });
        showGroup(groupId);
      }), 'link danger') : null));
  if (picked) choose({ type: 'image' }, picked);
  if (!card) pt.focus();
  if (word) suggest(); // beim Vorbelegen feuert kein change
}

// ---------- Start ----------

const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  const theme = localStorage.getItem('theme') ?? (dark.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#0f1413' : '#f4f7f5';
};
dark.addEventListener('change', applyTheme);
document.querySelector('#theme').addEventListener('click', () => {
  localStorage.setItem('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  applyTheme();
});
document.querySelector('#home').addEventListener('click', () => state && showHome());
applyTheme();

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn);

// Zeichnet neu, was sich geaendert haben kann.
function refresh() {
  tutor?.check(); // Der Tagesplan zeichnet sich selbst, auch wenn sonst Halbgetipptes stehen bleibt.
  // Halb Getipptes nicht wegwerfen.
  if (!redraw || [...root.querySelectorAll('input:not([type=file]), textarea')].some((i) => i.value)) return;
  const top = root.scrollTop;
  quietly(redraw);
  root.scrollTop = top;
}

const failed = (error) => show(h('p', { class: 'problem' }, `Die App kann nicht starten: ${error.message}`), button('Nochmal versuchen', () => location.reload()));

async function start() {
  const access = await coachAvailable();
  const onPc = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (access?.gone && (!onPc || (await store.own.peek()).moved)) {
    // Diese Seite kam aus dem Speicher des Browsers. Mit eigenen Karten weiterzulernen, gaebe zwei Staende.
    throw new Error(onPc ? 'Dein Lernstand liegt beim Programm auf diesem PC, und das läuft gerade nicht. Bitte starte es.'
      : 'Dein Lernstand liegt auf deinem PC, und der ist gerade nicht erreichbar. Läuft dort das Programm, und bist du im selben Netz?');
  }
  if (access?.local === undefined) {
    store.use(store.own, await store.own.load());
    showHome();
    return watch();
  }
  if (!access.paired) {
    const { pairView } = await import('./devices.js');
    return show(pairView(() => start().catch(failed)));
  }
  await startShared(access);
  await startChat(access).catch(console.warn);
  window.addEventListener('hashchange', tried(openSentenceTest));
  await openSentenceTest().catch(console.warn);
}

async function startShared({ local }) {
  const { createShared, moveIn, openShared } = await import('./shared.js');
  const backend = createShared();
  const begin = ({ state: opened, offer = null, refused = 0 }) => {
    store.use(backend, opened);
    shared = { local, backend, offer, notice: refusedText(refused) };
    showHome();
  };
  const found = await openShared({ shared: backend, own: store.own, fresh: store.freshState, local });
  if (!found.missing) begin(found);
  else {
    const reserve = found.reserve ?? store.freshState();
    await new Promise((resolve) => show(h('section', { class: 'panel' },
      h('h2', {}, 'Der gemeinsame Lernstand fehlt'),
      h('p', {}, 'Die Datei stand.json im Ordner .portugues-trainer auf diesem PC ist weg. Hast du sie verschoben, lege sie zurück und lade die Seite neu.'),
      h('p', {}, `Sonst kannst du mit ${found.reserve ? 'dem alten Stand aus diesem Browser' : 'den Startkarten'} neu beginnen (${size(reserve)}).`),
      h('div', { class: 'row' }, button('Neu laden', () => location.reload(), 'primary'),
        button('Neu beginnen', tried(async () => { begin(await moveIn({ shared: backend, own: store.own, state: reserve })); resolve(); }))))));
  }
  watch();
}

// Zurueck auf der Seite: zeigen, was inzwischen am anderen Geraet, auf einer zweiten Seite oder ueber Nacht passiert ist.
function watch() {
  const comeBack = async () => {
    if (document.hidden) return;
    const changed = await store.sync().catch(console.warn);
    if (changed || drawnOn !== day(Date.now())) refresh();
    else tutor?.check(); // vielleicht ist inzwischen ein neuer Tag
  };
  document.addEventListener('visibilitychange', comeBack);
  window.addEventListener('focus', comeBack);
}

// Der Assistent erscheint nur, wenn die App vom lokalen Programm (tools/coach) kommt.
async function startChat({ local }) {
  const { createChat } = await import('./chat.js');
  const { createTutor } = await import('./tutor-view.js');
  const { createPhotoEntry } = await import('./photo-view.js');
  let chat;
  photoEntry = createPhotoEntry({
    open: (node, stop) => { show(node); leave = stop; },
    busy: (on) => { redraw = on ? null : () => {}; },
    home: showHome,
    mediaNode,
    storePhoto: (file) => storeMedia('image', file),
    edit: (card) => showForm(card.groupId, card),
    manual: tried((picked) => quickAdd(picked)),
  });
  tutor = createTutor({
    getState: () => state,
    update: store.update,
    sync: store.sync,
    startPlan: (plan, cardIds) => startSession(plan.title, state.cards.filter((c) => cardIds.includes(c.id)), plan.t),
    startSentences: tried(() => startSentences()),
    order: (text) => chat.order(text),
    signInChanged: (on) => { signedIn = on; photoEntry.hidden = !on; },
    changed: refresh,
  });
  const fromLogin = location.hash === '#coach'; // Rueckkehr von der Anmeldung bei ChatGPT
  if (fromLogin) history.replaceState(null, '', './');
  chat = createChat({
    getState: () => state,
    update: store.update,
    sync: store.sync,
    openGroup: showGroup,
    startSession: (title, cardIds) => startSession(title, state.cards.filter((c) => cardIds.includes(c.id))),
    startSentences: tried(startSentences),
    startPlacement: tried(startPlacement),
    isBusy: () => !redraw,
    refresh,
    statusChanged: () => tutor.check(),
    storePhoto: (file) => storeMedia('image', file),
  }, { open: fromLogin, local });
  order = (text) => chat.order(text);
  assistant = true;
  refresh(); // die Startseite bekommt "Ganze Saetze" und das Ueberlebens-Spiel
}

start().catch(failed);
