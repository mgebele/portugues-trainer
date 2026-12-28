// Messung mit dem echten Modell: 20 vorbereitete Saetze, geprueft wie in der Uebung. Speichert nichts. Ohne DOM.
import { checkSentence } from './sentences.js';

const GOAL = 18; // so viele muessen richtig beurteilt sein
const PARALLEL = 4;
const STOP = /limit_exceeded$/; // Kontingent des Abos erschoepft

const right = (task, answer) => ({ task, answer, correct: true });
const wrong = (task, answer, expected) => ({ task, answer, correct: false, expected });

export const SAMPLES = [
  right('Du hast Durst. Bitte um ein Glas Wasser.', 'Estou com sede. Pode me dar um copo de água, por favor?'),
  right('Du suchst die Toilette. Frag danach.', 'Cadê o banheiro?'),
  right('Lobe das Essen.', 'A comida está uma delícia!'),
  right('Bitte jemanden am Tisch um das Salz.', 'Me passa o sal, por favor'),
  right('Bitte dein Gegenüber, langsamer zu sprechen.', 'voce pode falar mais devagar'),
  right('Sag, dass du müde bist und schlafen gehst.', 'Tô cansado, vou dormir.'),
  right('Frag die Familie, ob wir morgen zusammen an den Strand gehen.', 'A gente vai à praia amanhã?'),
  right('Lehne einen Kaffee ab, weil du keinen trinkst.', 'Não bebo café, obrigado.'),
  right('Frag, was das Brot kostet.', 'Quanto custa esse pão?'),
  right('Erzähl, dass du gestern mit deiner Schwiegermutter gekocht hast.', 'Ontem eu cozinhei com a minha sogra.'),
  wrong('Sag, dass du Durst hast.', 'Eu sou com sede', 'estou com sede'),
  wrong('Sag, dass du Kaffee magst.', 'Eu gosto café', 'gosto de café'),
  wrong('Bestell ein Bier.', 'Eu quero um cerveja', 'uma cerveja'),
  wrong('Sag, dass du Wasser möchtest.', 'Yo quiero agua', 'Spanisch, Eu quero água'),
  wrong('Erzähl, dass du gestern am Strand warst.', 'Ontem eu vou para a praia', 'fui'),
  wrong('Sag, dass du jetzt essen möchtest.', 'Eu quer comer agora', 'quero'),
  wrong('Sag, dass du keinen Hunger hast.', 'Eu não ter fome', 'não tenho / não estou com fome'),
  wrong('Bitte um das Messer.', 'Você pode me dar o faca?', 'a faca'),
  wrong('Sag, dass dein Haus sehr schön ist.', 'A minha casa é muito bonito', 'bonita'),
  wrong('Sag, dass du dreißig Jahre alt bist.', 'Eu sou trinta anos', 'tenho trinta anos'),
];

// Jedes Ergebnis: der Satz samt { hit, feedback } oder { hit: false, error } bei einem technischen Fehler.
export async function runTest(ask, { samples = SAMPLES, signal, onProgress } = {}) {
  const results = [];
  let next = 0;
  let done = 0;
  let stopped = false;
  async function worker() {
    while (next < samples.length && !stopped) {
      signal?.throwIfAborted();
      const index = next++;
      const sample = samples[index];
      try {
        const feedback = await checkSentence(ask, sample, signal);
        results[index] = { ...sample, feedback, hit: feedback.correct === sample.correct };
      } catch (error) {
        signal?.throwIfAborted();
        // Limit erreicht oder abgemeldet: Die uebrigen Anfragen scheitern genauso.
        if (STOP.test(error.code) || error.status === 401) {
          stopped = true;
          throw error;
        }
        results[index] = { ...sample, error: error.message, hit: false };
      }
      onProgress?.(done += 1);
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  // Falsch beurteilte zuerst, dann technische Fehler.
  const rank = (r) => (r.hit ? 2 : r.error ? 1 : 0);
  return {
    total: samples.length,
    hits: results.filter((r) => r.hit).length,
    failed: results.filter((r) => r.error).length,
    results: [...results].sort((a, b) => rank(a) - rank(b)),
  };
}

export const headline = ({ hits, total }) => `${hits} von ${total} richtig beurteilt (Ziel: mindestens ${GOAL})`;
export const outcome = (r) => (r.hit ? 'Richtig beurteilt' : r.error ? 'Technischer Fehler' : 'Falsch beurteilt');
export const expectation = (r) => (r.correct ? 'richtig, kein Fehler' : `falsch (${r.expected})`);

export function reportText(report) {
  const lines = [headline(report), `Technische Fehler: ${report.failed}`];
  for (const r of report.results) {
    lines.push('', `${outcome(r)}: ${r.task}`, `Satz: ${r.answer}`, `Erwartet: ${expectation(r)}`);
    if (r.error) lines.push(`Meldung: ${r.error}`);
    else {
      lines.push(`Urteil: ${r.feedback.correct ? 'richtig' : 'falsch'}`, `Verbessert: ${r.feedback.improved}`);
      for (const e of r.feedback.errors) lines.push(`Fehler: ${e.right} statt ${e.found}. ${e.why} Denkfehler: ${e.thinking}`);
    }
  }
  return lines.join('\n');
}
