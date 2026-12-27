// Handy und PC verbinden. Wird nur geladen, wenn das lokale Programm laeuft.
import { button, h } from './dom.js';
import { callCoach } from './coach.js';

const time = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const date = (ms) => new Date(ms).toLocaleDateString('de-DE');

// Am neuen Geraet: Code vom PC eingeben.
export function pairView(onPaired) {
  const input = h('input', {
    class: 'answer', inputMode: 'numeric', autocomplete: 'off', required: true, 'aria-label': 'Code vom PC', placeholder: '1234 5678', maxLength: 12,
  });
  const submit = h('button', { class: 'primary' }, 'Verbinden');
  const message = h('p', { class: 'problem', 'aria-live': 'polite' });
  async function pair(e) {
    e.preventDefault();
    submit.disabled = true;
    message.textContent = '';
    try {
      await callCoach('pair', { code: input.value });
    } catch (error) {
      message.textContent = error.message;
      submit.disabled = false;
      input.select();
      return;
    }
    onPaired();
  }
  return h('section', { class: 'panel' },
    h('h2', {}, 'Mit dem PC verbinden'),
    h('p', {}, 'Gib den Code ein, der am PC steht: im Fenster des Programms oder dort in der App unter "Handy verbinden".'),
    h('form', { class: 'fields', onsubmit: pair }, input, message, submit),
    h('p', { class: 'muted' }, 'Das ist nur beim ersten Mal nötig.'));
}

// Am PC: Adresse und Code zeigen, verbundene Geraete sehen und entfernen.
export function devicesView() {
  const connect = h('div', {});
  const list = h('div', {});
  const message = h('p', { class: 'problem', 'aria-live': 'polite' });
  const section = h('section', { class: 'panel' }, h('h2', {}, 'Handy verbinden'), connect, h('h3', {}, 'Verbundene Geräte'), list, message);
  let shown = '';

  async function act(action, data) {
    try {
      await callCoach(action, data);
    } catch (error) {
      message.textContent = error.message;
      return;
    }
    await refresh();
  }

  function draw({ address, code, devices }) {
    connect.replaceChildren(...(address ? [
      h('p', {}, 'Das Handy muss im selben WLAN sein. Öffne dort im Browser:'),
      h('p', { class: 'big' }, address),
      ...(code ? [
        h('p', {}, 'Gib dann diesen Code ein:'),
        h('p', { class: 'big' }, code.text.replace(/^.{4}/, '$& ')),
        h('p', { class: 'muted' }, `Gilt bis ${time(code.expires)} Uhr und nur für ein Gerät.`),
      ] : [h('p', {}, 'Für ein neues Gerät brauchst du dann einen Code.')]),
      h('div', { class: 'row' }, button(code ? 'Anderer Code' : 'Code anzeigen', () => act('code'), code ? '' : 'primary')),
    ] : [
      h('p', {}, 'Gerade ist die App nur an diesem PC erreichbar. Beende das Programm und starte es so:'),
      h('p', { class: 'command' }, 'node tools/coach/server.mjs --heimnetz'),
    ]));
    list.replaceChildren(devices.length ? h('ul', { class: 'list' }, devices.map(({ id, name, added }) => h('li', { class: 'bar' },
      h('span', {}, h('strong', {}, name), h('small', {}, `seit ${date(added)}, ${time(added)} Uhr`)),
      button('Entfernen', () => confirm(`${name} entfernen? Das Gerät braucht danach einen neuen Code.`) && act('remove', { id }), 'link'))))
      : h('p', { class: 'muted' }, 'Noch keine.'));
  }

  async function refresh() {
    try {
      const info = await callCoach('devices');
      message.textContent = '';
      if (JSON.stringify(info) !== shown) draw(info); // sonst verloere ein Knopf den Fokus
      shown = JSON.stringify(info);
    } catch (error) {
      message.textContent = error.message;
    }
  }

  // Zeigt von selbst, wenn das Handy verbunden ist, solange diese Ansicht offen ist.
  const timer = setInterval(() => (section.isConnected ? refresh() : clearInterval(timer)), 3000);
  refresh();
  return section;
}
