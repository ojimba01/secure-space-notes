// One narrated slide. The recording plays through once before Next opens:
// there is no mute, volume, seek or skip control, and the speed is fixed.
// Leaving the tab pauses it. Pause and Replay are allowed.
//
// Only time actually played counts, so jumping the recording forward (for
// example with a media key) does not open Next. The server also checks that
// the slide was open at least as long as its recording.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Slide } from '@/lib/training/modules';

/** The narration in sentences, each with the share of the recording it takes (by length). */
function timedSentences(text: string) {
  const parts = text.split(/(?<=[.?!:])\s+/).filter(Boolean);
  const total = parts.reduce((n, p) => n + p.length, 0) || 1;
  let at = 0;
  return parts.map((p) => {
    const start = at / total;
    at += p.length;
    return { text: p, start, end: at / total };
  });
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

interface Props {
  slide: Slide;
  number: number;
  total: number;
  /** Called once when the narration has played to the end. */
  onListened: (listenedSeconds: number) => void;
  /** Already heard on an earlier visit: Next is open, and replay is optional. */
  heard: boolean;
  /** Called when the recording cannot be loaded. */
  onLoadError: () => void;
}

export const SlideStep: React.FC<Props> = ({ slide, number, total, onListened, heard, onLoadError }) => {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [duration, setDuration] = useState(0);
  const [played, setPlayed] = useState(0);
  const [done, setDone] = useState(false);
  const listened = useRef(0);
  const lastTime = useRef(0);
  const reported = useRef(false);

  const play = useCallback(async () => {
    const a = ref.current;
    if (!a) return;
    a.muted = false;
    a.volume = 1;
    a.playbackRate = 1;
    try {
      await a.play();
      setBlocked(false);
    } catch {
      // The browser wants a tap before sound plays.
      setBlocked(true);
    }
  }, []);

  // A new slide starts from the beginning and plays by itself where the browser allows.
  useEffect(() => {
    listened.current = 0;
    lastTime.current = 0;
    reported.current = false;
    setPlayed(0);
    setDone(false);
    void play();
  }, [slide.audio, play]);

  // Leaving the tab pauses the narration.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden) ref.current?.pause();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  // Media keys and the lock screen cannot seek or skip.
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms?.setActionHandler) return;
    const none = () => {};
    for (const action of ['seekforward', 'seekto', 'nexttrack', 'previoustrack', 'seekbackward'] as MediaSessionAction[]) {
      try {
        ms.setActionHandler(action, none);
      } catch {
        // Not every browser knows every action.
      }
    }
  }, []);

  const onTime = () => {
    const a = ref.current;
    if (!a) return;
    // Keep the recording from being muted, turned down or sped up from outside.
    if (a.muted) a.muted = false;
    if (a.volume < 1) a.volume = 1;
    if (a.playbackRate !== 1) a.playbackRate = 1;
    const step = a.currentTime - lastTime.current;
    if (step > 0 && step < 1.5) listened.current += step;
    lastTime.current = a.currentTime;
    setPlayed(a.currentTime);
  };

  const onEnded = () => {
    setPlaying(false);
    if (reported.current) return;
    // Only an uninterrupted listen counts: a jump forward is not listening.
    if (duration > 0 && listened.current < duration * 0.95) {
      listened.current = 0;
      lastTime.current = 0;
      if (ref.current) ref.current.currentTime = 0;
      setPlayed(0);
      return;
    }
    reported.current = true;
    setDone(true);
    onListened(Math.round(listened.current));
  };

  const replay = () => {
    const a = ref.current;
    if (!a) return;
    a.currentTime = 0;
    lastTime.current = 0;
    if (!reported.current) listened.current = 0;
    void play();
  };

  const left = Math.max(0, duration - played);

  // The transcript follows the voice: the sentence being read is marked and kept in view.
  const sentences = React.useMemo(() => timedSentences(slide.narration), [slide.narration]);
  const share = duration ? played / duration : 0;
  const current = played > 0 && !done ? sentences.findIndex((x) => share < x.end) : -1;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-sentence="${current}"]`);
    if (el && box.current) box.current.scrollTo({ top: Math.max(0, el.offsetTop - 8), behavior: 'smooth' });
  }, [current]);

  return (
    <div className="space-y-4">
      <section aria-label={`Slide ${number} of ${total}`} className="flex min-h-[18rem] flex-col justify-center rounded-xl bg-slate-900 px-6 py-8 text-white shadow-sm md:aspect-video md:min-h-0 md:px-12">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-300">Slide {number} of {total}</p>
        <h2 className="mt-2 text-2xl font-semibold leading-tight md:text-3xl">{slide.title}</h2>
        <ul className="mt-5 space-y-2.5 text-base md:text-lg">
          {slide.points.map((p) => (
            <li key={p} className="flex gap-3">
              <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </section>

      <audio
        ref={ref}
        src={slide.audio}
        preload="auto"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={onTime}
        onVolumeChange={(e) => {
          const a = e.currentTarget;
          if (a.muted) a.muted = false;
          if (a.volume < 1) a.volume = 1;
        }}
        onRateChange={(e) => {
          if (e.currentTarget.playbackRate !== 1) e.currentTarget.playbackRate = 1;
        }}
        onEnded={onEnded}
        onError={onLoadError}
      />

      <div className="flex flex-wrap items-center gap-3">
        {playing ? (
          <Button variant="outline" onClick={() => ref.current?.pause()}>
            <Pause className="mr-1.5 h-4 w-4" /> Pause narration
          </Button>
        ) : (
          <Button onClick={() => void play()} variant={blocked ? 'default' : 'outline'}>
            <Play className="mr-1.5 h-4 w-4" /> {played > 0 && !done ? 'Resume narration' : done || heard ? 'Play again' : 'Play narration'}
          </Button>
        )}
        {played > 0 && !done && (
          <Button variant="outline" onClick={replay}>
            <RotateCcw className="mr-1.5 h-4 w-4" /> Replay slide
          </Button>
        )}
        <div className="min-w-40 flex-1">
          <div
            role="progressbar"
            aria-label="Narration"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(played)}
            className="h-2 overflow-hidden rounded-full bg-slate-200"
          >
            <div className="h-full bg-primary transition-[width] duration-300" style={{ width: duration ? `${Math.min(100, (played / duration) * 100)}%` : '0%' }} />
          </div>
        </div>
        <p className="text-sm tabular-nums text-slate-700" aria-live="off">
          {done || heard ? 'Narration complete' : duration ? `${fmt(left)} left` : ''}
        </p>
      </div>

      <section aria-label="Transcript" className="rounded-lg border bg-card p-3">
        <h3 className="text-sm font-semibold">Transcript</h3>
        <div ref={box} className="relative mt-2 max-h-40 overflow-y-auto pr-1 text-[15px] leading-relaxed">
          {sentences.map((x, i) => (
            <span
              key={i}
              data-sentence={i}
              className={i === current ? 'rounded bg-amber-100 font-medium text-foreground' : current >= 0 && i > current ? 'text-slate-500' : 'text-foreground'}
            >
              {x.text}{' '}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
};
