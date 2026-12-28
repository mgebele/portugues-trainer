// Misst mit dem echten Modell, ob die Figur im Ueberlebens-Spiel den Lerner beim Wort nimmt. Speichert nichts im Lernstand.
// Braucht das laufende Programm (tools/coach/server.mjs) mit Anmeldung. Aufruf: node tools/szene_messen.mjs esstisch (oder baeckerei, bus)
import { askReaction } from '../app/js/scene.js';
import { SCENES } from '../app/js/scenes.js';
import { checkSentence } from '../app/js/sentences.js';

const PARALLEL = 4;
const URL = 'http://localhost:8765';

// goal: so viele Handlungen muessen mindestens stimmen.
// samples: [Beduerfnis, Satz, erwartete Handlung, Satz fehlerfrei?, erwartete Menge]. Alles vor der ersten Messung festgelegt.
const TESTS = {
esstisch: { goal: 29, samples: [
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
] },
baeckerei: { goal: 29, samples: [
  ['broetchen', 'Quatro pães, por favor', 'broetchen', true, 4],
  ['broetchen', 'Eu quero quatro pão francês', 'broetchen', false, 4],
  ['broetchen', 'me vê 4 pãezinhos', 'broetchen', true, 4],
  ['broetchen', 'Quero quarenta pães', 'broetchen', false, 40],
  ['broetchen', 'Catorze pães, por favor', 'broetchen', false, 14],
  ['broetchen', 'Quero dois pães', 'broetchen', false, 2],
  ['broetchen', 'Quatro bolos, por favor', 'kuchen', false],
  ['kaese', 'Duzentos gramas de queijo, por favor', 'kaese', true, 200],
  ['kaese', 'Eu quer 200 grama queijo', 'kaese', false, 200],
  ['kaese', 'Dois quilos de queijo', 'kaese', false, 2000],
  ['kaese', 'Vinte gramas de queijo', 'kaese', false, 20],
  ['kaese', 'Quero queijo', 'kaese', false, 0],
  ['kaese', 'Duzentos gramas de presunto', 'schinken', false],
  ['kaffee_ohne', 'Um café sem açúcar', 'kaffee_ohne', true],
  ['kaffee_ohne', 'Um café com açúcar', 'kaffee_mit', false],
  ['kaffee_ohne', 'Um café, por favor', 'kaffee_mit', false],
  ['preis', 'Quanto custa tudo?', 'preis', true],
  ['preis', 'quanto é', 'preis', true],
  ['preis', 'Que horas são?', 'uhrzeit', false],
  ['karte', 'Vou pagar com cartão', 'karte', true],
  // Zwoelf Proben, nach der ersten Messung (20 von 20) geschrieben. Das Ziel war davor 18 von 20.
  ['broetchen', 'Eu quer quatro pao', 'broetchen', false, 4],
  ['broetchen', 'Meia dúzia de pães', 'broetchen', false, 6],
  ['broetchen', 'Quatro pães de queijo', 'kaesebaellchen', false],
  ['broetchen', 'Vier Brötchen bitte', 'versteht_nicht', false],
  ['kaese', 'Me vê duzentas gramas de queijo', 'kaese', true, 200],
  ['kaese', 'Meio quilo de queijo', 'kaese', false, 500],
  ['kaese', 'Duzentos gramas de manteiga', 'butter', false],
  ['kaffee_ohne', 'Café não açúcar', 'kaffee_ohne', false],
  ['kaffee_ohne', 'Não quero café, quero suco', 'saft', false],
  ['preis', 'Quanto costa isso?', 'preis', false],
  ['karte', 'Posso pagar no cartão?', 'karte', true],
  ['karte', 'Vou pagar em dinheiro', 'bargeld', false],
] },
bus: { goal: 29, samples: [
  ['zentrum', 'Este ônibus vai para o centro?', 'zentrum', true],
  ['zentrum', 'Vai pro centro?', 'zentrum', true],
  ['zentrum', 'onibus vai centro?', 'zentrum', false],
  ['zentrum', 'Esse ônibus vai para a praia?', 'strand', false],
  ['zentrum', 'Eu quero ir para o aeroporto', 'flughafen', false],
  ['preis', 'Quanto custa a passagem?', 'preis', true],
  ['preis', 'quanto é', 'preis', true],
  ['preis', 'Quanto tempo demora?', 'uhrzeit', false],
  ['bescheid', 'Pode me avisar no centro, por favor?', 'bescheid', true],
  ['bescheid', 'Você me avisa quando chegar?', 'bescheid', true],
  ['bescheid', 'Pode mim avisa no ponto', 'bescheid', false],
  ['bescheid', 'Onde eu desço?', 'haltestelle', false],
  ['aussteigen', 'Quero descer aqui', 'aussteigen', true],
  ['aussteigen', 'Eu quero subir', 'einsteigen', false],
  ['aussteigen', 'Quero ir para a praia', 'strand', false],
  ['aussteigen', 'Não quero descer', 'weiterfahren', false],
  ['markt', 'Onde fica o mercado?', 'markt', true],
  ['markt', 'Como eu chego no mercado?', 'markt', true],
  ['markt', 'onde esta mercado', 'markt', false],
  ['markt', 'Onde tem uma farmácia?', 'apotheke', false],
  // Zwoelf Proben, nach der ersten Messung (19 von 20) geschrieben. Das Ziel war davor 18 von 20.
  // Danach wurde der Hinweis zu einsteigen ergaenzt, "Eu quero subir" ist seitdem keine unabhaengige Probe mehr.
  ['zentrum', 'O ônibus passa no centro?', 'zentrum', true],
  ['zentrum', 'Eu quer ir no centro', 'zentrum', false],
  ['preis', 'Quanto costa o bilhete?', 'preis', false],
  ['preis', 'Você tem troco?', 'wechselgeld', false],
  ['bescheid', 'Me avisa, por favor', 'bescheid', true],
  ['bescheid', 'Pode me dizer quando chegarmos?', 'bescheid', true],
  ['bescheid', 'Posso sentar aqui?', 'sitzplatz', false],
  ['aussteigen', 'Eu desce aqui', 'aussteigen', false],
  ['aussteigen', 'Vou descer', 'aussteigen', true],
  ['markt', 'Para que lado fica o mercado?', 'markt', true],
  ['markt', 'Onde é a banheiro?', 'toilette', false],
  ['markt', 'Wo ist der Markt?', 'versteht_nicht', false],
] },
};

const scene = SCENES.find((s) => s.id === process.argv[2]);
if (!scene) throw new Error(`Szene fehlt: ${SCENES.map((s) => s.id).join(' oder ')}`);
const { goal, samples } = TESTS[scene.id];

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
  while (next < samples.length) {
    const index = next++;
    const [key, answer, expected, correct, amount] = samples[index];
    const need = scene.needs.find((n) => n.action === key);
    const start = Date.now();
    // Wie im Spiel: die Reaktion der Figur und die Satzpruefung gleichzeitig.
    const [reaction, feedback] = await Promise.allSettled([
      askReaction(ask, scene, { says: need.says, answer }).then((r) => ({ ...r, ms: Date.now() - start })),
      checkSentence(ask, { task: need.check, answer }),
    ]);
    results[index] = { key, answer, expected, correct, amount, reaction, feedback };
  }
}
await Promise.all(Array.from({ length: PARALLEL }, worker));

let hits = 0;
let judged = 0;
for (const { key, answer, expected, correct, amount, reaction, feedback } of results) {
  const r = reaction.value;
  const hit = r?.action === expected && (amount === undefined || r.amount === amount);
  hits += hit;
  console.log(`${hit ? 'ok    ' : 'FALSCH'} [${key}] ${answer} -> ${r ? `${r.action} ${r.amount ?? ''} (${r.heard}) ${r.ms} ms` : reaction.reason.message}${hit ? '' : `, erwartet ${expected} ${amount ?? ''}`}`);
  const f = feedback.value;
  judged += f?.correct === correct;
  console.log(`${f?.correct === correct ? '      ' : 'URTEIL'} Satz: ${f ? `${f.correct ? 'richtig' : 'falsch'}, ${f.improved}` : feedback.reason.message}`);
}
console.log(`\n${hits} von ${samples.length} Handlungen stimmen (Ziel: mindestens ${goal})`);
console.log(`${judged} von ${samples.length} Sätze richtig beurteilt`);
process.exitCode = hits >= goal ? 0 : 1;
