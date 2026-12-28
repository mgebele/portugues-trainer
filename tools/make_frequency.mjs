// Erzeugt app/js/haeufig.js: die haeufigsten Woerter des brasilianischen Portugiesisch mit ihrer Anzahl.
// Quelle: FrequencyWords (https://github.com/hermitdave/FrequencyWords), gezaehlt aus Film-Untertiteln,
// Daten unter CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).
import { writeFileSync } from 'node:fs';

const SOURCE = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/pt_br/pt_br_50k.txt';
const TOTAL = 419352664; // Vorkommen aller 50.000 Zeilen, der feste Nenner
const KEEP = 10000; // so viele Woerter liefert die App mit
const CHECKED = 1000; // so viele sind von Hand durchgesehen, nur daraus kommen Vorschlaege

// Wird nie vorgeschlagen, zaehlt aber in den Prozenten mit.
const EXCLUDED = [
  // Namen
  'john', 'jack', 'sam', 'jesus', 'tom', 'michael', 'joe', 'david', 'charlie', 'frank', 'george', 'mike', 'ben', 'paul',
  // Schimpfwoerter
  'merda', 'idiota', 'porra', 'puta',
  // Bruchstuecke, Abkuerzungen, falsche oder alte Schreibweisen
  'idéia', 'i', 'srta', 's', 'uh', 'oh', 'ah', 'ai', 'quê', 'for', 'voce',
  // Fremdwoerter
  'ok', 'the', 'you', 'hey', 'us',
  // Filmsprache, im Alltag selten gebraucht
  'matar', 'matou', 'morte', 'morto', 'mortos', 'arma', 'armas', 'droga', 'drogas', 'guerra', 'capitão', 'tenente', 'detetive', 'general',
  'assassino', 'assassinato', 'crime', 'prisão', 'vítima', 'ataque', 'missão', 'exército', 'nave', 'inferno', 'sexo', 'diabos', 'senhorita', 'tradução',
];

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`${SOURCE}: ${response.status}`);
const rows = (await response.text()).trim().split(/\r?\n/).map((line) => line.split(' '));
const total = rows.reduce((sum, [, count]) => sum + Number(count), 0);
if (total !== TOTAL) throw new Error(`Summe ist ${total} statt ${TOTAL}. Die Quelle hat sich geaendert.`);

const kept = rows.slice(0, KEEP);
// Die Zeilen stehen spaeter in einem Template-String.
const odd = kept.find(([word, count]) => /[`\\$]/.test(word) || !/^\d+$/.test(count));
if (odd) throw new Error(`Unerwartete Zeile: ${odd.join(' ')}`);
const first = new Set(rows.slice(0, CHECKED).map(([word]) => word));
const unknown = EXCLUDED.filter((word) => !first.has(word));
if (unknown.length) throw new Error(`Nicht unter den ersten ${CHECKED}: ${unknown.join(', ')}`);

writeFileSync(new URL('../app/js/haeufig.js', import.meta.url), `// Erzeugt von tools/make_frequency.mjs, nicht von Hand aendern.
// Quelle: FrequencyWords (https://github.com/hermitdave/FrequencyWords), 2018/pt_br, aus Film-Untertiteln.
// Lizenz der Daten: CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).

export const TOTAL = ${total}; // alle Vorkommen der 50.000 Woerter der Quelle
export const CHECKED = ${CHECKED}; // nur aus den ersten so vielen kommen Vorschlaege
// Namen, Schimpfwoerter, Bruchstuecke, Fremdwoerter, Filmsprache: nie vorschlagen.
export const EXCLUDED = new Set([
${EXCLUDED.map((word) => `  '${word}',`).join('\n')}
]);

// Je Zeile "wort anzahl", haeufigste zuerst.
export default \`
${kept.map((row) => row.join(' ')).join('\n')}
\`;
`);
console.log(`${kept.length} Woerter, Summe ${total}, ${EXCLUDED.length} ausgeschlossen.`);
