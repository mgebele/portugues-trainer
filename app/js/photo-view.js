// Oberflaeche zu photo.js: Knopf "Foto wird Karte" und die Ansicht danach. Wird erst geladen, wenn das lokale Programm laeuft.
import { callCoach } from './coach.js';
import { button, h } from './dom.js';
import { addPhotoCard, recognize, removePhotoCard, renameCard, cardWith, setPhoto } from './photo.js';
import { speak, speechProblem } from './speech.js';
import * as store from './store.js';

const MODEL_SIZE = 768; // laengste Seite in Pixeln, das genuegt zum Erkennen
const GONE = 'Diese Karte wurde inzwischen gelöscht.';

const ask = async (request, signal) => (await callCoach('respond', request, signal)).output;

// Das Bild fuer das Modell ist immer neu gezeichnet: So gehen Aufnahmeort und andere Angaben aus der Datei nie mit.
export async function forModel(file, max = MODEL_SIZE) {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('Diese Datei kann der Browser nicht als Bild öffnen, zum Beispiel ein HEIC-Foto. Nimm ein JPEG oder PNG.');
  });
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = h('canvas', { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) });
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; // Durchsichtiges wuerde in JPEG sonst schwarz
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL('image/jpeg', 0.8);
}

// Unsichtbares Dateifeld, ohne capture: So bleibt am Handy die Galerie waehlbar.
export const picker = (onFile) => h('input', {
  type: 'file', accept: 'image/*', hidden: true,
  onchange: (e) => {
    const [file] = e.target.files;
    e.target.value = ''; // dasselbe Foto darf noch einmal gewaehlt werden
    if (file) onFile(file);
  },
});

// app: { open(node, leave), busy(ja), home(), mediaNode(media, alt), storePhoto(file) -> media, edit(card), manual(file) }
// Liefert den Bereich fuer die Startseite, anfangs versteckt.
export function createPhotoEntry(app) {
  function start(file) {
    const abort = new AbortController();
    const { signal } = abort;
    const url = URL.createObjectURL(file);
    let readable = false; // erst zeigen, wenn der Browser die Datei als Bild oeffnen konnte

    const node = h('div', { class: 'card photo-card' });
    const next = picker(start);
    const problem = h('p', { class: 'problem', role: 'alert' });
    const draw = (title, ...nodes) => {
      problem.textContent = '';
      node.replaceChildren(...[h('h2', {}, title), readable ? app.mediaNode({ type: 'image', url }, 'Dein Foto') : null, ...nodes, problem, next]
        .filter(Boolean));
    };
    const row = (...buttons) => h('div', { class: 'row' }, buttons);
    const another = (label, cls) => button(label, () => next.click(), cls);
    const toHome = () => button('Zur Übersicht', app.home);
    const word = ({ pt, de }) => [
      h('div', { class: 'word' }, h('strong', { lang: 'pt-BR' }, pt), button('🔊 Anhören', () => speak(pt))),
      h('p', {}, de),
      speechProblem() ? h('p', { class: 'muted' }, speechProblem()) : null,
    ].filter(Boolean);
    const groupName = (card) => store.state.groups.find((g) => g.id === card.groupId)?.name;

    // Waehrend gespeichert wird, ist alles gesperrt. Fehler stehen unter der Karte.
    const act = (action) => async () => {
      const buttons = [...node.querySelectorAll('button')];
      for (const b of buttons) b.disabled = true;
      problem.textContent = '';
      try {
        await action();
      } catch (error) {
        problem.textContent = `Das ging nicht: ${error.message}`;
      }
      for (const b of buttons) b.disabled = false;
    };

    // words: alle Deutungen des Fotos. Die der Karte ist gerade gewaehlt, die anderen stehen zum Antippen da.
    function showCard(id, words) {
      const card = store.state.cards.find((c) => c.id === id);
      if (!card) return draw('Foto wird Karte', h('p', {}, GONE), row(another('Nächstes Foto', 'primary'), toHome()));
      const others = words.filter((other) => other.pt !== card.pt);
      draw('Neue Karte',
        ...word(card),
        h('p', { class: 'muted' }, `Gespeichert in "${groupName(card)}".`),
        row(
          button('Rückgängig', act(async () => {
            await store.update((draft) => removePhotoCard(draft, id));
            draw('Rückgängig gemacht', h('p', {}, `Die Karte "${card.pt}" ist wieder gelöscht.`), row(another('Nächstes Foto', 'primary'), toHome()));
          })),
          button('Ändern', () => {
            const now = store.state.cards.find((c) => c.id === id);
            if (now) app.edit(now);
            else problem.textContent = GONE;
          })),
        row(another('Nächstes Foto', 'primary'), toHome()),
        others.length ? h('p', { class: 'muted' }, 'Etwas anderes gemeint?') : null,
        others.length ? h('div', { class: 'suggest' }, others.map((other) => h('button', {
          type: 'button',
          onclick: act(async () => {
            const { existing, gone } = await store.update((draft) => renameCard(draft, id, other));
            if (gone) throw new Error(GONE);
            if (existing) throw new Error(`"${existing.pt}" gibt es schon als Karte.`);
            showCard(id, words);
          }),
        }, h('strong', { lang: 'pt-BR' }, other.pt), h('small', {}, other.de)))) : null);
    }

    function showExisting(card) {
      draw('Die Karte gibt es schon',
        ...word(card),
        h('p', { class: 'muted' }, `Sie liegt in "${groupName(card)}". Es wurde nichts angelegt.`),
        row(button('Dieses Foto für die Karte nehmen', act(async () => {
          const media = await app.storePhoto(file);
          if (!await store.update((draft) => setPhoto(draft, card.id, media))) throw new Error(GONE);
          draw('Foto übernommen', ...word(card), h('p', { class: 'muted' }, 'Die Karte hat jetzt dein Foto. Level und Fälligkeit bleiben.'),
            row(another('Nächstes Foto', 'primary'), toHome()));
        }), 'primary')),
        // Hat sich das Modell geirrt, geht es hier mit dem richtigen Wort weiter.
        row(button('Anderes Wort eintragen', () => app.manual(file)), another('Nächstes Foto'), toHome()));
    }

    function fail(message) {
      app.busy(false);
      draw('Keine Karte angelegt',
        h('p', { class: 'problem', role: 'alert' }, message),
        row(
          readable ? button('Nochmal versuchen', run, 'primary') : another('Anderes Foto', 'primary'),
          button('Selbst eintragen', () => app.manual(readable ? file : null)),
          toHome()));
    }

    async function run() {
      const waiting = () => draw('Foto wird Karte', h('p', { class: 'muted', role: 'status' }, 'Schaut sich das Foto an…'), row(button('Abbrechen', app.home)));
      app.busy(true);
      waiting();
      try {
        const image = await forModel(file);
        signal.throwIfAborted();
        readable = true;
        waiting();
        const found = await recognize(ask, image, signal);
        if (!found.found) return fail('Auf dem Foto ist kein Gegenstand klar zu erkennen.');
        await store.sync().catch(console.warn); // auch die Karten vom anderen Geraet kennen
        signal.throwIfAborted();
        let card;
        let existing = cardWith(store.state.cards, found.pt);
        if (!existing) {
          const media = await app.storePhoto(file); // erst jetzt steht fest, dass eine Karte das Foto bekommt
          ({ card, existing } = await store.update((draft) => {
            signal.throwIfAborted(); // inzwischen verlassen: keine Karte
            return addPhotoCard(draft, found, media);
          }));
        }
        if (signal.aborted) {
          // Waehrend des Speicherns verlassen: auch dann bleibt keine Karte.
          if (card) await store.update((draft) => removePhotoCard(draft, card.id));
          return;
        }
        app.busy(false);
        if (existing) showExisting(existing);
        else showCard(card.id, [{ pt: card.pt, de: card.de }, ...found.others]);
      } catch (error) {
        if (signal.aborted) console.warn(error);
        else fail(error.message);
      }
    }

    app.open(node, () => {
      abort.abort();
      URL.revokeObjectURL(url);
    });
    run();
  }

  const input = picker(start);
  return h('div', { class: 'photo-entry', hidden: true },
    button('Foto wird Karte', () => input.click()),
    h('p', { class: 'muted' }, 'Das gewählte Foto geht dafür an OpenAI, verkleinert und ohne Aufnahmeort.'),
    input);
}
