// Freie Bilder und GIFs von Wikipedia und Wikimedia Commons, immer mit Bildnachweis. Ohne DOM.
const COMMONS = 'commons.wikimedia.org';
const INFO = { prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'Artist|LicenseShortName' };
const PER_TERM = 3;

async function api(host, params, signal) {
  const response = await fetch(`https://${host}/w/api.php?` + new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*', ...params,
  }), { signal });
  if (!response.ok) throw new Error(`Suche antwortet mit ${response.status}`);
  return response.json();
}

export async function wiki(host, params) {
  return (await api(host, params)).query?.pages ?? [];
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
const plain = (html = '') => html.replace(/<[^>]*>/g, '')
  .replace(/&#(\d+);/g, (all, code) => (code < 0x110000 ? String.fromCodePoint(code) : ''))
  .replace(/&(amp|lt|gt|quot|nbsp);/g, (all, name) => ENTITIES[name])
  .trim().slice(0, 60);

function toMedia(page) {
  const info = page.imageinfo[0];
  return {
    type: 'image',
    // GIFs im Original, damit sie sich bewegen.
    url: /\.gif$/i.test(page.title) ? info.url : info.thumburl,
    credit: { author: plain(info.extmetadata?.Artist?.value), license: info.extmetadata?.LicenseShortName?.value ?? '', source: info.descriptionurl },
  };
}

const commonsSearch = (term, limit) => ({
  generator: 'search', gsrsearch: `${term} filetype:bitmap`, gsrnamespace: '6', gsrlimit: String(limit), ...INFO,
});
const inOrder = (pages) => pages.filter((page) => page.imageinfo).sort((a, b) => a.index - b.index);

// Fuer das Formular: zuerst das Leitbild des deutschen Wikipedia-Artikels
// (meist der beste Treffer), danach die Suche auf Wikimedia Commons.
export async function searchImages(term) {
  const [article] = await wiki('de.wikipedia.org', { titles: term, redirects: '1', prop: 'pageimages', piprop: 'name', pilicense: 'free' });
  const lead = article?.pageimage ? await wiki(COMMONS, { titles: `File:${article.pageimage}`, ...INFO }) : [];
  const found = await wiki(COMMONS, commonsSearch(term, 8));
  return [...lead.filter((page) => page.imageinfo), ...inOrder(found)].map(toMedia);
}

const isWikimedia = (url) => URL.canParse(url ?? '') && /^https:\/\/(upload|thumb)\.wikimedia\.org$/.test(new URL(url).origin);

// Fuer den Agenten: viele englische Begriffe auf einmal. Die Leitbilder der Artikel kommen mit wenigen Anfragen
// fuer alle. PNG und SVG sind dort meist Schaubilder, dann zaehlt das Leitbild des deutschen Artikels zum selben Thema.
// Einzeln und nacheinander in die Suche gehen nur Begriffe ohne sicheres Leitbild: kein Artikel, nur ein Schaubild
// oder eine Weiterleitung auf etwas Allgemeineres ("beach umbrella" -> "Umbrella").
// Liefert je Begriff { term, images: [{ title, about, media }] }.
export async function findImages(wanted, signal) {
  // Diese Zeichen haben in Seitentiteln eine eigene Bedeutung.
  const terms = [...new Set(wanted.map((term) => term.replace(/[|#<>[\]{}_]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (!terms.length) return [];
  const ask = async (host, params) => {
    for (let last = false; ; last = true) {
      const { error, query } = await api(host, params, signal);
      if (!error) return query ?? {};
      if (last) throw new Error('Die Bildersuche ist gerade überlastet.');
      await new Promise((resolve) => setTimeout(resolve, 2000));
      signal?.throwIfAborted();
    }
  };
  const usable = (page, about = '') => {
    const media = page?.imageinfo ? toMedia(page) : null;
    // Ohne Lizenz kein Bildnachweis, also kein freies Bild.
    return media?.credit.license && isWikimedia(media.url) ? [{ title: page.title.replace(/^File:/, ''), about, media }] : [];
  };

  const LEAD = { redirects: '1', piprop: 'name', pilimit: '50', pilicense: 'free' };
  const { pages = [], normalized = [], redirects = [] } = await ask('en.wikipedia.org', {
    titles: terms.join('|'), prop: 'pageimages|description|langlinks', lllang: 'de', lllimit: '500', ...LEAD,
  });
  const follow = (list, title) => list.find((r) => r.from === title)?.to ?? title;
  const article = (term) => pages.find((page) => page.title === follow(redirects, follow(normalized, term)) && page.pageimage);
  const isPhoto = (name) => /\.(jpe?g|gif|webp)$/i.test(name ?? '');

  const german = pages.filter((page) => page.pageimage && !isPhoto(page.pageimage)).flatMap((page) => page.langlinks?.[0]?.title ?? []);
  const germanPages = german.length ? (await ask('de.wikipedia.org', { titles: german.join('|'), prop: 'pageimages', ...LEAD })).pages ?? [] : [];
  const germanLead = (page) => germanPages.find((p) => p.title === page.langlinks?.[0]?.title && isPhoto(p.pageimage))?.pageimage;

  const names = [...new Set(terms.map(article).filter(Boolean).flatMap((page) => [page.pageimage, germanLead(page) ?? []].flat()))];
  const files = names.length ? await ask(COMMONS, { titles: names.map((name) => `File:${name}`).join('|'), ...INFO }) : {};
  const sameName = (a, b) => a.replaceAll('_', ' ') === b.replaceAll('_', ' ');
  const file = (name, page) => usable(files.pages?.find((p) => sameName(p.title, `File:${name}`)), `${page.title}: ${page.description ?? ''}`);

  // Ist die Suche ueberlastet, bleiben die schon gefundenen Leitbilder brauchbar. Danach nicht weiter nachbohren.
  let busy = false;
  const search = async (term) => {
    if (busy) return [];
    try {
      return inOrder((await ask(COMMONS, commonsSearch(term, PER_TERM))).pages ?? []);
    } catch (error) {
      signal?.throwIfAborted();
      console.warn(error);
      busy = true;
      return [];
    }
  };

  const results = [];
  for (const term of terms) {
    const page = article(term);
    const lead = page ? [germanLead(page), page.pageimage].filter(Boolean).flatMap((name) => file(name, page)) : [];
    const sure = lead.length && page.title === follow(normalized, term) && isPhoto(lead[0].title);
    const images = sure ? lead : [...(await search(term)).flatMap((found) => usable(found)), ...lead];
    results.push({ term, images });
  }
  return results;
}
