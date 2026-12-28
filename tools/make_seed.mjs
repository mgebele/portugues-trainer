// Erzeugt app/js/seed.js: Startkarten mit freien Bildern (Leitbild des englischen Wikipedia-Artikels,
// Lizenz und Urheber von Wikimedia). Die Bilder werden nur verlinkt, nicht heruntergeladen.
import { writeFileSync } from 'node:fs';

// [portugiesisch, deutsch, Wikipedia-Titel oder Emoji, Deutsch schon vorher zeigen]
const groups = [
  ['essen', 'Essen & Trinken', [
    ['a maçã', 'der Apfel', 'Apple'], ['a banana', 'die Banane', 'Banana'],
    ['a laranja', 'die Orange', 'Orange (fruit)'], ['o abacaxi', 'die Ananas', 'Pineapple'],
    ['a manga', 'die Mango', 'Mango'], ['o pão', 'das Brot', 'Bread'],
    ['o queijo', 'der Käse', 'Cheese'], ['o ovo', 'das Ei', 'Egg as food'],
    ['o leite', 'die Milch', 'Milk'], ['o café', 'der Kaffee', 'Coffee'],
    ['a água', 'das Wasser', 'Drinking water'], ['o arroz', 'der Reis', 'Cooked rice'],
    ['o feijão', 'die Bohnen', 'Bean'], ['a carne', 'das Fleisch', 'Meat'],
    ['o frango', 'das Hähnchen', 'Chicken as food'], ['o peixe', 'der Fisch', 'Fish as food'],
    ['o prato', 'der Teller', 'Plate (dishware)'], ['o garfo', 'die Gabel', 'Fork'],
    ['a faca', 'das Messer', 'Table knife'], ['a colher', 'der Löffel', 'Spoon'],
  ]],
  ['familie', 'Bei der Familie', [
    ['a casa', 'das Haus', 'House'], ['a mesa', 'der Tisch', 'Table (furniture)'],
    ['a cadeira', 'der Stuhl', 'Chair'], ['a cama', 'das Bett', 'Bed'],
    ['o banheiro', 'das Badezimmer', 'Bathroom'], ['a toalha', 'das Handtuch', 'Towel'],
    ['a chave', 'der Schlüssel', 'Lock and key'], ['o cachorro', 'der Hund', 'Dog'],
    ['o sogro', 'der Schwiegervater', '👴', true], ['a sogra', 'die Schwiegermutter', '👵', true],
    ['bom dia', 'Guten Morgen', 'Sunrise', true], ['boa noite', 'Guten Abend / Gute Nacht', 'Night sky', true],
    ['obrigado / obrigada', 'Danke (Mann / Frau)', '🙏', true], ['por favor', 'Bitte (wenn du um etwas bittest)', '🤲', true],
    ['com licença', 'Entschuldigung, darf ich?', '🚪', true], ['tudo bem?', 'Alles gut?', '👋', true],
    ['prazer em conhecer', 'Freut mich, Sie kennenzulernen', 'Handshake', true],
    ['está muito gostoso', 'Das ist sehr lecker', '😋', true],
    ['estou satisfeito / estou satisfeita', 'Ich bin satt (Mann / Frau)', '🍽️', true],
    ['onde fica o banheiro?', 'Wo ist das Bad?', '🚻', true],
  ]],
];

// Von Hand geprueft: Dateien, die besser passen als das Leitbild des Artikels.
const better = {
  'o abacaxi': 'Ananas 01.JPG', 'o ovo': 'Brown chicken eggs (1).jpg', 'a carne': 'Raw beef steak, 2011.jpg',
  'o frango': 'A plate with bone-in roast chicken and boiled broccoli.jpg', 'o cachorro': 'Golden Retriever Hund Dog.JPG',
  'o banheiro': 'Showerbathtub, toilet, single sink. (5ca39ad4-6d10-49fc-9eb6-71655535bc78).jpg',
  'a banana': 'Banana bunch.jpeg', 'a cama': '44 Made bed with richly decorated pillows and ornate bedspread.jpg',
  'o prato': 'Empty table setting plate fork knife (42585288225).jpg', 'a água': 'Glass of water (29485).jpg',
  'o peixe': 'Sparus aurata Sardegna.jpg',
  'a mesa': 'Zemplín Museum in Michalovce - History permanent exhibition - Dining room - Late Art Nouveau furniture set, dining table, chairs, early 20th century 02.jpg',
  'a casa': 'Modern house exterior with red roof and landscaped garden under clear blue sky.jpg',
  'o feijão': 'Black Beans 2.JPG', 'a faca': 'Kyotop Kitchen Knife (46899633822).jpg',
};

const isTitle = (image) => /^[A-Z]/.test(image);

async function query(host, params) {
  const url = `https://${host}/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params });
  const res = await fetch(url, { headers: { 'User-Agent': 'vocab-seed-script/1.0' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return (await res.json()).query;
}

const titles = groups.flatMap(([, , cards]) => cards.map((c) => c[2]).filter(isTitle));
const pages = await query('en.wikipedia.org', {
  titles: titles.join('|'), prop: 'pageimages', piprop: 'thumbnail|name', pithumbsize: '500',
  pilicense: 'free', pilimit: '50', redirects: '1',
});
const follow = (title) => {
  for (const list of [pages.normalized, pages.redirects]) title = list?.find((r) => r.from === title)?.to ?? title;
  return title;
};
const images = new Map(titles.map((t) => [t, pages.pages.find((p) => p.title === follow(t))]));

const files = [...images.values()].filter((p) => p?.pageimage).map((p) => `File:${p.pageimage}`);
const info = await query('commons.wikimedia.org', {
  titles: [...new Set([...files, ...Object.values(better).map((f) => `File:${f}`)])].join('|'),
  prop: 'imageinfo', iiprop: 'extmetadata|url', iiurlwidth: '500',
  iiextmetadatafilter: 'Artist|LicenseShortName',
});
const plain = (html = '') => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 60);
const credits = new Map(info.pages.map((p) => {
  const meta = p.imageinfo?.[0]?.extmetadata ?? {};
  return [p.title.slice(5).replace(/ /g, '_'), {
    url: p.imageinfo?.[0]?.thumburl,
    credit: {
      author: plain(meta.Artist?.value), license: meta.LicenseShortName?.value ?? '',
      source: p.imageinfo?.[0]?.descriptionurl ?? '',
    },
  }];
}));

const missing = [];
const seed = { groups: [], cards: [] };
for (const [groupId, name, cards] of groups) {
  seed.groups.push({ id: groupId, name });
  cards.forEach(([pt, de, image, hint = false], i) => {
    let media = { type: 'emoji', text: image };
    if (isTitle(image)) {
      const page = images.get(image);
      const file = better[pt] && credits.get(better[pt].replace(/ /g, '_'));
      if (better[pt] && !file?.url) throw new Error(`Bilddatei fehlt: ${better[pt]}`);
      if (file) media = { type: 'image', url: file.url, credit: file.credit };
      else if (page?.thumbnail) media = { type: 'image', url: page.thumbnail.source, credit: credits.get(page.pageimage)?.credit };
      else { missing.push(image); media = null; }
    }
    seed.cards.push({ id: `${groupId}-${i + 1}`, groupId, pt, de, media, hint });
  });
}
writeFileSync(new URL('../app/js/seed.js', import.meta.url),
  '// Erzeugt von tools/make_seed.mjs. Bilder: Wikimedia, Urheber und Lizenz je Karte.\n' +
  `export default ${JSON.stringify(seed, null, 1)};\n`);
console.log(`${seed.cards.length} Karten, ohne Bild: ${missing.join(', ') || 'keine'}`);
console.log('ohne Lizenzangabe:', seed.cards.filter((c) => c.media?.type === 'image' && !c.media.credit?.license).map((c) => c.pt).join(', ') || 'keine');
