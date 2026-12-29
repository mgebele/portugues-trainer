// Oberflaeche zu plan.js und review.js: Runde fuer heute, Erklaerung beim Ueben, Auswertung nach der Runde.
// Wird erst geladen, wenn das lokale Programm laeuft.
import { applyChanges, diff, invert } from './changes.js';
import { ask, callCoach } from './coach.js';
import { commands } from './commands.js';
import { button, cardOffer, date, h } from './dom.js';
import { day } from './learn.js';
import { candidates, createPlanner } from './plan.js';
import { createExplainer, reviewRound, writeDates, writeEntries } from './review.js';
import { reviewTalk } from './talk.js';


// app: { getState, update, sync, startPlan(plan, cardIds), startSentences(), order(text): false, wenn der Chat noch arbeitet,
//   signInChanged(angemeldet), changed(): Karten oder Lernakte haben sich geaendert }
export function createTutor(app) {
  let signedIn = false; // Ohne Anmeldung bleibt alles wie ohne Assistent.
  let asked = false; // vorher ist offen, ob "Heute" den Tagesplan zeigt
  let shownToday = '';
  const heading = h('h2', { tabIndex: -1 }, 'Heute');
  const body = h('div', { 'aria-live': 'polite' });
  // Der Bereich bleibt bestehen und wandert in jede neu gezeichnete Startseite.
  const today = h('section', { class: 'panel hero', hidden: true }, heading, body);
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
    const state = app.getState();
    const plan = state.plan?.day === day(Date.now()) ? state.plan : null;
    const ids = plan?.cardIds.filter((id) => state.cards.some((c) => c.id === id)) ?? [];
    const open = candidates(state, Date.now()).length > 0;
    const { busy, problem } = planner;
    const next = JSON.stringify([asked, signedIn, plan, ids, open, busy, problem]);
    if (next === shownToday) return;
    shownToday = next;
    today.hidden = !signedIn;
    if (asked) app.signInChanged(signedIn);
    const focused = body.contains(document.activeElement);
    body.replaceChildren(...content(plan, ids, open, busy, problem).filter(Boolean));
    if (focused) heading.focus({ preventScroll: true });
  }

  // Beim Zeichnen der Startseite, bei der Rueckkehr zu ihr und nach An- oder Abmelden.
  async function check() {
    draw();
    if (!today.isConnected) return;
    // Haengt die Abfrage, geht es weiter wie ohne Anmeldung. Sonst fehlte "Heute" ganz.
    signedIn = await callCoach('status', {}, AbortSignal.timeout(10_000)).then((s) => Boolean(s.signedIn && s.plan), () => false);
    asked = true;
    draw();
    if (signedIn && today.isConnected) await planner.open();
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

  function suggestions(cards, group) {
    return cards.length ? [h('p', { class: 'muted' }, 'Neue Karten, die dazu passen:'), ...cardOffer(cards, app.order, group)] : [];
  }

  // Wie ein Auftrag im Chat: auf dem Stand vor der Anfrage rechnen und nur den Unterschied uebernehmen.
  // Was inzwischen beantwortet oder umgeschrieben wurde, bleibt.
  async function commit(before, write) {
    const after = structuredClone(before);
    const result = write(after);
    const changes = diff(before, after);
    if (changes.length) await app.update((draft) => applyChanges(draft, changes));
    return { result, changes };
  }

  // Neue Termine gelten sofort. "Rueckgaengig" stellt die alten wieder her.
  function terms(planned, changes) {
    if (!planned.length) return [];
    const message = h('p', { class: 'muted', role: 'status' }, 'Neue Termine:');
    const list = h('ul', { class: 'words' }, planned.map((c) => h('li', {}, h('strong', { lang: 'pt-BR' }, c.pt), ` - ${date(c.due)}`)));
    const undo = button('Rückgängig', async () => {
      undo.disabled = true;
      try {
        const left = await app.update((draft) => applyChanges(draft, invert(changes)));
        message.textContent = left ? 'Rückgängig gemacht, außer bei Karten, die inzwischen beantwortet oder geändert wurden.' : 'Die alten Termine gelten wieder.';
        list.remove();
        undo.remove();
        app.changed();
      } catch (error) {
        undo.disabled = false;
        message.textContent = `Das ging nicht: ${error.message}`;
      }
    });
    return [message, list, undo];
  }

  // Lernakte und Termine werden auch gespeichert, wenn der Nutzer schon weiter ist.
  // request(stand): die Auswertung. write(draft, ergebnis): was sonst noch festgehalten wird. failed(bereich, fehler): statt der Auswertung. done(): am Ende, so oder so.
  function evaluate(text, request, { write, failed: refused, done = () => {} }) {
    const node = h('div', { class: 'review', 'aria-live': 'polite' }, h('p', { class: 'muted' }, text));
    const before = structuredClone(app.getState());
    request(before).then(async (found) => {
      const { summary, entries, cards, dates, group } = found;
      const failed = (error) => {
        console.warn(error);
        return { result: null, changes: [] };
      };
      const learned = await commit(before, (draft) => writeEntries(draft, entries)).catch(failed);
      const planned = await commit(before, (draft) => writeDates(draft, dates)).catch(failed);
      if (write) await app.update((draft) => write(draft, found)).catch(console.warn);
      done();
      app.changed();
      if (!node.isConnected) return;
      // Nur zeigen, was wirklich gilt.
      const set = (planned.result ?? []).filter((p) => app.getState().cards.find((c) => c.id === p.id)?.due === p.due);
      node.replaceChildren(...[
        h('p', {}, summary),
        ...(learned.result?.written ?? []).map((text) => h('p', { class: 'muted' }, `Gemerkt: ${text}`)),
        learned.result?.problem ? h('p', { class: 'problem' }, learned.result.problem) : null,
        ...terms(set, planned.changes),
        ...suggestions(cards, group),
      ].filter(Boolean));
    }).catch((error) => {
      console.warn(error);
      done();
      refused(node, error);
    });
    return node;
  }

  // Auswertung fuer "Geschafft". Klappt sie nicht, fehlt sie einfach.
  function review(answers) {
    if (!signedIn) return null;
    return evaluate('Der Assistent schaut sich die Runde an…', (state) => reviewRound(ask, state, answers), { failed: (node) => node.remove() });
  }

  // Auswertung eines Gespraechs mit Ana, talk wie in state.talks. Nur einmal je Gespraech, sonst stuende alles doppelt in der Lernakte.
  const reviewing = new Set();
  function reviewConversation(talk) {
    const saved = (app.getState().talks ?? []).find((t) => t.id === talk.id)?.summary;
    if (saved) return h('p', {}, saved);
    if (reviewing.has(talk.id)) return h('p', { class: 'muted' }, 'Die Auswertung läuft schon. Öffne die Seite gleich noch einmal.');
    reviewing.add(talk.id);
    return evaluate('Der Assistent wertet das Gespräch aus…', (state) => reviewTalk(ask, state, talk), {
      write: (draft, { summary, cards, group }) => commands.summarizeTalk.run(draft, { id: talk.id, summary, cards, group }),
      done: () => reviewing.delete(talk.id),
      failed: (node, error) => node.replaceChildren(h('p', { class: 'problem' }, `Die Auswertung ging nicht: ${error.message}`),
        button('Nochmal auswerten', () => node.replaceWith(reviewConversation(talk)))),
    });
  }

  return { today, check, explain, review, reviewConversation };
}
