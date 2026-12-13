// Reads a walkthrough step aloud with the browser's own voice. Nothing is sent
// anywhere: the browser speaks the words itself.

/** Clear, natural English voices, best first, by the names browsers give them. */
const PREFERRED = [
  'Microsoft Aria Online (Natural)',
  'Microsoft Jenny Online (Natural)',
  'Google US English',
  'Samantha',
  'Microsoft Zira',
];

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  for (const name of PREFERRED) {
    const v = voices.find((x) => x.name.startsWith(name));
    if (v) return v;
  }
  return voices.find((v) => v.lang === 'en-US') ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** The words to say: screen names lose their [[brackets]]. */
export const spoken = (text: string) => text.replace(/\[\[(.+?)\]\]/g, '$1');

export function speak(text: string): void {
  if (!canSpeak()) return;
  text = spoken(text);
  const synth = window.speechSynthesis;
  synth.cancel();
  const say = () => {
    const u = new SpeechSynthesisUtterance(text);
    const voice = pickVoice();
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? 'en-US';
    u.rate = 0.95;
    synth.speak(u);
  };
  // Some browsers list their voices only after a moment.
  if (synth.getVoices().length) say();
  else {
    let done = false;
    const ready = () => {
      if (done) return;
      done = true;
      synth.removeEventListener('voiceschanged', ready);
      say();
    };
    synth.addEventListener('voiceschanged', ready);
    window.setTimeout(ready, 600);
  }
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}
