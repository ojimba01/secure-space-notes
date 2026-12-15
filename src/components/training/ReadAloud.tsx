// Read aloud: the browser's own text-to-speech reads what is on screen.
// Nothing leaves the device. Every word read aloud is also on screen, and
// answers are always given with buttons, so audio is never needed.
//
// Chrome drops speech in three known ways, each handled here:
//   * speak() straight after cancel() can be swallowed, so speech starts on
//     the next tick;
//   * a long utterance stops after about 15 seconds, so the text is read one
//     sentence at a time;
//   * the voice list loads late, so a voice is picked when speech starts.
import React, { useEffect, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

/** Sentences short enough for Chrome to finish. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?:])\s+/)
    .flatMap((s) => (s.length > 200 ? s.split(/(?<=[,;])\s+/) : [s]))
    .map((s) => s.trim())
    .filter(Boolean);
}

function englishVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang === 'en-US' && v.default) ?? voices.find((v) => v.lang === 'en-US') ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
}

let current = 0;

export const ReadAloud: React.FC<{ text: string }> = ({ text }) => {
  const [speaking, setSpeaking] = useState(false);
  const [failed, setFailed] = useState(false);

  // Stop when the step changes or the screen closes.
  useEffect(() => () => {
    if (canSpeak()) window.speechSynthesis.cancel();
  }, [text]);

  if (!canSpeak()) return null;

  const stop = () => {
    current += 1;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  };

  const start = () => {
    const run = ++current;
    const synth = window.speechSynthesis;
    synth.cancel();
    setFailed(false);
    setSpeaking(true);
    const parts = sentences(text);
    let started = false;
    window.setTimeout(() => {
      if (run !== current) return;
      const voice = englishVoice();
      parts.forEach((part, i) => {
        const u = new SpeechSynthesisUtterance(part);
        u.lang = 'en-US';
        if (voice) u.voice = voice;
        u.onstart = () => {
          started = true;
        };
        u.onerror = (e) => {
          if (run !== current || e.error === 'interrupted' || e.error === 'canceled') return;
          setSpeaking(false);
          setFailed(true);
        };
        if (i === parts.length - 1) u.onend = () => run === current && setSpeaking(false);
        synth.speak(u);
      });
      synth.resume();
      // No sound after 4 seconds: say so instead of leaving a silent button.
      window.setTimeout(() => {
        if (run === current && !started) {
          stop();
          setFailed(true);
        }
      }, 4000);
    }, 60);
  };

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button variant="outline" size="sm" onClick={speaking ? stop : start} aria-pressed={speaking}>
        {speaking ? <Square className="mr-1.5 h-4 w-4" aria-hidden /> : <Volume2 className="mr-1.5 h-4 w-4" aria-hidden />}
        {speaking ? 'Stop reading' : 'Read aloud'}
      </Button>
      {failed && (
        <span role="status" className="text-xs text-red-700">
          Read aloud did not start. Check that your sound is on.
        </span>
      )}
    </span>
  );
};
