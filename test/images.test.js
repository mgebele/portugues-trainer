import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDrawings, findImages, isDrawing, searchImages } from '../app/js/images.js';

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
    assert.equal(titles, 'File:Beach_1.jpg|File:Wave.jpg|File:Terminal.jpg|File:Rx.svg');
    return { query: { pages: [file('Wave.jpg'), file('Beach 1.jpg'), file('Rx.svg'), file('Terminal.jpg')] } };
  });
  const found = await findImages(['Beach', 'ocean wave', 'Airport', 'Pharmacy', 'Hotel|key', 'Beach']);
  assert.deepEqual(found.map((f) => [f.term, f.images.map((i) => i.title)]), [
    ['Beach', ['Beach 1.jpg']], ['ocean wave', ['a.jpg', 'b.jpg', 'Wave.jpg']], ['Airport', ['Terminal.jpg']],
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

const pictogram = (id, over = {}) => ({ _id: id, sex: false, violence: false, keywords: [{ keyword: 'levar' }, { keyword: 'carregar' }, { keyword: 'levar' }], ...over });
const drawing = (id) => `https://static.arasaac.org/pictograms/${id}/${id}_500.png`;
// Attrappe fuer beide Quellen: found nennt je Wort die Zeichnungen, photos: false laesst Wikimedia ausfallen.
function sources(t, found, { photos = true } = {}) {
  const words = [];
  t.mock.method(globalThis, 'fetch', async (address) => {
    const url = new URL(address);
    if (url.host === 'api.arasaac.org') {
      words.push(decodeURIComponent(url.pathname.split('/').slice(3).join('/')));
      const list = found[words.at(-1).split('/').pop()];
      if (list === 'kaputt') return new Response('', { status: 500 });
      return list ? Response.json(list) : Response.json([], { status: 404 });
    }
    if (!photos) return new Response('', { status: 503 });
    if (url.host === 'de.wikipedia.org') return Response.json({ query: { pages: [] } });
    return Response.json({ query: { pages: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map((name, index) => ({ ...file(name), index })) } });
  });
  return words;
}
const short = (list) => list.map((m) => m.url.split('/').pop().replace('500px-', ''));

test('Zeichnungen: brasilianische Suche ohne Artikel, mit Bildnachweis, nichts Anstoessiges', async (t) => {
  const words = sources(t, { levar: [pictogram(1), pictogram(2, { sex: true }), pictogram(3, { violence: true }), pictogram(4), pictogram(5), pictogram(6)] });
  const found = await findDrawings(['levar', 'a irmã', 'obrigado / obrigada', 'tudo bem?', '?']);
  assert.deepEqual(words, ['br/bestsearch/levar', 'br/bestsearch/irmã', 'br/bestsearch/obrigado', 'br/bestsearch/tudo bem']);
  assert.deepEqual(found.map((f) => [f.term, f.images.length]), [['levar', 3], ['a irmã', 0], ['obrigado / obrigada', 0], ['tudo bem?', 0], ['?', 0]]);
  assert.deepEqual(found[0].images[0], {
    title: 'levar, carregar', about: '',
    media: { type: 'image', url: drawing(1), credit: { author: 'Sergio Palao / ARASAAC (Regierung von Aragón)', license: 'CC BY-NC-SA', source: 'https://arasaac.org/pictograms/en/1' } },
  });
  assert.ok(isDrawing(drawing(1)) && !isDrawing('https://static.arasaac.org.boese.example/x.png') && !isDrawing(undefined));
});

test('Formular: bei Dingen Fotos zuerst, sonst Zeichnungen', async (t) => {
  sources(t, { levar: [pictogram(1)], garfo: [pictogram(2)] });
  assert.deepEqual(short(await searchImages('mitnehmen', 'levar')), ['1_500.png', 'a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
  assert.deepEqual(short(await searchImages('Gabel', 'o garfo')), ['a.jpg', 'b.jpg', 'c.jpg', '2_500.png', 'd.jpg']);
});

test('Formular: faellt eine Quelle aus, zaehlt die andere', async (t) => {
  sources(t, { levar: 'kaputt' });
  assert.equal((await searchImages('mitnehmen', 'levar')).length, 4);
  t.mock.restoreAll();
  sources(t, { levar: [pictogram(1)] }, { photos: false });
  assert.deepEqual(short(await searchImages('mitnehmen', 'levar')), ['1_500.png']);
  await assert.rejects(searchImages('nichts', 'nada'), /503/);
});

test('Formular: antwortet eine Quelle nicht, kommt nach dem Zeitlimit die andere', async (t) => {
  t.mock.method(AbortSignal, 'timeout', () => { const c = new AbortController(); setImmediate(() => c.abort(new Error('Zeitlimit'))); return c.signal; });
  sources(t, {});
  const answer = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (address, { signal } = {}) => (new URL(address).host === 'api.arasaac.org'
    ? new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }) : answer(address)));
  assert.equal((await searchImages('mitnehmen', 'levar')).length, 4);
});

test('Agent: ein kaputtes Wort verwirft nicht die anderen, ein Abbruch schon', async (t) => {
  t.mock.method(console, 'warn', () => {});
  sources(t, { levar: [pictogram(1)], chegar: 'kaputt' });
  assert.deepEqual((await findDrawings(['levar', 'chegar'])).map((f) => f.images.length), [1, 0]);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(findDrawings(['chegar'], stop.signal), { name: 'AbortError' });
});
