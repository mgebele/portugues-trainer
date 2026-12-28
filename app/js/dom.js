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

export const button = (label, onclick, cls = '') => h('button', { type: 'button', class: cls, onclick }, label);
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
