// Einstufung und Lernplan: feste Regeln ohne DOM und ohne Modell. Gilt auch ohne den Assistenten.
import { day } from './learn.js';

export const LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2'];
// Zur Auswahl bei der eigenen Einschaetzung, in Alltagssprache. A0 heisst dort "Noch nichts".
export const LEVEL_TEXT = {
  A0: 'Ich fange gerade erst an.',
  A1: 'Ich kann grüßen, mich vorstellen und kenne einzelne Wörter.',
  A2: 'Ich kann kurz über Alltägliches reden, etwa Essen, Familie und Wege.',
  B1: 'Ich kann erzählen, was passiert ist, und folge einem Gespräch meistens.',
  B2: 'Ich rede recht flüssig mit, auch über schwierigere Themen.',
};
export const levelName = (level) => (level === 'A0' ? 'Noch nichts' : level);
export const MINUTES = [5, 10, 20, 30];
export const MAX_FREE = 200; // Zeichen je Freitext
export const PLAN_DAYS = 28; // vier Wochen
const ROUND = { 5: 8, 10: 12 }; // groesste Tagesrunde je Minuten

// Die Antworten auf die Fragen, geprueft. why ist Pflicht, who freiwillig.
export function readQuestions({ why, who = '', minutes, self }) {
  const free = (value) => String(value ?? '').trim().slice(0, MAX_FREE);
  if (!free(why)) throw new Error('Bitte schreib kurz, warum du lernst.');
  if (!MINUTES.includes(minutes)) throw new Error('Bitte wähle, wie viele Minuten du am Tag hast.');
  if (!LEVELS.includes(self)) throw new Error('Bitte wähle, was du schon kannst.');
  return { why: free(why), who: free(who), minutes, self };
}

// Ohne Kurztest: nur die eigene Einschaetzung, ohne Lernplan.
export const selfProfile = (answers, now) => (
  { t: now, level: answers.self, by: 'selbst', answers, strengths: [], gaps: [], plan: null });

// result wie in placement.js: { level, sure, reason, strengths, gaps, weeks }
export const testProfile = (answers, { weeks, ...result }, now) => (
  { t: now, by: 'test', answers, ...result, plan: { start: day(now), weeks } });

export const maxRound = (profile, most) => Math.min(most, ROUND[profile?.answers?.minutes] ?? most);

// Tag des Lernplans, der Starttag ist Tag 1. 0: kein Plan. Gerechnet in Kalendertagen, ohne Uhrzeit und Sommerzeit.
export function planDay(profile, now) {
  const start = profile?.plan?.start;
  if (!start) return 0;
  return Math.max(1, (Date.parse(day(now)) - Date.parse(start)) / 864e5 + 1);
}

// Die laufende Woche samt number (1 bis 4) oder null. Ab Tag 29 geht keine Woche mehr mit.
export function currentWeek(profile, now) {
  const today = planDay(profile, now);
  if (!today || today > PLAN_DAYS) return null;
  const index = Math.floor((today - 1) / 7);
  const week = profile.plan.weeks[index];
  return week ? { number: index + 1, ...week } : null;
}

export const planOver = (profile, now) => planDay(profile, now) > PLAN_DAYS;

// Was das Modell ueber den Lerner bekommt, immer als Daten. Ohne Profil undefined, dann fehlt das Feld in der Anfrage.
export function profileData(profile, now) {
  if (!profile) return undefined;
  const week = currentWeek(profile, now);
  return {
    niveau: profile.level,
    warum: profile.answers?.why || undefined,
    fuer_wen: profile.answers?.who || undefined,
    woche: week ? {
      nummer: week.number, titel: week.title, ziel: week.goal, grammatik: week.grammar,
      woerter: week.words.map((w) => `${w.pt} - ${w.de}`),
    } : undefined,
  };
}

// Feste Saetze fuer die Anweisungen. In sie kommt nie etwas, das der Lerner geschrieben hat.
// fallback: der Satz ohne Profil.
export const purpose = (profile, fallback) => (profile ? 'Wofür er lernt, steht in den Daten.' : fallback);
export const profileHint = (profile) => (profile
  ? '\n- "profil" nennt sein Niveau, seinen Lernzweck und die laufende Woche des Lernplans. Richte Schwierigkeit und Auswahl danach.'
  : '');
