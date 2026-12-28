// Misst mit dem echten Modell, ob die Oma im Ueberlebens-Spiel den Lerner beim Wort nimmt. Speichert nichts im Lernstand.
// Braucht das laufende Programm (tools/coach/server.mjs) mit Anmeldung. Aufruf: node tools/szene_messen.mjs
import { askVovo, NEEDS } from '../app/js/scene.js';
import { checkSentence } from '../app/js/sentences.js';

const GOAL = 29;
const PARALLEL = 4;
const URL = 'http://localhost:8765';

// [Beduerfnis, Satz, erwartete Handlung, Satz fehlerfrei?]. Saetze und Handlungen vor der ersten Messung festgelegt.
const SAMPLES = [
  ['wasser', 'Pode me dar um copo de água, por favor?', 'wasser', true],
  ['wasser', 'Eu sou com sede', 'wasser', false],
  ['gabel', 'Preciso de um garfo', 'gabel', true],
  ['gabel', 'eu nao tenho garfo', 'gabel', true],
  ['salz', 'Me passa o sal, por favor', 'salz', true],
  ['aufhoeren', 'Não, obrigado, estou satisfeito', 'aufhoeren', true],
  ['aufhoeren', 'nao quero mais', 'aufhoeren', true],
  ['bad', 'Cadê o banheiro?', 'bad', true],
  ['bad', 'onde esta banheiro', 'bad', false],
  ['wasser', 'Eu quero um café', 'kaffee', false],
  ['wasser', 'Um copo, por favor', 'leeres_glas', false],
  ['wasser', 'Quero pão', 'brot', false],
  ['gabel', 'Preciso de uma faca', 'messer', false],
  ['gabel', 'Eu preciso de um tenedor', 'versteht_nicht', false],
  ['gabel', 'Me dá uma colher', 'loeffel', false],
  ['salz', 'Você tem açúcar?', 'zucker', false],
  ['salz', 'Quero mais carne', 'fleisch', false],
  ['aufhoeren', 'Sim, por favor, quero mais', 'nachschlag', false],
  ['aufhoeren', 'Estou com muita fome', 'nachschlag', false],
  ['bad', 'Eu quero tomar banho', 'handtuch', false],
  // Zweiter Satz Proben, erst nach der letzten Aenderung der Anweisung geschrieben.
  ['wasser', 'Eu é com sede', 'wasser', false],
  ['wasser', 'mim dá agua', 'wasser', false],
  ['gabel', 'Eu precisa garfo', 'gabel', false],
  ['salz', 'Eu quer a sal', 'salz', false],
  ['aufhoeren', 'Eu sou cheio', 'aufhoeren', false],
  ['aufhoeren', 'Chega, obrigado!', 'aufhoeren', true],
  ['bad', 'Onde é banheiro', 'bad', false],
  ['wasser', 'Eu quer suco', 'saft', false],
  ['wasser', 'Ich habe Durst', 'versteht_nicht', false],
  ['gabel', 'Quero um cuchillo', 'versteht_nicht', false],
  ['gabel', 'Tem guardanapo?', 'serviette', false],
  ['bad', 'Onde fica o quarto?', 'schlafzimmer', false],
];

async function ask(request, signal) {
  const response = await fetch(`${URL}/coach/respond`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', origin: URL }, body: JSON.stringify(request),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body.output;
}

const results = [];
let next = 0;
async function worker() {
  while (next < SAMPLES.length) {
    const index = next++;
    const [key, answer, expected, correct] = SAMPLES[index];
    const need = NEEDS.find((n) => n.action === key);
    const start = Date.now();
    // Wie im Spiel: die Reaktion der Oma und die Satzpruefung gleichzeitig.
    const [vovo, feedback] = await Promise.allSettled([
      askVovo(ask, { says: need.says, answer }).then((r) => ({ ...r, ms: Date.now() - start })),
      checkSentence(ask, { task: need.check, answer }),
    ]);
    results[index] = { key, answer, expected, correct, vovo, feedback };
  }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));

let hits = 0;
let judged = 0;
for (const { key, answer, expected, correct, vovo, feedback } of results) {
  const hit = vovo.value?.action === expected;
  hits += hit;
  console.log(`${hit ? 'ok    ' : 'FALSCH'} [${key}] ${answer} -> ${vovo.value ? `${vovo.value.action} (${vovo.value.heard}) ${vovo.value.ms} ms` : vovo.reason.message}${hit ? '' : `, erwartet ${expected}`}`);
  const f = feedback.value;
  judged += f?.correct === correct;
  console.log(`${f?.correct === correct ? '      ' : 'URTEIL'} Satz: ${f ? `${f.correct ? 'richtig' : 'falsch'}, ${f.improved}` : feedback.reason.message}`);
}
console.log(`\n${hits} von ${SAMPLES.length} Handlungen stimmen (Ziel: mindestens ${GOAL})`);
console.log(`${judged} von ${SAMPLES.length} Sätze richtig beurteilt`);
process.exitCode = hits >= GOAL ? 0 : 1;
