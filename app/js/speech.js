// Aussprache ueber die Sprachausgabe des Geraets.
const synth = window.speechSynthesis;
let voices = synth?.getVoices() ?? [];
synth?.addEventListener('voiceschanged', () => { voices = synth.getVoices(); });

const lang = (voice) => voice.lang.replace('_', '-').toLowerCase();
const portugueseVoice = () =>
  voices.find((v) => lang(v) === 'pt-br') ?? voices.find((v) => lang(v).startsWith('pt'));

// Leerer Text = alles in Ordnung, sonst ein Hinweis fuer den Nutzer.
export function speechProblem() {
  if (!synth) return 'Dieser Browser kann nicht vorlesen.';
  if (voices.length && !portugueseVoice()) return 'Auf diesem Gerät fehlt eine portugiesische Stimme.';
  return '';
}

// Beim Verlassen: nichts mehr vorlesen.
export const hush = () => synth?.cancel();

export function speak(text) {
  if (!synth) return;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text.replaceAll('/', ','));
  utterance.lang = 'pt-BR';
  const voice = portugueseVoice();
  if (voice) utterance.voice = voice;
  utterance.rate = 0.9;
  synth.speak(utterance);
}
