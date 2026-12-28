// Oberflaeche zu "Mit Ana reden". Regeln und Auswertung stehen in talk.js, die Verbindung in voice.js. Wird erst bei Bedarf geladen.
import { callCoach, needSignIn } from './coach.js';
import { commands } from './commands.js';
import { button, cardOffer, date, h } from './dom.js';
import { newCards } from './learn.js';
import { createTranscript, pickWords, talkSetup } from './talk.js';
import { openTalk } from './voice.js';

const NAMES = { ana: 'Ana', ich: 'Du' };
const money = (usd) => usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const correctionNode = ({ said, right, why }) => h('li', {},
  h('p', { class: 'said', lang: 'pt-BR' }, said),
  h('p', { class: 'right', lang: 'pt-BR' }, right),
  why ? h('p', { class: 'muted' }, why) : null);
const lineNode = ({ who, text }) => h('p', {}, h('strong', {}, `${NAMES[who]}: `), text);

const correctionPanel = (corrections) => (corrections.length
  ? [h('h3', {}, 'Verbesserungen'), h('ul', { class: 'corrections' }, corrections.map(correctionNode))] : []);
const transcriptNode = (lines) => h('details', { class: 'transcript' }, h('summary', {}, 'Mitschrift'), lines.map(lineNode));

// getState, run wie in app.js. review(talk): Auswertung aus tutor-view.js. order: siehe cardOffer.
// home(): zur Startseite. busy(ja): darf der Assistent die Ansicht wechseln?
// Liefert { node, leave }. leave beendet ein laufendes Gespraech, die Mitschrift wird trotzdem gespeichert.
export function talkView({ getState, run, review, order, home, busy }) {
  const node = h('div', { class: 'talk' });
  const abort = new AbortController();
  const { signal } = abort;
  let talking = null; // das laufende Gespraech
  const draw = (...nodes) => {
    if (signal.aborted) return;
    node.replaceChildren(...nodes.flat().filter(Boolean));
    window.scrollTo(0, 0);
  };
  const back = () => h('div', { class: 'bar' }, button('Zurück', home, 'link'));
  const warn = (e) => e.preventDefault(); // Der Browser fragt nach, bevor ein laufendes Gespraech verloren geht.

  async function load(notice = '') {
    if (signal.aborted) return;
    busy(true);
    draw(back(), h('p', { class: 'muted center', role: 'status' }, 'Ana wird gefragt…'));
    let status;
    try {
      await needSignIn(signal);
      status = await callCoach('ana-status', {}, signal);
    } catch (error) {
      if (signal.aborted) return;
      busy(false);
      return draw(back(), h('section', { class: 'panel' },
        h('h2', {}, 'Mit Ana reden'),
        h('p', { class: 'problem', role: 'alert' }, error.message),
        h('div', { class: 'row' }, button('Nochmal versuchen', () => load(), 'primary'))), earlier());
    }
    if (signal.aborted) return;
    busy(false);
    intro(status, notice);
  }

  function intro({ voice, face, left, usd, limit }, notice) {
    const words = pickWords(getState(), Date.now());
    const reason = !voice ? 'Für Anas Stimme fehlt der Zugangsschlüssel. Wie das geht, steht in der README.'
      : !left ? 'Für diesen Monat sind die Gespräche aufgebraucht. Im nächsten Monat geht es weiter.' : '';
    draw(back(), h('section', { class: 'panel' },
      h('h2', {}, 'Mit Ana reden'),
      notice ? h('p', { class: 'problem', role: 'alert' }, notice) : null,
      h('p', {}, `Ana ist eine KI-Lehrerin aus Brasilien. Ihr redet höchstens ${limit.minutes} Minuten. Kommst du nicht weiter, sag es auf Deutsch.`),
      words.length ? [h('p', { class: 'muted' }, 'Diese Wörter übt sie mit dir:'),
        h('ul', { class: 'words' }, words.map((w) => h('li', {}, h('strong', { lang: 'pt-BR' }, w.pt), ` - ${w.de}`)))] : null,
      reason ? h('p', { class: 'problem' }, reason)
        : h('div', { class: 'row' }, button('Gespräch starten', () => begin(words), 'primary')),
      voice && !face ? h('p', { class: 'muted' }, 'Ohne den Schlüssel von Simli ist Ana nur zu hören.') : null,
      h('p', { class: 'muted' }, `Diesen Monat noch ${left} ${left === 1 ? 'Gespräch' : 'Gespräche'}. Verbraucht: etwa ${money(usd)} von ${money(limit.usd)} USD.`),
      h('p', { class: 'muted' }, 'Am besten mit Kopfhörern. An Google gehen deine Stimme, diese Wörter mit deinen falschen Eingaben, dein Profil (Niveau, wofür und warum du lernst, Lernwoche) und bis zu sechs Notizen der Lernakte, ohne "Sonstiges". Anas Stimme geht an Simli, für das Gesicht. Zur Auswertung gehen danach die Mitschrift, deine Karten, die Lernakte und dein Profil an OpenAI. Gespeichert wird nur der Text, auf deinem PC.')),
    earlier());
  }

  function begin(words) {
    busy(true);
    const started = Date.now();
    const id = crypto.randomUUID();
    let ended = false;
    const transcript = createTranscript();
    const video = h('video', { autoplay: true, playsInline: true, hidden: true });
    const audio = h('audio', { autoplay: true });
    const initial = h('div', { class: 'initial', 'aria-hidden': 'true' }, 'A');
    const status = h('p', { class: 'muted center', role: 'status' });
    const corrections = h('ul', { class: 'corrections', 'aria-live': 'polite' });
    const log = h('div', { class: 'talk-log' });
    let shown = [];
    const end = button('Gespräch beenden', () => talking?.stop());

    draw(h('div', { class: 'ana' }, video, audio, initial), status, h('div', { class: 'row center' }, end), corrections, log);
    addEventListener('beforeunload', warn);
    talking = openTalk({
      video, audio,
      setup: talkSetup(getState(), words, started),
      async start() {
        const access = await callCoach('ana-start');
        if (ended) unused(access); // inzwischen beendet
        return access;
      },
      on: {
        status: (text) => { status.textContent = text; },
        face: (visible) => { video.hidden = !visible; initial.hidden = visible; },
        said(who, text) {
          transcript.add(who, text);
          // Nur die Zeilen, die sich geaendert haben.
          shown = transcript.lines.map((line, i) => (shown[i]?.text === line.text ? shown[i] : { text: line.text, el: lineNode(line) }));
          log.replaceChildren(...shown.map((s) => s.el).slice(-6));
        },
        turnOver() {
          transcript.turnOver();
          // Schon unterwegs speichern: Stuerzt der Browser ab, ist die Mitschrift da.
          if (spoken(transcript)) run('saveTalk', record(id, transcript, words, started)).catch(console.warn);
        },
        corrected(args) {
          const correction = transcript.correct(args);
          if (correction) corrections.replaceChildren(correctionNode(correction)); // nur die letzte, alle stehen am Ende
        },
        over: (result) => {
          ended = true;
          finish(result, id, transcript, words, started);
        },
      },
    });
  }

  const unused = ({ id }) => callCoach('ana-finish', { id, unused: true }).catch(console.warn);
  const spoken = ({ lines, corrections }) => corrections.length > 0 || lines.some((line) => line.who === 'ich');
  const record = (id, transcript, words, started) => (
    { id, seconds: Math.round((Date.now() - started) / 1000), ...transcript.result(), cardIds: words.map((w) => w.id) });

  async function finish({ access, ready, usage, problem }, id, transcript, words, started) {
    talking = null;
    removeEventListener('beforeunload', warn);
    // Ohne Meldung bleibt der vorgemerkte Betrag stehen. Das ist zu viel, aber nie zu wenig.
    if (access && !ready) unused(access);
    else if (access && usage.audioOut) callCoach('ana-finish', { id: access.id, usage }).catch(console.warn);
    if (!spoken(transcript)) return load(problem || 'Ana hat nichts von dir gehört. Prüfe dein Mikrofon.');
    const talk = record(id, transcript, words, started);
    const { lines, corrections } = talk;
    let saved = null;
    try {
      saved = await run('saveTalk', talk);
    } catch (error) {
      problem = `${problem} Die Mitschrift ist nicht gespeichert: ${error.message}`.trim();
    }
    // Auch wenn der Nutzer die Seite schon verlassen hat: Die Lernakte bekommt die Auswertung.
    const reviewed = saved && review(structuredClone(saved));
    if (signal.aborted) return;
    busy(false);
    draw(back(), h('section', { class: 'panel' },
      h('h2', {}, 'Gespräch mit Ana'),
      problem ? h('p', { class: 'problem', role: 'alert' }, problem) : null,
      reviewed,
      correctionPanel(corrections),
      transcriptNode(lines),
      h('div', { class: 'row' }, button('Noch ein Gespräch', () => load(), 'primary'), button('Zur Übersicht', home))));
  }

  // Fruehere Gespraeche, neueste zuerst.
  function earlier() {
    const section = h('section', { class: 'panel record' });
    const redraw = () => {
      const talks = commands.getTalks.run(getState(), { limit: Infinity });
      section.hidden = !talks.length;
      section.replaceChildren(h('h2', {}, 'Frühere Gespräche'), ...talks.map(item));
    };
    const item = (talk) => {
      const problem = h('p', { class: 'problem', role: 'alert' });
      const cards = newCards(talk.cards ?? [], getState().cards);
      const evaluation = talk.summary
        ? [h('p', {}, talk.summary), ...(cards.length ? [h('p', { class: 'muted' }, 'Neue Karten daraus:'), ...cardOffer(cards, order, talk.group)] : [])]
        : [button('Auswerten', (e) => e.target.replaceWith(review(structuredClone(talk))))];
      return h('details', { class: 'earlier' },
        h('summary', {}, `${date(talk.t)}, ${Math.max(1, Math.round(talk.seconds / 60))} Min.`),
        evaluation, correctionPanel(talk.corrections), transcriptNode(talk.lines),
        h('div', { class: 'row' }, button('Löschen', async () => {
          if (!confirm('Dieses Gespräch mit Mitschrift und Auswertung löschen? Einträge in der Lernakte bleiben.')) return;
          try {
            await run('removeTalk', { id: talk.id });
            redraw();
          } catch (error) {
            problem.textContent = `Das ging nicht: ${error.message}`;
          }
        }, 'link')), problem);
    };
    redraw();
    return section;
  }

  load();
  return {
    node,
    leave: () => {
      abort.abort();
      talking?.stop();
    },
  };
}
