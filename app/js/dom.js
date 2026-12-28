// Kleiner DOM-Helfer. Texte landen immer als Text, nie als HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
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
export const date = (ms) => new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
