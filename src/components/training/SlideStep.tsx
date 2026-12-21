// One lesson, as text with a recording of the same words. Staff may read,
// listen, or both: nothing waits for the audio, and the recording starts only
// when they choose Listen. While it plays, the paragraph being read is marked.
import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Slide } from '@/lib/training/modules';

interface Props {
  slide: Slide;
  number: number;
  total: number;
  /** When each paragraph starts in the recording, in seconds. */
  starts?: number[];
}

export const SlideStep: React.FC<Props> = ({ slide, number, total, starts }) => {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState(false);

  // A new lesson starts quiet, from the beginning.
  useEffect(() => {
    setPlaying(false);
    setTime(0);
    setEnded(false);
    setFailed(false);
  }, [slide.audio]);

  const play = async () => {
    const a = ref.current;
    if (!a) return;
    if (ended) a.currentTime = 0;
    setEnded(false);
    try {
      if (failed) a.load();
      await a.play();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  const startOver = () => {
    if (ref.current) ref.current.currentTime = 0;
    void play();
  };

  const current = playing && starts ? starts.reduce((at, s, i) => (time >= s ? i : at), 0) : -1;

  return (
    <div className="space-y-4">
      <section aria-label={`Lesson ${number} of ${total}`} className="rounded-xl border bg-card p-5 shadow-sm md:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Lesson {number} of {total}</p>
        <h2 className="mt-1 text-2xl font-semibold leading-tight">{slide.title}</h2>
        <div className="mt-4 space-y-3 text-[17px] leading-relaxed">
          {slide.paragraphs.map((p, i) => (
            <p
              key={p}
              data-paragraph={i}
              className={cn('rounded-md border-l-4 px-3 py-1 transition-colors', i === current ? 'border-amber-500 bg-amber-50' : 'border-transparent')}
            >
              {p}
            </p>
          ))}
        </div>
      </section>

      <audio
        ref={ref}
        src={slide.audio}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setEnded(true);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onError={() => setFailed(true)}
      />

      <div className="flex flex-wrap items-center gap-2">
        {playing ? (
          <Button variant="outline" onClick={() => ref.current?.pause()}>
            <Pause className="mr-1.5 h-4 w-4" /> Pause audio
          </Button>
        ) : (
          <Button variant="outline" onClick={() => void play()}>
            <Play className="mr-1.5 h-4 w-4" /> {time > 0 && !ended ? 'Resume audio' : 'Listen'}
          </Button>
        )}
        {time > 0 && (
          <Button variant="outline" onClick={startOver}>
            <RotateCcw className="mr-1.5 h-4 w-4" /> Start over
          </Button>
        )}
        {failed && (
          <p role="status" className="text-sm text-red-800">
            The recording did not play. You can read the lesson above.
          </p>
        )}
      </div>
    </div>
  );
};
