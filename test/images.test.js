import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findImages, searchImages } from '../app/js/images.js';

const info = (name, over = {}) => ({
  url: `https://upload.wikimedia.org/${name}`, thumburl: `https://thumb.wikimedia.org/500px-${name}`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${name}`,
  extmetadata: { Artist: { value: '<a href="x">Ana &amp; Jos&#233;</a>' }, LicenseShortName: { value: 'CC BY 4.0' } }, ...over,
});
const file = (name, over) => ({ title: `File:${name}`, imageinfo: [info(name, over)] });

// Attrappe fuer Wikimedia: answer(host, params) liefert die JSON-Antwort.
function wikimedia(t, answer) {
  const requests = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (url) => {
    const { host, searchParams } = new URL(url);
    const params = Object.fromEntries(searchParams);
    requests.push({ host, params });
    return Response.json(answer(host, params));
  });
  return requests;
}

test('Agent: sichere Leitbilder mit wenigen Anfragen fuer alle, nur der Rest geht in die Suche', async (t) => {
  const requests = wikimedia(t, (host, { titles, gsrsearch }) => {
    if (host === 'en.wikipedia.org') return { query: {
      normalized: [{ from: 'ocean wave', to: 'Ocean wave' }], redirects: [{ from: 'Ocean wave', to: 'Wind wave' }],
      pages: [{ title: 'Beach', pageimage: 'Beach_1.jpg', description: 'Area of sand' }, { title: 'Wind wave', pageimage: 'Wave.jpg' }, { title: 'Airport', pageimage: 'Plan.png', langlinks: [{ lang: 'de', title: 'Flughafen' }] },
        { title: 'Pharmacy', pageimage: 'Rx.svg' }, { title: 'Hotel key', missing: true }],
    } };
    if (host === 'de.wikipedia.org') return { query: { pages: [{ title: 'Flughafen', pageimage: 'Terminal.jpg' }] } };
    if (gsrsearch) return { query: { pages: [{ ...file('b.jpg'), index: 2 }, { ...file('a.jpg'), index: 1 }] } };
    assert.equal(titles, 'File:Beach_1.jpg|File:Wave.jpg|File:Plan.png|File:Terminal.jpg|File:Rx.svg');
    return { query: { pages: [file('Wave.jpg'), file('Beach 1.jpg'), file('Plan.png'), file('Rx.svg'), file('Terminal.jpg')] } };
  });
  const found = await findImages(['Beach', 'ocean wave', 'Airport', 'Pharmacy', 'Hotel|key', 'Beach']);
  assert.deepEqual(found.map((f) => [f.term, f.images.map((i) => i.title)]), [
    ['Beach', ['Beach 1.jpg']], ['ocean wave', ['a.jpg', 'b.jpg', 'Wave.jpg']], ['Airport', ['Terminal.jpg', 'Plan.png']],
    ['Pharmacy', ['a.jpg', 'b.jpg', 'Rx.svg']], ['Hotel key', ['a.jpg', 'b.jpg']]]);
  assert.equal(found[0].images[0].about, 'Beach: Area of sand');
  assert.deepEqual(found[1].images[2].media, {
    type: 'image', url: 'https://thumb.wikimedia.org/500px-Wave.jpg',
    credit: { author: 'Ana & José', license: 'CC BY 4.0', source: 'https://commons.wikimedia.org/wiki/File:Wave.jpg' },
  });
  assert.equal(requests.length, 6);
});

test('Agent: nur Bilder mit Lizenz und von Wikimedia', async (t) => {
  wikimedia(t, (host) => (host === 'en.wikipedia.org' ? { query: { pages: [] } } : { query: { pages: [
    file('ohne.jpg', { extmetadata: {} }), file('fremd.jpg', { thumburl: 'https://upload.wikimedia.org.boese.example/x.jpg' }),
    file('http.jpg', { thumburl: 'http://upload.wikimedia.org/x.jpg' }), file('skript.jpg', { thumburl: 'javascript:alert(1)' }), { title: 'File:leer.jpg' }, file('gut.jpg'),
  ] } }));
  const [{ images }] = await findImages(['x']);
  assert.deepEqual(images.map((i) => i.title), ['gut.jpg']);
});

test('Agent: ueberlastete Suche wird einmal wiederholt, dann nicht weiter gefragt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requests = wikimedia(t, (host) => (host === 'en.wikipedia.org' ? { query: { pages: [] } } : { error: { code: 'too-busy' } }));
  const result = findImages(['x', 'y', 'z']);
  for (let i = 0; i < 20; i += 1) { await new Promise(setImmediate); t.mock.timers.tick(2000); }
  assert.deepEqual((await result).map((r) => r.images), [[], [], []]);
  assert.equal(requests.length, 3);
});

test('Formular: Leitbild des deutschen Artikels zuerst, dann die Suche', async (t) => {
  wikimedia(t, (host, { gsrsearch }) => {
    if (host === 'de.wikipedia.org') return { query: { pages: [{ title: 'Strand', pageimage: 'Strand.jpg' }] } };
    return { query: { pages: gsrsearch ? [{ ...file('tanz.gif'), index: 1 }] : [file('Strand.jpg')] } };
  });
  assert.deepEqual((await searchImages('Strand')).map((m) => m.url), ['https://thumb.wikimedia.org/500px-Strand.jpg', 'https://upload.wikimedia.org/tanz.gif']);
});
