// Oberflaeche zu plan.js und review.js: Runde fuer heute, Notizen, Erklaerung beim Ueben, Auswertung nach der Runde.
// Wird erst geladen, wenn das lokale Programm laeuft.
import { day } from './agent.js';
import { callCoach } from './coach.js';
import { commands } from './commands.js';
import { button, h } from './dom.js';
import { candidates, createPlanner } from './plan.js';
import { createExplainer, reviewRound } from './review.js';

const ask = async (request, signal) => (await callCoach('respond', request, signal)).output;

// app: { getState, update, sync, startPlan(plan, cardIds), startSentences(), order(text): false, wenn der Chat noch arbeitet,
//   signInChanged(angemeldet) }
export function createTutor(app) {
  let signedIn = false; // Ohne Anmeldung bleibt alles wie ohne Assistent.
  let shownToday = '';
  let shownNotes = '';
  const heading = h('h2', { tabIndex: -1 }, 'Heute');
  const body = h('div', { 'aria-live': 'polite' });
  // Beide Bereiche bleiben bestehen und wandern in jede neu gezeichnete Startseite.
  const today = h('section', { class: 'panel', hidden: true }, heading, body);
  const notes = h('section', { class: 'panel notes', hidden: true });
  const explainer = createExplainer(ask);
  const planner = createPlanner({ ask, getState: app.getState, update: app.update, sync: app.sync, onChange: draw });

  // ---------- Runde fuer heute ----------

  function content(plan, ids, open, busy, problem) {
    if (busy) return [h('p', { class: 'muted' }, 'Stellt deine Runde für heute zusammen…')];
    const again = (label, cls) => button(label, () => planner.again(plan?.t), cls);
    const failed = problem ? [h('p', { class: 'problem' }, problem), h('div', { class: 'row' }, again('Nochmal versuchen', plan ? '' : 'primary'))] : [];
    if (plan) {
      const buttons = [
        !plan.done && ids.length ? button(`Los (${ids.length} ${ids.length === 1 ? 'Karte' : 'Karten'})`, () => app.startPlan(plan, ids), 'primary') : null,
        open && !problem ? again('Neu planen') : null,
      ].filter(Boolean);
      return [
        h('p', {}, h('strong', {}, plan.title)),
        h('p', {}, plan.reason),
        plan.done ? h('p', { class: 'verdict' }, 'Für heute geschafft') : ids.length ? null : h('p', { class: 'muted' }, 'Die Karten dieser Runde gibt es nicht mehr.'),
        buttons.length ? h('div', { class: 'row' }, buttons) : null,
        ...failed,
      ];
    }
    if (failed.length) return failed;
    if (!open) {
      return [h('p', {}, 'Heute ist nichts fällig. Schön! Wenn du magst, übe ein paar Sätze.'),
        h('div', { class: 'row' }, button('Sätze üben', app.startSentences, 'primary'))];
    }
    return [h('div', { class: 'row' }, again('Runde vorschlagen', 'primary'))];
  }

  // Zeichnet nur, was sich geaendert hat: Sonst verloere ein Knopf den Fokus.
  function draw() {
    drawNotes();
    const state = app.getState();
    const plan = state.plan?.day === day(Date.now()) ? state.plan : null;
    const ids = plan?.cardIds.filter((id) => state.cards.some((c) => c.id === id)) ?? [];
    const open = candidates(state, Date.now()).length > 0;
    const { busy, problem } = planner;
    const next = JSON.stringify([signedIn, plan, ids, open, busy, problem]);
    if (next === shownToday) return;
    shownToday = next;
    today.hidden = !signedIn;
    app.signInChanged(signedIn);
    const focused = body.contains(document.activeElement);
    body.replaceChildren(...content(plan, ids, open, busy, problem).filter(Boolean));
    if (focused) heading.focus({ preventScroll: true });
  }

  // Beim Zeichnen der Startseite, bei der Rueckkehr zu ihr und nach An- oder Abmelden.
  async function check() {
    draw();
    if (!today.isConnected) return;
    signedIn = await callCoach('status').then((s) => Boolean(s.signedIn && s.plan), () => false);
    draw();
    if (signedIn && today.isConnected) await planner.open();
  }

  // ---------- Notizen ----------

  const title = h('h2', { tabIndex: -1 }, 'Notizen des Assistenten');

  async function remove({ id, text }) {
    if (!confirm(`Notiz "${text}" löschen?`)) return;
    try {
      await app.update((draft) => commands.removeNote.run(draft, { id }));
    } catch (error) {
      return alert(`Das ging nicht: ${error.message}`);
    }
    draw();
    title.focus({ preventScroll: true });
  }

  function drawNotes() {
    const saved = commands.getNotes.run(app.getState());
    const next = JSON.stringify(saved);
    if (next === shownNotes) return;
    shownNotes = next;
    notes.hidden = !saved.length;
    notes.replaceChildren(title, h('ul', { class: 'list' }, saved.map((note) => h('li', { class: 'bar' },
      h('span', {}, note.text),
      h('button', { type: 'button', class: 'link', 'aria-label': `Notiz löschen: ${note.text}`, onclick: () => remove(note) }, 'Löschen')))));
  }

  // ---------- Beim Ueben ----------

  // Kommt nach einer falschen Antwort unter die Loesung. stop bricht die Anfrage ab. Fehler stoeren nie.
  function explain(card, answer) {
    if (!signedIn) return null;
    const node = h('div', { class: 'explain', 'aria-live': 'polite' }, h('p', { class: 'muted' }, 'Der Assistent schaut sich den Fehler an…'));
    const abort = new AbortController();
    explainer(card, answer, abort.signal).then(({ mistake, thinking }) => {
      if (!abort.signal.aborted) node.replaceChildren(h('p', {}, mistake), h('p', { class: 'muted' }, thinking));
    }, (error) => {
      if (!abort.signal.aborted) console.warn(error);
      node.remove();
    });
    return { node, stop: () => abort.abort() };
  }

  // ---------- Nach der Runde ----------

  function suggestions(cards) {
    if (!cards.length) return [];
    const message = h('p', { class: 'muted' });
    const create = button('Diese Karten anlegen', () => {
      const list = cards.map((c) => `- ${c.pt} - ${c.de}`).join('\n');
      if (!app.order(`Lege diese Karten an, jede mit Bild oder Emoji, in einer passenden vorhandenen Gruppe, sonst in "Alltag":\n${list}`)) {
        message.textContent = 'Der Assistent arbeitet gerade noch. Bitte gleich noch einmal.';
        return;
      }
      create.disabled = true;
      message.textContent = 'Auftrag gegeben. Den Stand siehst du beim Assistenten.';
    });
    return [
      h('p', { class: 'muted' }, 'Neue Karten, die dazu passen:'),
      h('ul', { class: 'words' }, cards.map((c) => h('li', {}, h('strong', { lang: 'pt-BR' }, c.pt), ` - ${c.de}`))),
      create,
      message,
    ];
  }

  // Auswertung fuer "Geschafft". Die Notiz wird auch gespeichert, wenn der Nutzer schon weiter ist.
  function review(answers) {
    if (!signedIn) return null;
    const node = h('div', { class: 'review', 'aria-live': 'polite' }, h('p', { class: 'muted' }, 'Der Assistent schaut sich die Runde an…'));
    reviewRound(ask, app.getState(), answers).then(async ({ summary, note, cards }) => {
      let saved = false;
      if (note) saved = await app.update((draft) => commands.addNote.run(draft, { text: note })).then(() => true, console.warn);
      draw();
      if (!node.isConnected) return;
      node.replaceChildren(...[
        h('p', {}, summary),
        saved ? h('p', { class: 'muted' }, `Gemerkt: ${note}`) : null,
        ...suggestions(cards),
      ].filter(Boolean));
    }).catch((error) => {
      console.warn(error);
      node.remove();
    });
    return node;
  }

  return { today, notes, check, explain, review };
}
