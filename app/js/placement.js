// Kurztest der Einstufung: Anfragen an das Modell, Pruefung der Antworten, Ablauf in drei Bloecken. Ohne DOM.
// ask({ instructions, input, tools }, signal) liefert die Ausgabe des Modells als Liste, wie in agent.js.
// Hier entsteht nur das Ergebnis. Gespeichert wird erst am Ende, Karten und Protokoll bleiben unberuehrt.
import { array, askTool, list, need, object, string, text } from './ask.js';
import { newCards } from './learn.js';
import { FIRST, NEXT, RESULT, SKILL } from './placement-skill.js';
import { LEVELS } from './profile.js';

// Arten der Aufgaben je Block: 4, 3 und 3.
export const BLOCKS = [['verstehen', 'nennen', 'satz', 'text'], ['verstehen', 'nennen', 'satz'], ['nennen', 'satz', 'text']];
export const TASKS = BLOCKS.flat().length;
export const MAX_ANSWER = 300; // Zeichen je Antwort
export const MIN_WORDS = 5; // neue Woerter je Woche
export const MAX_WORDS = 8;
const WEEKS = 4;
const MAX_POINTS = 3; // Staerken und Luecken
const MAX_CARDS = 400; // vorhandene Karten, die mitgehen
const RATINGS = ['richtig', 'teilweise', 'falsch'];
const SURE = ['sicher', 'ungefähr'];

export const neighbours = (level) => LEVELS.filter((_, i) => Math.abs(i - LEVELS.indexOf(level)) <= 1);

// Hoechstens eine Stufe neben from, egal was das Modell meint. Ein unbekanntes Niveau ist unbrauchbar.
function near(level, from) {
  need(LEVELS.includes(level));
  const at = LEVELS.indexOf(from);
  return LEVELS[Math.min(at + 1, Math.max(at - 1, LEVELS.indexOf(level)))];
}

const oneOf = (values) => ({ type: 'string', enum: values });
const taskList = array(object({ kind: oneOf(BLOCKS[0]), task: string, pt: string }));
const tasksTool = { name: 'aufgaben', description: 'Den ersten Block an die App geben.', parameters: object({ tasks: taskList }) };
// Name der Bewertung zur Aufgabe nr. Ein Feld je Aufgabe statt einer Liste: Bei Listen verzaehlt sich das Modell.
const ratingKey = (nr) => `aufgabe_${nr}`;
const blockTool = (levels, keys) => ({
  name: 'block',
  description: 'Bewertung und nächsten Block an die App geben.',
  parameters: object({ ratings: object(Object.fromEntries(keys.map((key) => [key, oneOf(RATINGS)]))), level: oneOf(levels), tasks: taskList }),
});
const resultTool = (levels) => ({
  name: 'einstufung',
  description: 'Ergebnis und Lernplan an die App geben.',
  parameters: object({
    level: oneOf(levels),
    sure: oneOf(SURE),
    reason: string,
    strengths: array(string),
    gaps: array(string),
    weeks: array(object({ title: string, goal: string, grammar: string, words: array(object({ pt: string, de: string })) })),
  }),
});

// Je verlangter Art eine Aufgabe, was zu viel ist, faellt weg. Felder, die zur Art nicht gehoeren, werden nie gezeigt.
function readTasks(tasks, kinds) {
  const rest = [...list(tasks)];
  return kinds.map((kind) => {
    const at = rest.findIndex((t) => t?.kind === kind);
    need(at >= 0);
    const [found] = rest.splice(at, 1);
    return {
      kind,
      task: kind === 'verstehen' ? '' : text(found.task),
      pt: kind === 'verstehen' ? text(found.pt, 100) : kind === 'text' ? text(found.pt, 600) : '',
    };
  });
}

const line = (value, max = 100) => text(value, max).replace(/\s+/g, ' ');

function readWeeks(weeks, cards) {
  need(list(weeks).length >= WEEKS);
  const taken = [...cards]; // Karten und Woerter frueherer Wochen
  return weeks.slice(0, WEEKS).map(({ title, goal, grammar, words }) => {
    const fresh = newCards(list(words).map(({ pt, de }) => ({ pt: line(pt), de: line(de) })), taken).slice(0, MAX_WORDS);
    need(fresh.length >= MIN_WORDS);
    taken.push(...fresh);
    return { title: line(title, 80), goal: line(goal, 200), grammar: line(grammar, 200), words: fresh };
  });
}

// questions: geprueft mit readQuestions (profile.js). Ablauf: step() holt die ersten Aufgaben, dann je Block
// answer(antworten) und step(). Scheitert step, bleibt alles stehen und ein neuer Aufruf fragt dasselbe noch einmal.
export function createPlacement(ask, { why, who, minutes, self }, cards = []) {
  const about = { warum: why, fuer_wen: who || undefined, minuten_am_tag: minutes, eigene_einschaetzung: self };
  const done = []; // bewertete Bloecke
  let block = null; // { level, tasks, given? }
  let result = null;

  const sent = ({ level, tasks, given, ratings, before }) => ({
    stufe: level,
    aufgaben: tasks.map(({ kind, task, pt }, i) => (
      { nr: before + i + 1, art: kind, auftrag: task || undefined, pt: pt || undefined, ...given[i], bewertung: ratings?.[i] })),
  });
  const request = (step, data, tool, read, signal) => askTool(ask, `${SKILL}\n\n${step}`, { angaben: about, ...data }, tool, read, signal);

  async function first(signal) {
    const tasks = await request(FIRST, { stufe: self, arten: BLOCKS[0] }, tasksTool,
      (args) => readTasks(args.tasks, BLOCKS[0]), signal);
    block = { level: self, tasks, before: 0 };
  }

  async function next(signal) {
    const levels = neighbours(block.level);
    const kinds = BLOCKS[done.length + 1];
    const keys = block.tasks.map((_, i) => ratingKey(block.before + i + 1));
    const found = await request(NEXT, { bisher: [...done, block].map(sent), erlaubte_stufen: levels, arten: kinds }, blockTool(levels, keys), (args) => {
      const ratings = keys.map((key) => args.ratings?.[key]);
      need(ratings.every((r) => RATINGS.includes(r)));
      return { ratings, level: near(args.level, block.level), tasks: readTasks(args.tasks, kinds) };
    }, signal);
    done.push({ ...block, ratings: found.ratings });
    block = { level: found.level, tasks: found.tasks, before: block.before + block.tasks.length };
  }

  async function finish(signal) {
    const levels = neighbours(block.level);
    const data = { bisher: [...done, block].map(sent), erlaubte_stufen: levels, karten: cards.slice(-MAX_CARDS).map((c) => c.pt) };
    result = await request(RESULT, data, resultTool(levels), (args) => {
      need(SURE.includes(args.sure));
      const points = (values) => list(values).slice(0, MAX_POINTS).map((v) => line(v, 150));
      return {
        level: near(args.level, block.level),
        sure: args.sure === 'sicher',
        reason: text(args.reason, 400),
        strengths: points(args.strengths),
        gaps: points(args.gaps),
        weeks: readWeeks(args.weeks, cards),
      };
    }, signal);
  }

  return {
    get tasks() { return block && !block.given ? block.tasks : []; }, // offene Aufgaben
    get level() { return block?.level; },
    get before() { return done.reduce((sum, b) => sum + b.tasks.length, 0); }, // Aufgaben vor diesem Block
    get blocks() { return done.length + (block?.given ? 1 : 0); }, // beantwortete Bloecke
    get result() { return result; },
    // answers: je Aufgabe { text, unknown }. Leer zaehlt wie "Weiss ich nicht".
    answer(answers) {
      if (!block || block.given || answers.length !== block.tasks.length) throw new Error('Zu diesen Antworten gibt es keine Aufgaben');
      block.given = answers.map(({ text: value = '', unknown }) => {
        const answer = value.trim().slice(0, MAX_ANSWER);
        return unknown || !answer ? { weiss_nicht: true } : { antwort: answer };
      });
    },
    async step(signal) {
      if (result || (block && !block.given)) return;
      if (!block) await first(signal);
      else if (done.length < BLOCKS.length - 1) await next(signal);
      else await finish(signal);
    },
  };
}
