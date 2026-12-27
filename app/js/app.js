// Oberflaeche. Aendert Daten nur ueber commands (siehe commands.js).
import { commands } from './commands.js';
import { MASTERED, sessionCards, nextQueue } from './learn.js';
import * as store from './store.js';
import { speak, speechProblem } from './speech.js';
import { suggestGerman, suggestPortuguese } from './dictionary.js';
import { coachAvailable } from './coach.js';
import { button, h } from './dom.js';
import { searchImages, wiki } from './images.js';

const root = document.querySelector('main');
let state;

// Zeichnet die offene Ansicht neu, wenn der Agent etwas geaendert hat. Leer, solange der Nutzer lernt oder ein Formular ausfuellt.
let redraw = null;

const show = (...nodes) => {
  redraw = null;
  root.replaceChildren(...nodes.flat().filter(Boolean));
  window.scrollTo(0, 0);
  root.scrollTo(0, 0); // neben dem Chat scrollt nur dieser Bereich
};
const isWeb = (url) => /^https?:\/\//i.test(url ?? '');
const cardsOf = (groupId) => state.cards.filter((c) => c.groupId === groupId);

async function run(name, args) {
  const result = commands[name].run(state, args);
  await store.saveState(state);
  return result;
}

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
      if (!blob) return;
      blobUrls.set(media.blobId, URL.createObjectURL(blob));
      el.src = blobUrls.get(media.blobId);
    });
  } else {
    // Wikimedia erlaubt CORS; so kann der Service Worker die Bilder sauber zwischenspeichern.
    if (media.url.startsWith('https://upload.wikimedia.org/')) el.crossOrigin = 'anonymous';
    el.src = media.url;
  }
  return h('div', { class: 'media' }, el);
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
  return h('div', { class: 'levels' }, names.map((name, i) =>
    h('div', {}, h('strong', {}, String(cards.filter((c) => c.level === i + 1).length)), h('span', {}, name))));
}

function groupPanel(group) {
  const cards = cardsOf(group.id);
  const due = sessionCards(cards, Date.now());
  const waiting = cards.filter((c) => c.level < MASTERED).map((c) => c.due);
  let status = 'Noch keine Karten';
  if (due.length) status = `${due.length} Karten fällig (Level ${due[0].level})`;
  else if (waiting.length) status = `Weiter am ${new Date(Math.min(...waiting)).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}`;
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

function showHome() {
  const mistakes = commands.getMistakes.run(state).map((m) => state.cards.find((c) => c.id === m.cardId));
  const fileInput = h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: (e) => restore(e.target.files[0]) });
  const newGroup = h('input', { placeholder: 'Neue Gruppe', 'aria-label': 'Name der neuen Gruppe', required: true });

  show(
    h('div', { class: 'quick' }, button('Neues Wort', quickAdd, 'primary')),
    state.groups.map(groupPanel),
    mistakes.length ? h('section', { class: 'panel' },
      h('h2', {}, 'Meine Fehler'),
      h('p', { class: 'muted' }, mistakes.slice(0, 5).map((c) => c.pt).join(', ')),
      h('div', { class: 'row' }, button('Fehler üben', () => startSession('Meine Fehler', mistakes)))) : null,
    h('form', {
      class: 'row',
      onsubmit: async (e) => { e.preventDefault(); const g = await run('addGroup', { name: newGroup.value }); showGroup(g.id); },
    }, newGroup, h('button', {}, 'Anlegen')),
    h('footer', {},
      h('p', { class: 'muted' }, 'Dein Lernstand liegt nur auf diesem Gerät.'),
      h('div', { class: 'row' }, button('Sichern', backup, 'link'), button('Wiederherstellen', () => fileInput.click(), 'link')),
      fileInput));
  redraw = showHome;
}

// Im Alltag gelernte Woerter landen ohne Umweg in der Gruppe "Alltag".
async function quickAdd() {
  const group = state.groups.find((g) => g.name === 'Alltag') ?? await run('addGroup', { name: 'Alltag' });
  showForm(group.id);
}

async function backup() {
  const link = h('a', {
    href: URL.createObjectURL(await store.exportBackup(state)),
    download: `portugues-sicherung-${new Date().toISOString().slice(0, 10)}.json`,
  });
  link.click();
}

async function restore(file) {
  if (!file) return;
  try {
    const data = await store.readBackup(file);
    if (!confirm(`Sicherung mit ${data.state.cards.length} Karten laden? Der jetzige Stand wird ersetzt.`)) return;
    await store.restoreBackup(data);
    state = data.state;
    showHome();
  } catch (error) {
    alert(`Wiederherstellen ging nicht: ${error.message}`);
  }
}

// ---------- Lernen ----------

function startSession(title, cards) {
  const queue = cards.map((c) => c.id).sort(() => Math.random() - 0.5);
  showCard({ title, queue, total: queue.length });
}

function showCard(session) {
  // Der Agent kann inzwischen Karten der Runde geloescht haben.
  const queue = session.queue.filter((id) => state.cards.some((c) => c.id === id));
  session = { ...session, queue, total: session.total - session.queue.length + queue.length };
  if (!session.queue.length) {
    show(h('section', { class: 'panel center' },
      h('h2', {}, 'Geschafft'),
      h('p', {}, `Alle ${session.total} Karten richtig.`),
      button('Zur Übersicht', showHome, 'primary')));
    redraw = () => {}; // Runde vorbei, eine neue darf beginnen
    return;
  }
  const card = state.cards.find((c) => c.id === session.queue[0]);
  let result = null;

  const input = h('input', {
    class: 'answer', placeholder: 'Auf Portugiesisch', 'aria-label': 'Antwort auf Portugiesisch',
    autocomplete: 'off', autocapitalize: 'off', spellcheck: false,
  });
  const submit = h('button', { class: 'primary' }, 'Prüfen');
  const solution = h('div', { class: 'solution', 'aria-live': 'polite' });
  const hint = card.hint ? h('p', { class: 'hint' }, card.de)
    : button('Deutsch zeigen', (e) => e.target.replaceWith(h('p', { class: 'hint' }, card.de)), 'link');

  async function check(e) {
    e.preventDefault();
    if (result) return showCard({ ...session, queue: nextQueue(session.queue, result.correct) });
    if (!state.cards.includes(card)) return showCard(session);
    if (!input.value.trim()) return input.focus();
    submit.disabled = true;
    result = await run('submitAnswer', { cardId: card.id, answer: input.value });
    submit.disabled = false;
    submit.textContent = 'Weiter';
    input.readOnly = true;
    solution.className = `solution ${result.correct ? 'right' : 'wrong'}`;
    solution.replaceChildren(...[
      h('p', { class: 'verdict' }, result.correct ? 'Richtig' : 'Noch nicht richtig'),
      h('div', { class: 'word' }, h('strong', { lang: 'pt-BR' }, card.pt), button('🔊 Anhören', () => speak(card.pt))),
      h('p', {}, card.de),
      speechProblem() ? h('p', { class: 'muted' }, speechProblem()) : null,
      creditNode(card.media?.credit),
    ].filter(Boolean));
    root.scrollTo(0, root.scrollHeight); // "Weiter" soll neben dem Chat sichtbar sein; ohne Chat scrollt root nicht
    speak(card.pt);
  }

  show(
    h('div', { class: 'bar' },
      button('Beenden', showHome, 'link'),
      h('span', { class: 'muted' }, `${session.title} · ${session.total - session.queue.length} von ${session.total}`)),
    h('progress', { max: session.total, value: session.total - session.queue.length }),
    h('form', { class: 'card', onsubmit: check }, mediaNode(card.media), hint, input, solution, submit));
  input.focus();
}

// ---------- Karten verwalten ----------

function showGroup(groupId) {
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return showHome();
  const cards = cardsOf(groupId);
  show(
    h('div', { class: 'bar' }, button('Zurück', showHome, 'link')),
    h('h2', {}, group.name),
    h('div', { class: 'row' }, button('Neue Karte', () => showForm(groupId), 'primary')),
    h('ul', { class: 'list' }, cards.map((card) => h('li', {},
      h('button', { type: 'button', onclick: () => showForm(groupId, card) },
        mediaNode(card.media),
        h('span', {}, h('strong', {}, card.pt), h('small', {}, card.de)),
        h('small', {}, card.level < MASTERED ? `Level ${card.level}` : 'Sitzt'))))),
    button('Gruppe löschen', async () => {
      if (!confirm(`Gruppe "${group.name}" mit ${cards.length} Karten löschen? Das kann man nicht rückgängig machen.`)) return;
      await run('removeGroup', { groupId });
      showHome();
    }, 'link danger'));
  redraw = () => showGroup(groupId);
}

async function shrink(file, max = 1000) {
  if (!/^image\/(jpe?g|png|webp|heic|heif)$/i.test(file.type)) return file; // GIFs und Videos bleiben
  const image = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = h('canvas', { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const small = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  return small && small.size < file.size ? small : file;
}

const isVideo = (nameOrType) => /^video\/|\.(mp4|webm|mov)(\?|$)/i.test(nameOrType);

function showForm(groupId, card = null, saved = '') {
  let media = card?.media ?? null;
  let file = null;
  let previewUrl = null;

  const pt = h('input', { value: card?.pt ?? '', required: true, lang: 'pt-BR', autocapitalize: 'off' });
  const de = h('input', { value: card?.de ?? '', required: true, lang: 'de' });
  const group = h('select', {}, state.groups.map((g) => h('option', { value: g.id }, g.name)));
  group.value = card?.groupId ?? groupId;
  const hint = h('input', { type: 'checkbox', checked: card?.hint ?? false });
  const preview = h('div', {}, mediaNode(media));
  const results = h('div', { class: 'results' });
  const message = h('p', { class: 'muted', 'aria-live': 'polite' }, saved);

  // Ist nur eines der beiden Woerter da, schlaegt das Woerterbuch das andere vor.
  const suggestions = h('div', { class: 'suggest', 'aria-live': 'polite' });
  let asked = '';

  let searched = '';
  function offerImages() {
    const term = de.value.trim();
    if (card || media || !term || !pt.value.trim() || term === searched) return;
    searched = term;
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
    try {
      const found = await searchImages(term);
      message.textContent = found.length ? '' : 'Nichts gefunden.';
      results.replaceChildren(...found.map((m) => h('button', { type: 'button', onclick: () => choose(m) },
        h('img', { src: m.url, alt: 'Vorschlag', crossOrigin: 'anonymous' }))));
    } catch (error) {
      message.textContent = `Suche ging nicht: ${error.message}`;
    }
  }

  async function save(e) {
    e.preventDefault();
    const another = e.submitter?.value === 'another';
    try {
      if (file) {
        const blobId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        await store.putMedia(blobId, await shrink(file));
        media = { type: media.type, blobId };
        file = null;
      }
      await run('saveCard', { id: card?.id, groupId: group.value, pt: pt.value, de: de.value, media, hint: hint.checked });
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
      card ? button('Karte löschen', async () => {
        if (!confirm(`Karte "${card.pt}" löschen?`)) return;
        await run('removeCard', { id: card.id });
        showGroup(groupId);
      }, 'link danger') : null));
  if (!card) pt.focus();
}

// ---------- Start ----------

const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  const theme = localStorage.getItem('theme') ?? (dark.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#101114' : '#ffffff';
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

// Der Assistent erscheint nur, wenn die App vom lokalen Programm (tools/coach) kommt.
async function startChat() {
  if (!await coachAvailable()) return;
  const { createChat } = await import('./chat.js');
  const fromLogin = location.hash === '#coach'; // Rueckkehr von der Anmeldung bei ChatGPT
  if (fromLogin) history.replaceState(null, '', './');
  createChat({
    getState: () => state,
    save: store.saveState,
    openGroup: showGroup,
    startSession: (title, cardIds) => startSession(title, state.cards.filter((c) => cardIds.includes(c.id))),
    isBusy: () => !redraw,
    refresh() {
      // Halb Getipptes nicht wegwerfen.
      if (!redraw || [...root.querySelectorAll('input:not([type=file])')].some((i) => i.value)) return;
      const top = root.scrollTop;
      redraw();
      root.scrollTop = top;
    },
  }, { open: fromLogin });
}

store.loadState()
  .then((loaded) => {
    state = loaded;
    showHome();
    startChat().catch(console.warn);
  })
  .catch((error) => show(h('p', {}, `Die App kann nicht starten: ${error.message}`)));
