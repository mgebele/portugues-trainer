// Der Assistent im Fenster: Chat, Rueckfragen, Anmeldung bei ChatGPT. Wird nur geladen, wenn das lokale Programm laeuft.
import { button, h } from './dom.js';
import { createAgent } from './agent.js';
import { callCoach } from './coach.js';
import { findImages } from './images.js';

const TIPS = 'Sieh dir meine Fehler, meine letzten Antworten und meine geübten Sätze an. Erkläre die wichtigsten Fehler mit einer Merkhilfe, gib mir 2 bis 4 Tipps und nenne 5 bis 10 Karten, die ich morgen üben sollte.';
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// app: { getState, update, sync, refresh, openGroup(id), startSession(title, cardIds), startSentences(topic), isBusy(), statusChanged() }
// local: laeuft am PC selbst. Nur dort kann man sich an- und abmelden.
export function createChat(app, { open = false, local = true } = {}) {
  let running = null; // AbortController des laufenden Auftrags
  let model = '';

  const status = h('span', { class: 'muted', role: 'status' });
  const hint = h('small', {}); // derselbe Stand am Knopf in der Kopfzeile
  const opener = h('button', { type: 'button', class: 'chat-open', 'aria-controls': 'chat', onclick: () => { setOpen(true); closer.focus(); } }, 'Assistent', hint);
  const closer = button('Schließen', () => { setOpen(false); opener.focus(); }, 'link chat-close');
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-label': 'Verlauf', tabIndex: 0 });
  const foot = h('div', { class: 'chat-foot' });
  const box = h('aside', { id: 'chat', 'aria-label': 'Assistent', onkeydown: (e) => { if (e.key === 'Escape' && !wide.matches) closer.click(); } },
    h('div', { class: 'chat-head' }, h('strong', {}, 'Assistent'), status, closer), log, foot);

  // Aufgeklappt oder Fussbereich anders hoch: Das Neueste bleibt sichtbar.
  new ResizeObserver(() => { log.scrollTop = log.scrollHeight; }).observe(log);

  // Breit steht der Chat immer als Spalte rechts. Schmal deckt er offen die ganze Seite ab, dann ist der Rest gesperrt.
  const wide = matchMedia('(min-width: 44rem)');
  const page = document.querySelectorAll('body > header, body > main');
  function setOpen(value) {
    box.classList.toggle('open', value);
    opener.setAttribute('aria-expanded', String(value));
    page.forEach((part) => { part.inert = value && !wide.matches; });
  }
  const closeIfNarrow = () => { if (!wide.matches) setOpen(false); };
  wide.addEventListener('change', () => setOpen(box.classList.contains('open')));

  function setStatus(text) {
    status.textContent = text;
    hint.textContent = text;
  }

  function add(...nodes) {
    log.append(...nodes);
    log.scrollTop = log.scrollHeight;
    return nodes[0];
  }
  const say = (text, cls = 'answer-text') => add(h('p', { class: cls }, text));

  const agent = createAgent({
    async ask(request, signal) {
      const result = await callCoach('respond', request, signal);
      model = result.model;
      return result.output;
    },
    findImages, confirm, getState: app.getState, update: app.update,
    onStep: (text) => {
      const list = log.querySelector('.steps:last-child') ?? add(h('ul', { class: 'steps', 'aria-live': 'off' }));
      list.append(h('li', {}, text));
      log.scrollTop = log.scrollHeight;
    },
  });

  // Rueckfrage vor dem Loeschen. Der Text kommt aus der App, nicht vom Modell.
  function confirm(question) {
    const { signal } = running;
    setStatus('fragt etwas');
    return new Promise((resolve) => {
      const done = (yes) => {
        signal.removeEventListener('abort', stop);
        row.replaceWith(h('p', { class: 'muted' }, yes ? 'Ja, löschen' : 'Nein, behalten'));
        setStatus('arbeitet…');
        resolve(yes);
      };
      const stop = () => done(false);
      const row = h('div', { class: 'row' }, button('Löschen', () => done(true), 'danger'), button('Behalten', () => done(false)));
      signal.addEventListener('abort', stop);
      add(h('div', { class: 'question', role: 'group', 'aria-label': question }, h('p', {}, question), row));
    });
  }

  async function send(text) {
    if (running || !text.trim()) return;
    running = new AbortController();
    say(text.trim(), 'mine');
    setStatus('arbeitet…');
    showComposer();
    let result, problem;
    try {
      await app.sync(); // auch das kennen, was eben am anderen Geraet gelernt wurde
      result = await agent.send(text.trim(), running.signal);
    } catch (error) {
      problem = running.signal.aborted ? new Error('Abgebrochen. Es wurde nichts geändert.') : error;
    }
    running = null;
    setStatus(problem ? 'nicht geklappt' : 'fertig');
    if (problem) {
      say(problem.message, 'problem');
      if (problem.status === 401 || problem.status === 403) return refresh();
    } else {
      showResult(result);
    }
    showComposer();
  }

  function showResult({ text, changes, skipped, session, sentences, groups }) {
    say(text);
    if (changes.length) {
      const cards = changes.filter((c) => c.list === 'cards');
      const summary = [
        [cards.filter((c) => !c.before).length, 'angelegt'], [cards.filter((c) => c.before && c.after).length, 'geändert'], [cards.filter((c) => !c.after).length, 'gelöscht'],
      ].filter(([n]) => n).map(([n, what]) => `${count(n, 'Karte', 'Karten')} ${what}`);
      const noted = changes.filter((c) => c.list === 'notes' && !c.before).length;
      if (noted) summary.push(`${count(noted, 'Notiz', 'Notizen')} gemerkt`);
      if (skipped) summary.push(`${count(skipped, 'Änderung passte', 'Änderungen passten')} nicht mehr zum Lernstand`);
      if (summary.length) say(summary.join(', '), 'muted');
      const undo = button('Rückgängig', async () => {
        if (running) return say('Bitte erst den laufenden Auftrag abwarten oder stoppen.', 'muted');
        undo.disabled = true;
        try {
          const left = await agent.undo(changes);
          say(left ? `Rückgängig gemacht. ${count(left, 'Änderung passte', 'Änderungen passten')} nicht mehr.` : 'Rückgängig gemacht.', 'muted');
          app.refresh();
        } catch (error) {
          undo.disabled = false;
          say(error.message, 'problem');
        }
      });
      add(h('div', { class: 'row' }, groups.slice(0, 3).map((g) => button(`Zu "${g.name}"`, () => { closeIfNarrow(); app.openGroup(g.id); })), undo));
      app.refresh();
    }
    const rounds = [
      session && [`Runde "${session.title}" starten`, () => app.startSession(session.title, session.cardIds)],
      sentences && ['Sätze üben', () => app.startSentences(sentences.topic)],
    ].filter(Boolean).map(([label, run]) => [label, () => { closeIfNarrow(); run(); }]);
    // Wer gerade lernt oder ein Formular ausfuellt, wird nicht herausgerissen.
    if (rounds.length === 1 && !app.isBusy()) rounds[0][1]();
    else if (rounds.length) add(h('div', { class: 'row' }, rounds.map(([label, start]) => button(label, start, 'primary'))));
  }

  // ---------- Fussbereich: Eingabe oder Anmeldung ----------

  const input = h('textarea', {
    rows: 2, 'aria-label': 'Nachricht an den Assistenten', placeholder: 'Frag etwas oder gib einen Auftrag',
    onkeydown: (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      form.requestSubmit();
    },
  });
  const submit = h('button', { class: 'primary' }, 'Senden');
  const form = h('form', {
    class: 'composer',
    onsubmit: (e) => {
      e.preventDefault();
      if (running) return;
      send(input.value);
      input.value = '';
    },
  }, input, submit);
  const stop = button('Stopp', () => running?.abort());
  const tips = button('Tipps zu meinen Fehlern', () => send(TIPS));

  const login = async () => {
    try {
      location.assign((await callCoach('login')).url);
    } catch (error) {
      refresh(error.message);
    }
  };
  const account = () => h('div', { class: 'account' },
    h('span', {}, `Nutzt dein ChatGPT-Abo${model ? ` (${model})` : ''}. Kann Fehler enthalten.`),
    h('a', { href: 'https://chatgpt.com/settings/usage', target: '_blank', rel: 'noopener' }, 'Nutzung verwalten'),
    local && button('Abmelden', async () => {
      running?.abort();
      try { await callCoach('logout'); } catch (error) { return refresh(error.message); }
      refresh();
    }, 'link'));
  const privacy = () => h('p', { class: 'muted' }, 'Deine Nachrichten, Karten, Antworten, Sätze und Notizen gehen an OpenAI, Suchbegriffe für Bilder an Wikimedia. Deine Bilder nicht, nur ein Foto, das du über "Foto wird Karte" wählst: verkleinert und ohne Aufnahmeort. Bist du angemeldet, geschieht das auch von selbst: beim ersten Öffnen am Tag und nach Fehlern.');

  function showComposer() {
    const hadFocus = foot.contains(document.activeElement);
    form.replaceChildren(input, running ? stop : submit);
    foot.replaceChildren(...(running ? [form] : [h('div', { class: 'row' }, tips), form]), account());
    if (hadFocus) input.focus();
  }

  // Zeigt je nach Stand die Anmeldung oder die Eingabe.
  async function refresh(problem = '') {
    let state;
    try {
      state = await callCoach('status');
    } catch (error) {
      return foot.replaceChildren(h('p', { class: 'problem' }, error.message), button('Nochmal versuchen', () => refresh()));
    }
    app.statusChanged(); // an- oder abgemeldet: Der Tagesplan zeigt sich oder verschwindet
    const message = problem || state.message;
    const warning = message ? [h('p', { class: 'problem' }, message)] : [];
    if (!local && !(state.signedIn && state.plan)) {
      return foot.replaceChildren(...warning,
        h('p', {}, 'Melde dich zuerst am PC an: Öffne dort die App und wähle beim Assistenten "Mit ChatGPT anmelden". Danach geht es hier weiter.'),
        button('Nochmal prüfen', () => refresh(), 'primary'), privacy());
    }
    if (!state.signedIn) {
      return foot.replaceChildren(...warning,
        h('p', {}, 'Mit deinem ChatGPT-Konto legt der Assistent Karten an, erklärt Fehler und stellt Lernrunden zusammen.'),
        button('Mit ChatGPT anmelden', login, 'primary'), privacy());
    }
    if (!state.plan) {
      return foot.replaceChildren(...warning,
        h('p', {}, 'Du bist angemeldet. Die Nutzung deines ChatGPT-Abos ist noch nicht erlaubt.'),
        button('Nutzung erlauben', login, 'primary'), account());
    }
    if (!log.childNodes.length) add(h('p', {}, 'Zum Beispiel: "Ich reise bald nach Rio, leg mir eine Gruppe dazu an."'), privacy());
    showComposer();
    foot.prepend(...warning);
  }

  setOpen(open);
  document.body.classList.add('has-chat');
  document.querySelector('#theme').before(opener);
  document.body.append(box);
  refresh();

  return {
    // Auftrag von ausserhalb, z. B. vorgeschlagene Karten. false: Es laeuft noch einer.
    order(text) {
      if (running) return false;
      setOpen(true);
      send(text);
      return true;
    },
  };
}
