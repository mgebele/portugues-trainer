// Gleicht die Startkarten mit den Uebersetzungen im deutschen Wiktionary ab (Deutsch -> Portugiesisch).
import seed from '../app/js/seed.js';
import { normalize } from '../app/js/learn.js';

const germanTitle = (de) => de.replace(/\(.*?\)/g, '').replace(/^(der|die|das) /, '').replace(/[?!.]$/, '').trim();
const titles = [...new Set(seed.cards.map((c) => germanTitle(c.de)))];
const url = 'https://de.wiktionary.org/w/api.php?' + new URLSearchParams({
  action: 'query', format: 'json', formatversion: '2', prop: 'revisions', rvprop: 'content', rvslots: 'main',
  titles: titles.join('|'),
});
const response = await fetch(url, { headers: { 'User-Agent': 'vocab-check-script/1.0' } });
if (!response.ok) throw new Error(`Wiktionary antwortet mit ${response.status}`);
const { pages } = (await response.json()).query;

// {{Ü|pt|maçã}} oder {{Üt|pt|...}}
const portuguese = new Map(pages.map((p) => [p.title,
  [...(p.revisions?.[0]?.slots.main.content ?? '').matchAll(/\{\{Üt?xx?\d?\|pt\|([^|}]+)|\{\{Üt?\|pt\|([^|}]+)/g)]
    .map((m) => m[1] ?? m[2])]));

const result = { bestaetigt: [], anders: [], ohneEintrag: [] };
for (const card of seed.cards) {
  const found = portuguese.get(germanTitle(card.de)) ?? [];
  const ours = card.pt.split('/').map(normalize);
  if (!found.length) result.ohneEintrag.push(card.pt);
  else if (found.some((w) => ours.includes(normalize(w)))) result.bestaetigt.push(card.pt);
  else result.anders.push(`${card.pt} (${card.de}): Wiktionary nennt ${[...new Set(found)].slice(0, 6).join(', ')}`);
}
console.log(`bestaetigt: ${result.bestaetigt.length}`);
console.log(`anders: ${result.anders.length}\n  ${result.anders.join('\n  ')}`);
console.log(`ohne Eintrag: ${result.ohneEintrag.length}: ${result.ohneEintrag.join(', ')}`);
