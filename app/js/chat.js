// Der Assistent im Fenster: Chat, Rueckfragen, Anmeldung bei ChatGPT. Wird nur geladen, wenn das lokale Programm laeuft.
import { button, h, icon, iconButton } from './dom.js';
import { createAgent } from './agent.js';
import { callCoach } from './coach.js';
import { findDrawings, findImages } from './images.js';
import { forModel, picker } from './photo-view.js';

const TIPS = 'Sieh dir meine Fehler, meine letzten Antworten und meine geübten Sätze an. Erkläre die wichtigsten Fehler mit einer Merkhilfe, gib mir 2 bis 4 Tipps und nenne 5 bis 10 Karten, die ich morgen üben sollte.';
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const PHOTO_SIZE = 1024; // laengste Seite eines Fotos im Chat, in Pixeln

// app: { getState, update, sync, refresh, openGroup(id), startSession(title, cardIds), startSentences(topic), startPlacement(),
//   isBusy(), statusChanged(), storePhoto(file) -> media, talk() zu Ana oder null, tab: Knopf in der Leiste }
// local: laeuft am PC selbst. Nur dort kann man sich an- und abmelden.
export function createChat(app, { open = false, local = true } = {}) {
  let running = null; // AbortController des laufenden Auftrags
  let model = '';

  const status = h('span', { class: 'muted', role: 'status' });
  const hint = h('small', {}); // derselbe Stand am Knopf in der Kopfzeile
  // Der Knopf in der Kopfzeile ersetzt den in der Leiste, solange sie in einer Runde fehlt.
  const opener = h('button', { type: 'button', class: 'chat-open', 'aria-controls': 'chat', onclick: () => { setOpen(true); closer.focus(); } }, 'Assistent', hint);
  app.tab.setAttribute('aria-controls', 'chat');
  const tabName = app.tab.querySelector('.name');
  const closer = iconButton('close', 'Schließen', () => { setOpen(false); (opener.offsetParent ? opener : app.tab).focus(); }, 'chat-close');
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-label': 'Verlauf', tabIndex: 0 });
  const foot = h('div', { class: 'chat-foot' });
  const box = h('aside', { id: 'chat', 'aria-label': 'Assistent', onkeydown: (e) => { if (e.key === 'Escape' && !wide.matches) closer.click(); } },
    h('div', { class: 'chat-head' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, icon('spark', 'star')), h('strong', {}, 'Assistent'), status,
      app.talk ? button('Mit Ana reden', () => { closeIfNarrow(); app.talk(); }, 'soft talk-open') : null, closer), log, foot);

  // Aufgeklappt oder Fussbereich anders hoch: Das Neueste bleibt sichtbar.
  new ResizeObserver(() => { log.scrollTop = log.scrollHeight; }).observe(log);

  // Breit steht der Chat immer als Spalte rechts. Schmal deckt er offen die ganze Seite ab, dann ist der Rest gesperrt.
  const wide = matchMedia('(min-width: 44rem)');
  const page = document.querySelectorAll('body > header, body > main');
  function setOpen(value) {
    box.classList.toggle('open', value);
    for (const b of [opener, app.tab]) b.setAttribute('aria-expanded', String(value));
    page.forEach((part) => { part.inert = value && !wide.matches; });
  }
  const closeIfNarrow = () => { if (!wide.matches) setOpen(false); };
  wide.addEventListener('change', () => setOpen(box.classList.contains('open')));

  function setStatus(text) {
    status.textContent = text;
    hint.textContent = text;
    // Unter dem Knopf steht, was gerade laeuft, danach wieder sein Name.
    app.tab.classList.toggle('working', Boolean(running));
    tabName.textContent = running ? text : 'Assistent';
  }

  function add(...nodes) {
    log.append(...nodes.filter(Boolean));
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
    findImages, findDrawings, confirm, getState: app.getState, update: app.update, storePhoto: app.storePhoto,
    onStep: (text) => {
      const list = log.querySelector('.steps:last-child') ?? add(h('ul', { class: 'steps', 'aria-live': 'off' }));
      list.append(h('li', {}, text));
      log.scrollTop = log.scrollHeight;
    },
  });

  // Rueckfrage vor dem Loeschen, vor vielen Aenderungen und bevor sich ein Eintrag des Nutzers aendert. Die Frage stellt die App, nicht das Modell.
  function confirm(question, label) {
    const { signal } = running;
    setStatus('fragt etwas');
    return new Promise((resolve) => {
      const done = (yes) => {
        signal.removeEventListener('abort', stop);
        row.replaceWith(h('p', { class: 'muted' }, yes ? `Ja: ${label}` : 'Nein, behalten'));
        setStatus('arbeitet…');
        resolve(yes);
      };
      const stop = () => done(false);
      const row = h('div', { class: 'row' }, button(label, () => done(true), 'danger'), button('Behalten', () => done(false)));
      signal.addEventListener('abort', stop);
      add(h('div', { class: 'question', role: 'group', 'aria-label': question }, h('p', {}, question), row));
    });
  }

  // typed: selbst getippt, kommt nach einem Fehler zurueck ins Feld.
  async function send(text, photo = null, typed = false) {
    if (running || (!text.trim() && !photo)) return;
    running = new AbortController();
    if (photo) add(h('img', { class: 'mine photo', src: photo.url, alt: 'Dein Foto' }));
    if (text.trim()) say(text.trim(), 'mine');
    setStatus('arbeitet…');
    showComposer();
    let result, problem;
    try {
      await app.sync(); // auch das kennen, was eben am anderen Geraet gelernt wurde
      result = await agent.send(text.trim(), running.signal, photo);
    } catch (error) {
      problem = running.signal.aborted ? new Error('Abgebrochen. Es wurde nichts geändert.') : error;
    }
    running = null;
    setStatus(problem ? 'nicht geklappt' : 'fertig');
    if (problem) {
      say(problem.message, 'problem');
      if (photo && !attached) attach(photo); // nicht noch einmal suchen muessen
      if (typed && !input.value) input.value = text;
      if (problem.status === 401 || problem.status === 403) return refresh();
    } else {
      showResult(result);
    }
    showComposer();
  }

  function showResult({ text, changes, skipped, session, sentences, placement, groups }) {
    say(text);
    if (changes.length) {
      const cards = changes.filter((c) => c.list === 'cards');
      const edited = cards.filter((c) => c.before && c.after);
      const content = ({ due, rise, ...card }) => JSON.stringify(card);
      const summary = [
        [cards.filter((c) => !c.before).length, 'angelegt'], [edited.filter((c) => content(c.before) !== content(c.after)).length, 'geändert'],
        [cards.filter((c) => !c.after).length, 'gelöscht'],
      ].filter(([n]) => n).map(([n, what]) => `${count(n, 'Karte', 'Karten')} ${what}`);
      const moved = edited.filter((c) => c.before.due !== c.after.due || c.before.rise !== c.after.rise).length;
      if (moved) summary.push(`${count(moved, 'Termin', 'Termine')} gesetzt`);
      const notes = changes.filter((c) => c.list === 'notes');
      for (const [n, what] of [[notes.filter((c) => !c.before).length, 'neu'], [notes.filter((c) => c.before && c.after).length, 'geändert'], [notes.filter((c) => !c.after).length, 'gelöscht']]) {
        if (n) summary.push(`Lernakte: ${count(n, 'Eintrag', 'Einträge')} ${what}`);
      }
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
      placement && ['Einstufung starten', () => app.startPlacement()],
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
  const submit = h('button', { class: 'round primary', 'aria-label': 'Senden', title: 'Senden' }, icon('send'));

  // Ein Foto je Nachricht. Gezeigt und gesendet wird nur die neu gezeichnete Fassung.
  let attached = null; // { file, url }
  let chosen = 0; // nur das zuletzt gewaehlte Foto zaehlt
  const preview = h('div', { class: 'attached', hidden: true });
  function attach(photo) {
    attached = photo;
    preview.hidden = !photo;
    preview.replaceChildren(...(photo ? [
      h('img', { src: photo.url, alt: 'Angehängtes Foto' }),
      h('small', {}, 'Geht beim Senden an OpenAI, verkleinert und ohne Aufnahmeort.'),
      button('Entfernen', () => { attach(null); input.focus(); }, 'link'),
    ] : []));
  }
  const file = picker(async (picked) => {
    const turn = chosen += 1;
    submit.disabled = true; // erst mit dem Foto senden
    try {
      const url = await forModel(picked, PHOTO_SIZE);
      if (turn === chosen) attach({ file: picked, url });
    } catch (error) {
      say(error.message, 'problem');
    }
    if (turn === chosen) submit.disabled = false;
  });
  const clip = iconButton('camera', 'Foto anhängen', () => file.click());
  clip.title = 'Ein Foto anhängen. Es geht beim Senden an OpenAI, verkleinert und ohne Aufnahmeort.';

  const form = h('form', {
    class: 'composer',
    onsubmit: (e) => {
      e.preventDefault();
      if (running || submit.disabled) return;
      const photo = attached;
      attach(null);
      const text = input.value;
      input.value = '';
      send(text, photo, true);
    },
  }, clip, input, submit);
  const stop = button('Stopp', () => running?.abort());
  const tips = button('Tipps zu meinen Fehlern', () => send(TIPS));

  // Mitten in einer Uebung oder einem Kurztest in einem neuen Tab: Diese Seite zu verlassen wuerde die Antworten loeschen.
  const login = async () => {
    const tab = app.isBusy() ? window.open('', '_blank') : null; // sofort, spaeter blockiert es der Browser
    try {
      const { url } = await callCoach('login');
      if (!tab) return location.assign(url);
      tab.opener = null; // die fremde Seite bekommt keinen Zugriff auf diese
      tab.location = url;
      foot.replaceChildren(h('p', {}, 'Die Anmeldung läuft im neuen Tab. Komm danach hierher zurück, deine Übung ist noch da.'), button('Nochmal prüfen', () => refresh(), 'primary'));
    } catch (error) {
      tab?.close();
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
  const privacy = () => h('div', { class: 'muted' },
    h('p', {}, 'Deine Nachrichten und dein Lernstand gehen an OpenAI, auch von selbst beim ersten Öffnen am Tag, nach Fehlern und nach einem Gespräch mit Ana. Von deinen Bildern nur ein Foto, das du dafür auswählst.'),
    h('details', {}, h('summary', {}, 'Was genau?'), h('p', {}, 'Deine Nachrichten, Karten, Antworten, Sätze, Memory-Spiele, Mitschriften der Gespräche mit Ana und die Lernakte gehen an OpenAI, Suchbegriffe für Bilder an Wikimedia und ARASAAC. Von deinen Bildern nur ein Foto, das du im Chat anhängst oder über "Foto wird Karte" wählst: verkleinert und ohne Aufnahmeort. Ein Foto im Chat geht bei Rückfragen erneut mit, bis ein neues kommt oder es aus dem Verlauf fällt. Bist du angemeldet, gehen Karten, Antworten, Sätze, Memory-Fehlgriffe und Lernakte auch von selbst an OpenAI: beim ersten Öffnen am Tag, nach Fehlern und nach einem Gespräch mit Ana. Machst du die Einstufung, gehen deine Angaben, die Antworten im Kurztest und deine portugiesischen Wörter an OpenAI. Dein Profil daraus (wofür du lernst, Niveau, Lernplan) geht danach bei Tagesplan, Auswertung, Sätzen und im Chat mit.')));

  function showComposer() {
    const hadFocus = foot.contains(document.activeElement);
    form.replaceChildren(clip, input, running ? stop : submit);
    foot.replaceChildren(...(running ? [] : [h('div', { class: 'row' }, tips)]), preview, form, file, account());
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
    if (!log.childNodes.length) add(h('p', {}, 'Zum Beispiel: "Ich reise bald nach Rio, leg mir eine Gruppe dazu an."'),
      local ? null : h('p', { class: 'muted' }, 'Mit Ana reden geht nur am PC: Am Handy sperrt der Browser hier das Mikrofon.'), privacy());
    showComposer();
    foot.prepend(...warning);
  }

  window.addEventListener('sign-in-needed', () => { if (!running) refresh(); });

  setOpen(open);
  document.body.classList.add('has-chat');
  document.querySelector('#theme').before(opener);
  document.body.append(box);
  refresh();

  return {
    close: closeIfNarrow,
    // Der Knopf in der Leiste. Breit steht der Chat schon rechts, dann geht es zum Reden oder ins Eingabefeld.
    toggle() {
      if (!wide.matches) {
        setOpen(!box.classList.contains('open'));
        if (box.classList.contains('open')) closer.focus(); // Escape wirkt nur im Chat
      } else if (app.talk) app.talk();
      else (input.isConnected ? input : foot.querySelector('button'))?.focus(); // ohne Anmeldung gibt es kein Eingabefeld
    },
    // Auftrag von ausserhalb, z. B. vorgeschlagene Karten. false: Es laeuft noch einer.
    order(text) {
      if (running) return false;
      setOpen(true);
      send(text);
      return true;
    },
  };
}
