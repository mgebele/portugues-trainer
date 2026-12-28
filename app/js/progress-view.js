// Ansicht "Fortschritt" zu coverage.js. Alles von aussen kommt als Parameter herein.
import { coverage, curve, nextWords } from './coverage.js';
import { button, date, h } from './dom.js';

// Unter 1 % zwei Stellen: Ein einzelnes Dingwort soll nicht als 0 % erscheinen.
const percent = (share) => `${(100 * share).toLocaleString('de-DE', { maximumFractionDigits: share < 0.01 ? 2 : 1 })} %`;

// Die Zeile fuer die Startseite.
export const summary = (cards) => `Gelernt: ${percent(coverage(cards).known)} der Alltagswörter`;

// Auftrag an den Assistenten im Chat.
export const orderText = (words) => `Lege aus diesen häufigen Wörtern neue Karten mit kurzen Alltagssätzen an. `
  + 'Jeder Satz enthält mindestens eines der Wörter, möglichst kommt jedes Wort vor. '
  + 'Jede Karte bekommt den deutschen Hinweis (hint: true) und ein Emoji. '
  + 'Alle kommen in die Gruppe "Häufige Wörter": Gibt es sie schon, nimm sie, sonst lege sie an.\n'
  + `Wörter: ${words.join(', ')}`;

// h() aus dom.js kann kein SVG: eigener Namensraum.
function svg(tag, attributes, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  el.append(...children);
  return el;
}

// Treppe: Ein Wert gilt bis zum naechsten Tag mit Antworten.
function chart(points) {
  const [first, last] = [points[0], points.at(-1)];
  const top = Math.max(...points.map((p) => p.value)) || 1;
  const x = (p) => (last.t > first.t ? (300 * (p.t - first.t)) / (last.t - first.t) : 300).toFixed(1);
  const y = (p) => (96 - (92 * p.value) / top).toFixed(1);
  const path = points.map((p, i) => (i ? `H${x(p)}V${y(p)}` : `M${x(p)} ${y(p)}`)).join('');
  const label = `Verlauf der Wörter, die sitzen: am ${date(first.t)} ${percent(first.value)}, heute ${percent(last.value)}.`;
  return h('figure', { class: 'curve' },
    svg('svg', { viewBox: '0 0 300 100', width: '100%', role: 'img', 'aria-label': label },
      svg('path', { d: 'M0 96H300', fill: 'none', stroke: 'currentColor', 'stroke-opacity': '.25' }),
      svg('path', { d: path, fill: 'none', stroke: 'currentColor', 'stroke-width': '2.5', 'stroke-linejoin': 'round' })),
    h('figcaption', { class: 'bar muted' }, h('span', {}, date(first.t)), h('span', {}, `heute ${percent(last.value)}`)));
}

// Mit onOrder (angemeldet) geht ein Auftrag in den Chat, sonst oeffnet ein Tipp auf ein Wort die neue Karte.
function suggestions(words, onOrder, onWord) {
  if (!words.length) return [h('p', { class: 'muted' }, 'Die häufigsten Wörter stehen alle schon auf deinen Karten.')];
  const intro = h('p', { class: 'muted' }, 'Diese häufigen Wörter stehen noch auf keiner Karte.',
    onOrder ? null : ' Tippe auf eins, um eine Karte anzulegen.');
  if (!onOrder) {
    return [intro, h('div', { class: 'row' }, words.map((word) => {
      const add = button(word, () => onWord(word));
      add.lang = 'pt-BR';
      return add;
    }))];
  }
  const message = h('p', { class: 'muted', role: 'status' });
  const create = button('Sätze dazu anlegen lassen', () => {
    if (!onOrder(words)) {
      message.textContent = 'Der Assistent arbeitet gerade noch. Bitte gleich noch einmal.';
      return;
    }
    create.disabled = true;
    message.textContent = 'Auftrag gegeben. Den Stand siehst du beim Assistenten.';
  }, 'primary');
  return [intro,
    h('ul', { class: 'words' }, words.map((word) => h('li', { lang: 'pt-BR' }, word))),
    h('div', { class: 'row' }, create),
    message];
}

const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);

export function progressView({ state, now, onOrder, onWord }) {
  const { known, learning } = coverage(state.cards);
  const points = curve(state, now);
  const stat = (value, label) => h('div', {}, h('strong', {}, percent(value)), h('span', {}, label));
  return h('div', { class: 'progress-view' },
    h('section', { class: 'panel' },
      h('h2', {}, 'Fortschritt'),
      h('p', { class: 'muted' }, 'So viel der Wörter im brasilianischen Alltag decken deine Karten ab.'),
      h('div', { class: 'stats center' }, stat(known, 'sitzt'), stat(learning, 'im Lernen')),
      points.length ? chart(points)
        : h('p', { class: 'muted' }, 'Die Kurve erscheint, wenn du an zwei Tagen geübt hast.')),
    h('section', { class: 'panel' },
      h('h2', {}, 'Als Nächstes'),
      suggestions(nextWords(state.cards), onOrder, onWord)),
    h('p', { class: 'muted' }, 'Gezählt aus Film-Untertiteln, also nur eine Näherung an echte Gespräche. '
      + '78 % der Wörter zu kennen heißt nicht, 78 % zu verstehen. Jede Wortform zählt einzeln.'),
    h('p', { class: 'credit' }, 'Quelle: ', link('https://github.com/hermitdave/FrequencyWords', 'FrequencyWords'),
      ', ', link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0')));
}
