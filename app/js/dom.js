// Kleiner DOM-Helfer. Texte landen immer als Text, nie als HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    // false schaltet aus, was der Browser sonst von selbst einschaltet, z. B. spellcheck.
    if (value == null || (value === false && typeof el[key] !== 'boolean')) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

// h() kann kein SVG: eigener Namensraum.
export function svg(tag, attributes, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  el.append(...children);
  return el;
}

// Strichzeichnungen in 24 x 24, in der Farbe des Textes. Nur Zierde: Der Text daneben sagt, worum es geht.
const ICONS = {
  words: 'M4 6.5A2.5 2.5 0 0 1 6.5 4H16v13H6.5A2.5 2.5 0 0 0 4 19.5zM4 19.5A1.5 1.5 0 0 0 5.5 21H20V8M8 8.5h4',
  play: 'M8 7h8a5 5 0 0 1 4.9 4l.9 4.6a2.4 2.4 0 0 1-4.2 2L15.5 15h-7l-2.1 2.6a2.4 2.4 0 0 1-4.2-2L3.1 11A5 5 0 0 1 8 7zM8 9.5v3M6.5 11h3M15.5 11h.01M17.5 9.8h.01',
  spark: 'M11 4.5l1.7 4.8 4.8 1.7-4.8 1.7L11 17.5l-1.7-4.8L4.5 11l4.8-1.7z',
  star: 'M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  plus: 'M12 5v14M5 12h14',
  camera: 'M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  cards: 'M9 4h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 8v10a2 2 0 0 0 2 2h10',
  heart: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
  pen: 'M4 20l1-4.5L16 4.5a1.8 1.8 0 0 1 2.6 0l.9.9a1.8 1.8 0 0 1 0 2.6L8.5 19zM14 6.5l3.5 3.5',
  again: 'M4.5 12a7.5 7.5 0 0 1 13-5.1L20 9.5M20 4.5v5h-5M19.5 12a7.5 7.5 0 0 1-13 5.1L4 14.5M4 19.5v-5h5',
  chart: 'M5 20v-6M12 20V5M19 20v-9',
  phone: 'M8.5 3h7A1.5 1.5 0 0 1 17 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5v-15A1.5 1.5 0 0 1 8.5 3zM11 18h2',
  save: 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4.5 19.5h15',
  open: 'M9 5l7 7-7 7',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  send: 'M12 19V5M5.5 11.5L12 5l6.5 6.5',
  theme: 'M12 3.5a8.5 8.5 0 1 0 0 17zM12 3.5a8.5 8.5 0 0 1 0 17',
};
export const icon = (...names) => svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' },
  ...names.map((name) => svg('path', { d: ICONS[name], class: `icon-${name}` })));

export const button = (label, onclick, cls = '') => h('button', { type: 'button', class: cls, onclick }, label);
// Knopf nur mit Bild. Der Name ist fuer Vorlesen und Mauszeiger.
export const iconButton = (name, label, onclick, cls = '') => h('button', { type: 'button', class: `round ${cls}`, 'aria-label': label, title: label, onclick }, icon(name));
// Zurueck zur vorigen Seite, oben links.
export const backButton = (onclick) => h('button', { type: 'button', class: 'link back', onclick }, icon('back'), 'Zurück');
// Kleine Feier zum Abschluss einer Runde, nur Zierde (style.css).
export const cheer = () => h('div', { class: 'cheer', 'aria-hidden': 'true' }, '✓',
  Array.from({ length: 10 }, (_, k) => h('i', { style: `--k:${k}` })));
// Vorgeschlagene Karten. Sie entstehen erst nach dem Antippen, ueber den Auftrag an den Assistenten.
// order(text): false, wenn der Assistent noch arbeitet. Ohne Assistent (order fehlt) bleibt es bei der Liste.
// group: Name fuer eine eigene Gruppe, dann gibt es dafuer einen zweiten Knopf.
export function cardOffer(cards, order, group = '') {
  const list = h('ul', { class: 'words' }, cards.map((c) => h('li', {}, h('strong', { lang: 'pt-BR' }, c.pt), ` - ${c.de}`)));
  if (!order) return [list];
  const message = h('p', { class: 'muted', role: 'status' });
  const buttons = [];
  const give = (place) => {
    const lines = cards.map((c) => `- ${c.pt} - ${c.de}`).join('\n');
    if (!order(`Lege diese Karten an, jede mit Bild oder Emoji, ${place}:\n${lines}`)) {
      message.textContent = 'Der Assistent arbeitet gerade noch. Bitte gleich noch einmal.';
      return;
    }
    buttons.forEach((b) => { b.disabled = true; });
    message.textContent = 'Auftrag gegeben. Den Stand siehst du beim Assistenten.';
  };
  buttons.push(button('Diese Karten anlegen', () => give('in einer passenden vorhandenen Gruppe, sonst in "Alltag"')));
  if (group) buttons.push(button(`Als Gruppe "${group}" anlegen`, () => give(`alle in der Gruppe "${group}". Gibt es sie noch nicht, lege sie an`)));
  return [list, ...buttons, message];
}
export const date = (ms) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
