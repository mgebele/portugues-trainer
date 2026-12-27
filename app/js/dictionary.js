// Wortvorschlaege aus den Uebersetzungstabellen des deutschen Wiktionary.
// "get" fragt die MediaWiki-API ab und liefert die Seitenliste; im Test eine Attrappe.
const HOST = 'de.wiktionary.org';
const CONTENT = { prop: 'revisions', rvprop: 'content', rvslots: 'main' };
const PT_ARTICLE = { m: 'o', f: 'a', mPl: 'os', fPl: 'as' };
const DE_ARTICLE = { m: 'der', f: 'die', n: 'das' };
// Entweder eine Laenderangabe oder eine Uebersetzung mit optionalem Geschlecht.
const TRANSLATION = /''([^']*?):''|\{\{Ü[a-z]*\|pt\|([^|}]+)[^}]*\}\}(?:\s*\{\{([mf](?:Pl)?)\}\})?/g;
// Gelernt wird brasilianisch: das zuerst, andere Laender zuletzt.
const regionRank = ({ region }) => (region.includes('Brasil') ? 0 : region ? 2 : 1);

// Der erste Treffer je Schluessel bleibt, in der urspruenglichen Reihenfolge.
const unique = (items, key) => {
  const seen = new Map();
  for (const item of items) if (!seen.has(key(item))) seen.set(key(item), item);
  return [...seen.values()];
};
const withArticle = (article, word) => (article ? `${article} ${word}` : word);

// Alle portugiesischen Uebersetzungen einer deutschen Wiktionary-Seite.
export function parseEntry(wikitext) {
  const german = wikitext.split(/^(?===[^=])/m).find((part) => /^==[^=].*\{\{Sprache\|Deutsch\}\}/.test(part)) ?? '';
  const found = [];
  let article; // deutscher Artikel des aktuellen Abschnitts
  let skip = false; // Namen sind keine Vokabeln
  let meaning = 1;
  let gloss = '';
  for (const line of german.split('\n')) {
    if (line.startsWith('=== ')) {
      skip = /Nachname|Vorname|Familienname|Eigenname/.test(line);
      article = DE_ARTICLE[line.match(/\{\{([mfn])\}\}/)?.[1]];
      gloss = '';
      meaning = 1;
    }
    const table = line.match(/\{\{Ü-Tabelle\|([^|]*)\|(?:G=([^|]*))?/);
    if (table) {
      meaning = parseInt(table[1], 10) || 1;
      gloss = (table[2] ?? '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/''|\{\{|\}\}/g, '').trim();
    }
    if (skip || !/^\*+\s*\{\{pt(-BR)?\}\}/.test(line)) continue;
    // Eine Laenderangabe wie ''Portugal:'' gilt bis zur naechsten.
    let region = /\{\{pt-BR\}\}/.test(line) ? 'Brasilien' : '';
    for (const [, marker, pt, genus] of line.matchAll(TRANSLATION)) {
      if (marker !== undefined) region = marker.replace(/\{\{L\||\[\[|\}\}|\]\]/g, '').trim();
      else found.push({ pt: pt.trim(), ptArticle: PT_ARTICLE[genus], article, region, gloss, meaning });
    }
  }
  return found;
}

const content = (page) => page.revisions?.[0]?.slots?.main?.content ?? '';

// Deutsch -> Portugiesisch
export async function suggestPortuguese(input, get) {
  const word = input.replace(/\(.*?\)/g, '').replace(/^(der|die|das|ein|eine) /i, '').replace(/[?!.|]/g, '').trim();
  if (!word) return [];
  const capital = word[0].toUpperCase() + word.slice(1);
  const pages = await get(HOST, { titles: [...new Set([word, capital])].join('|'), ...CONTENT });
  // Kleingeschrieben getippt meint meist das Nomen: "essen" bleibt Verb, "apfel" findet "Apfel".
  pages.sort((a, b) => (b.title === word) - (a.title === word));
  const entries = pages.flatMap((page) => parseEntry(content(page)));
  return unique(entries.sort((a, b) => regionRank(a) - regionRank(b)), (e) => e.pt.toLowerCase())
    .slice(0, 6)
    .map((e) => ({ value: withArticle(e.ptArticle, e.pt), note: [e.region, e.gloss].filter(Boolean).join(' · ') }));
}

// Portugiesisch -> Deutsch: deutsche Seiten suchen, die das Wort als Uebersetzung nennen.
export async function suggestGerman(input, get) {
  const word = input.split('/')[0].replace(/["\\?!.]/g, '').replace(/^(o|a|os|as|um|uma) /i, '').trim().toLowerCase();
  if (!word) return [];
  const pages = await get(HOST, { generator: 'search', gsrsearch: `insource:"pt ${word}"`, gsrlimit: '20', ...CONTENT });
  const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const entries = pages.sort((a, b) => a.index - b.index)
    .flatMap((page) => parseEntry(content(page)).map((e) => ({ ...e, title: page.title })));
  // Akzente zaehlen (avô ist nicht avó); nur ohne Treffer wird grosszuegiger verglichen.
  let hits = entries.filter((e) => e.pt.toLowerCase() === word);
  if (!hits.length) hits = entries.filter((e) => plain(e.pt) === plain(word));
  hits.sort((a, b) => a.meaning - b.meaning);
  return unique(hits, (e) => e.title)
    .slice(0, 6)
    .map((e) => ({ value: withArticle(e.article, e.title), note: e.gloss }));
}
