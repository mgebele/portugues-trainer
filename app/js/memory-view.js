// Oberflaeche zum Memory: Bereich auf der Startseite und das Spiel. Die Regeln stehen in memory.js.
import { button, cheer, h } from './dom.js';
import { countdown, createGame, MIN_CARDS, pickCards, playable, SIZES } from './memory.js';
import { hush, speak, speechProblem } from './speech.js';

const DEAL = 500; // ms, so lange wird mindestens ausgeteilt
const LOAD_LIMIT = 5000; // spaetestens dann beginnt das Einpraegen, auch ohne alle Bilder
const TURN = 550; // eine Karte dreht sich um, siehe style.css
const TURN_ALL = 800; // alle nacheinander
const WRONG = 1200; // falsche Karte ansehen
const REVEAL = 1700; // richtige Karte ansehen
const RESULT = 900; // letzte Karte ansehen, dann das Ergebnis
const MIN_TILE = 56; // Pixel
const GAP = 6;

const source = (cards, { groupId }) => (groupId ? cards.filter((c) => c.groupId === groupId) : cards);

// Die Karten eines neuen Spiels zur Wahl auf der Startseite.
export const gameCards = (cards, choice) => pickCards(source(cards, choice), choice.size);

// choice: { groupId, size }, bleibt ueber das Neuzeichnen hinweg erhalten.
export function memoryPanel({ groups, cards, choice, start }) {
  if (!groups.some((g) => g.id === choice.groupId)) choice.groupId = '';
  const info = h('p', { class: 'muted', 'aria-live': 'polite' });
  const play = button('Memory spielen', start, 'primary');
  const select = h('select', { 'aria-label': 'Karten für das Memory', onchange: (e) => { choice.groupId = e.target.value; update(); } },
    h('option', { value: '' }, 'Alle Karten'), groups.map((g) => h('option', { value: g.id }, g.name)));
  select.value = choice.groupId;
  const sizes = SIZES.map((size) => button(String(size), () => { choice.size = size; update(); }));

  function update() {
    sizes.forEach((b, i) => b.setAttribute('aria-pressed', String(SIZES[i] === choice.size)));
    const n = playable(source(cards, choice)).length;
    play.hidden = n < MIN_CARDS;
    if (n < MIN_CARDS) info.textContent = `Für Memory braucht es ${MIN_CARDS} Karten mit Bild. Hier ${n === 1 ? 'ist es' : 'sind es'} ${n}.`;
    else info.textContent = n < choice.size ? `Hier gibt es ${n} Karten mit Bild. Alle spielen mit.` : '';
  }
  update();

  return h('section', { class: 'panel memory-panel' },
    h('div', { class: 'title' }, h('h2', {}, 'Memory'), h('span', { class: 'fan', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))),
    h('p', { class: 'muted' }, 'Präg dir die Bilder ein. Dann findest du zu jedem Wort die Karte.'),
    h('div', { class: 'choose' }, select, h('div', { class: 'pills', role: 'group', 'aria-label': 'Anzahl der Karten' }, sizes)),
    info,
    h('div', { class: 'row' }, play));
}

// cards: eine eigene Kopie, sie aendert sich waehrend des Spiels nicht. save(ergebnis) speichert ein beendetes Spiel.
// Liefert { node, start, leave }: start() erst, wenn node auf der Seite ist.
export function memoryView({ cards, mediaNode, save, over, home, again }) {
  const game = createGame(cards);
  const total = game.cards.length;
  const timers = new Set();
  let ticker = null;
  let phase = 'loading'; // loading, memorize, turning, search, done
  let gone = false;
  const later = (ms, run) => {
    const timer = setTimeout(() => { timers.delete(timer); run(); }, ms);
    timers.add(timer);
  };

  const count = h('strong', {});
  const streak = h('span', { class: 'streak' });
  const progress = h('progress', { max: total, value: 0, 'aria-label': 'Offene Karten' });
  const stage = h('div', { class: 'stage' });
  const feedback = h('p', { class: 'feedback', role: 'status' });
  const target = h('strong', { class: 'target', lang: 'pt-BR', 'aria-live': 'polite' });
  const listen = button('🔊 Nochmal hören', () => speak(game.current.pt));

  // ---------- Karten ----------

  const loading = [];
  const tiles = new Map(game.cards.map((card, i) => {
    const media = mediaNode(card.media);
    const word = h('span', { class: 'tile-word', lang: 'pt-BR' });
    const picture = h('span', { class: 'tile-picture' }, h('span', { class: 'tile-fallback', lang: 'de' }, card.de), media);
    const el = h('button', { type: 'button', class: 'tile', onclick: () => tap(card.id) },
      h('span', { class: 'tile-inner' },
        h('span', { class: 'tile-face tile-back', 'aria-hidden': 'true' }, '?'),
        h('span', { class: 'tile-face tile-front', 'aria-hidden': 'true' }, picture, word)));
    el.style.setProperty('--i', i);
    // Bis das Bild da ist, und wenn es nie kommt, steht das deutsche Wort dort.
    const file = media.querySelector('img, video');
    if (!file) picture.classList.add('loaded');
    else {
      loading.push(new Promise((resolve) => {
        file.addEventListener(file.tagName === 'VIDEO' ? 'loadeddata' : 'load', () => { picture.classList.add('loaded'); resolve(); }, { once: true });
        file.addEventListener('error', resolve, { once: true });
      }));
    }
    return [card.id, { el, word, card, n: i + 1, solved: false }];
  }));
  const board = h('div', { class: 'board dealing', role: 'group', 'aria-label': 'Karten' }, [...tiles.values()].map((t) => t.el));

  // text: was die Karte offen sagt. word: das portugiesische Wort sichtbar darunter.
  function up(tile, text, word = true) {
    tile.el.classList.add('up');
    tile.word.textContent = word ? tile.card.pt : '';
    tile.word.classList.toggle('long', tile.card.pt.length > 14);
    tile.el.setAttribute('aria-label', `Karte ${tile.n}: ${text}`);
  }
  // Das Wort bleibt stehen, bis die Karte zurueckgedreht ist, sonst verschwaende es mitten in der Drehung.
  function down(tile) {
    tile.el.classList.remove('up', 'miss', 'found');
    tile.el.setAttribute('aria-label', `Karte ${tile.n}, verdeckt`);
  }
  function lock() {
    for (const tile of tiles.values()) tile.el.setAttribute('aria-disabled', String(phase !== 'search' || tile.solved));
  }
  const setPhase = (next) => {
    phase = next;
    node.dataset.phase = next;
    lock();
  };

  function counts() {
    count.textContent = `${game.open} von ${total} offen`;
    streak.textContent = `Serie ${game.streak}`;
    streak.classList.toggle('on', game.streak > 1);
    progress.value = game.open;
  }

  // ---------- Ablauf ----------

  // Alle Karten offen, nur mit Bild, und ein sichtbarer Countdown.
  function memorize() {
    board.classList.add('all');
    for (const tile of tiles.values()) up(tile, tile.card.de, false);
    setPhase('memorize');
    const seconds = countdown(total);
    const end = Date.now() + seconds * 1000;
    const left = h('strong', { class: 'seconds' }, `${seconds} s`);
    const bar = h('progress', { class: 'countdown', max: seconds * 1000, value: seconds * 1000, 'aria-label': 'Zeit zum Einprägen' });
    const ready = button('Ich bin bereit', hide, 'primary');
    stage.replaceChildren(
      h('div', { class: 'timer' }, h('p', {}, 'Präg dir die Bilder ein'), left, ready),
      bar);
    ticker = setInterval(() => {
      const ms = end - Date.now();
      if (ms <= 0) return hide();
      bar.value = ms;
      left.textContent = `${Math.ceil(ms / 1000)} s`;
    }, 100);
  }

  function hide() {
    if (phase !== 'memorize') return;
    clearInterval(ticker);
    const focused = stage.contains(document.activeElement);
    setPhase('turning');
    for (const tile of tiles.values()) down(tile);
    stage.replaceChildren(h('div', { class: 'ask' }, target, listen), feedback);
    listen.hidden = true;
    later(TURN_ALL, () => {
      board.classList.remove('all');
      for (const tile of tiles.values()) tile.word.textContent = '';
      setPhase('search');
      ask(speechProblem() || 'Wo war das?');
      if (focused) tiles.get(game.cards[0].id).el.focus({ preventScroll: true });
    });
  }

  function ask(note) {
    listen.hidden = false;
    target.textContent = game.current.pt;
    target.classList.toggle('long', game.current.pt.length > 18);
    feedback.textContent = note;
    speak(game.current.pt);
  }

  function tap(id) {
    if (phase !== 'search') return;
    const hit = game.tap(id);
    if (!hit) return;
    const tile = tiles.get(id);
    counts();
    if (hit.result === 'right') {
      tile.solved = true;
      tile.el.classList.add('done');
      up(tile, `${tile.card.pt}, gefunden`);
      lock();
      if (game.current) return ask('Richtig!');
      return finish();
    }
    setPhase('turning');
    tile.el.classList.add('miss');
    up(tile, tile.card.pt);
    feedback.textContent = `Das ist "${tile.card.pt}".`;
    later(WRONG, () => {
      down(tile);
      if (hit.result === 'wrong') return later(TURN, () => resume(tile, () => { feedback.textContent = 'Versuch es noch einmal.'; }));
      const right = tiles.get(hit.target.id);
      right.el.classList.add('found');
      up(right, right.card.pt);
      feedback.textContent = 'Hier war es. Das Wort kommt später noch einmal.';
      later(REVEAL, () => {
        down(right);
        later(TURN, () => resume(tile, () => ask('Das nächste Wort.'), right));
      });
    });
  }

  function resume(tile, next, other) {
    tile.word.textContent = '';
    if (other) other.word.textContent = '';
    setPhase('search');
    next();
  }

  function finish() {
    setPhase('done');
    const summary = game.summary();
    listen.hidden = true;
    target.textContent = '';
    feedback.textContent = 'Alle Karten offen!';
    // Sofort speichern: Ab jetzt ist das Spiel beendet, auch wenn jemand gleich weitergeht.
    const saved = save({ cards: summary.total, firstTry: summary.firstTry, missed: summary.missed.map((c) => c.pt) });
    const problem = h('p', { class: 'problem', role: 'alert' });
    saved.catch((error) => { problem.textContent = `Nicht gespeichert: ${error.message}`; });
    later(RESULT, () => result(summary, problem));
  }

  function result({ firstTry, misses, bestStreak, missed }, problem) {
    const stat = (value, label) => h('div', {}, h('strong', {}, String(value)), h('span', {}, label));
    const back = button('Nochmal', again, 'primary');
    node.replaceChildren(h('section', { class: 'panel center result' },
      cheer(),
      h('h2', {}, 'Alle Karten offen'),
      h('div', { class: 'stats' },
        stat(`${firstTry} von ${total}`, 'beim ersten Griff'), stat(misses, misses === 1 ? 'Fehlgriff' : 'Fehlgriffe'), stat(bestStreak, 'beste Serie')),
      missed.length ? h('p', { class: 'muted' }, 'Diese Wörter lohnen sich noch:') : h('p', {}, 'Alles auf Anhieb gefunden.'),
      missed.length ? h('ul', { class: 'missed' }, missed.map((card) => {
        const hear = button('🔊', () => speak(card.pt));
        hear.setAttribute('aria-label', `Vorlesen: ${card.pt}`);
        return h('li', {}, h('span', {}, h('strong', { lang: 'pt-BR' }, card.pt), h('small', {}, card.de)), hear);
      })) : null,
      speechProblem() ? h('p', { class: 'muted' }, speechProblem()) : null,
      problem,
      h('div', { class: 'row' }, back, button('Zur Übersicht', home))));
    window.scrollTo(0, 0);
    node.closest('main')?.scrollTo(0, 0);
    back.focus({ preventScroll: true });
    over();
  }

  // ---------- Aufbau ----------

  // So viele Spalten, dass die Karten moeglichst gross sind und moeglichst alle ohne Scrollen auf den Schirm passen.
  function fit() {
    if (!board.isConnected) return;
    const width = board.clientWidth;
    const scrolled = window.scrollY + (node.closest('main')?.scrollTop ?? 0);
    const height = window.innerHeight - board.getBoundingClientRect().top - scrolled - 10;
    let best = null;
    for (let cols = 2; cols <= Math.min(12, total); cols += 1) {
      const rows = Math.ceil(total / cols);
      const w = Math.floor((width - GAP * (cols - 1)) / cols);
      if (w < MIN_TILE) break;
      const row = Math.floor((height - GAP * (rows - 1)) / rows);
      // Luecken in der letzten Reihe zaehlen ein wenig dagegen.
      const score = Math.min(w, Math.max(row, MIN_TILE), 150) - (cols * rows - total) / cols;
      if (!best || score > best.score) best = { score, cols, w, row };
    }
    if (!best) return;
    const w = Math.min(best.w, 150, Math.max(MIN_TILE, best.row) * 1.3);
    const tall = Math.max(MIN_TILE, Math.min(best.row, w * 1.25));
    board.style.gridTemplateColumns = `repeat(${best.cols}, ${Math.floor(w)}px)`;
    board.style.gridAutoRows = `${Math.floor(tall)}px`;
  }

  const node = h('div', { class: 'memory' },
    h('div', { class: 'bar' }, button('Beenden', home, 'link'), h('span', { class: 'score' }, count, streak)),
    progress, stage, board);
  for (const tile of tiles.values()) down(tile);
  stage.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Die Karten werden ausgeteilt…'));
  setPhase('loading');
  counts();

  return {
    node,
    start() {
      fit();
      window.addEventListener('resize', fit);
      let begun = false;
      const begin = () => {
        if (begun || gone) return;
        begun = true;
        board.classList.remove('dealing');
        memorize();
      };
      later(LOAD_LIMIT, begin);
      later(DEAL, () => Promise.all(loading).then(begin));
    },
    leave() {
      gone = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      clearInterval(ticker);
      window.removeEventListener('resize', fit);
      hush();
    },
  };
}
