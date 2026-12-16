// One training module, step by step: instruction, practice on the real
// screens or on fictional records, questions, and a scored demonstration.
//
// Every graded step is graded in the database. The browser starts an attempt,
// receives a fictional scenario, and sends back what the person did; the
// server answers passed or not, with what to improve. A step moves on only
// after the server says it passed. Pause keeps the place on the server, so the
// person can resume on any device. Nothing is ever passed because time went
// by or a page was read.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, CircleAlert, LifeBuoy, Pause, RotateCcw } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ReadAloud } from '@/components/training/ReadAloud';
import { PracticeApp } from '@/components/training/PracticeApp';
import { SlideStep } from '@/components/training/SlideStep';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { SCENARIOS } from '@/lib/practice/scenarios';
import { onSandboxChange, sandboxTables, startSandbox, stopSandbox, TRAINING_MARK, type Trainee } from '@/lib/practice/sandbox';
import { fillIn, isGraded, type Exercise, type Instruction, type Question, type Review, type Slide, type TrainingModule } from '@/lib/training/modules';
import { dropHidden, EVIDENCE, fieldShown, getPath, setPath } from '@/lib/training/evidence';
import { savePosition, startExercise, submitExercise, type Attempt, type Grade, type ModuleProgress } from '@/lib/training/progress';

const contactSupport = () => window.dispatchEvent(new Event('open-support'));

/** A practice screen that fails to load offers Retry and Contact support, never a pass. */
class PracticeBoundary extends React.Component<{ onRetry: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    console.error('Training screen failed to load', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <LoadFailed
        message="This practice screen did not load."
        onRetry={() => {
          this.setState({ failed: false });
          this.props.onRetry();
        }}
      />
    );
  }
}

const LoadFailed: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="flex min-h-[40vh] flex-col items-center justify-center gap-3 p-6 text-center">
    <CircleAlert className="h-8 w-8 text-destructive" aria-hidden />
    <p className="font-semibold">{message}</p>
    <p className="text-sm text-slate-600">Your place is saved. Nothing has been marked complete.</p>
    <div className="flex gap-2">
      <Button onClick={onRetry}>
        <RotateCcw className="mr-1.5 h-4 w-4" /> Retry
      </Button>
      <Button variant="outline" onClick={contactSupport}>
        <LifeBuoy className="mr-1.5 h-4 w-4" /> Contact support
      </Button>
    </div>
  </div>
);

/** The module's lessons, open beside any step without leaving it. */
const LessonsSheet: React.FC<{ module: TrainingModule; upTo: number }> = ({ module, upTo }) => {
  // Lessons so far: written lessons, and narrated slides (with what the voice said).
  const lessons = module.steps
    .slice(0, upTo + 1)
    .filter((s): s is Instruction | Slide => s.kind === 'instruction' || s.kind === 'slide')
    .map((l) => ({ title: l.title, points: l.kind === 'slide' ? [l.narration] : l.points }));
  if (lessons.length === 0) return null;
  const text = lessons.map((l) => [l.title, ...l.points].join('. ')).join('. ');
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          <BookOpen className="mr-1.5 h-4 w-4" /> Lessons
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader className="flex-row items-center justify-between gap-3 space-y-0 pr-8">
          <SheetTitle>Lessons</SheetTitle>
          <ReadAloud text={text} />
        </SheetHeader>
        <div className="mt-4 space-y-6">
          {lessons.map((l) => (
            <section key={l.title}>
              <h3 className="font-semibold">{l.title}</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px]">
                {l.points.map((p) => <li key={p}>{p}</li>)}
              </ul>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
};

interface Props {
  module: TrainingModule;
  trainee: Trainee;
  progress: ModuleProgress | null;
  /** Leave the module. The training page reloads progress from the server. */
  onExit: () => void;
}

type Failure = { what: 'start' | 'check' | 'save'; message: string; retry: () => void };

export const ModuleRunner: React.FC<Props> = ({ module, trainee, progress, onExit }) => {
  // A replay of a passed module starts at the beginning.
  const [index, setIndex] = useState(() => (progress?.passed_at ? 0 : Math.min(progress?.current_step ?? 0, module.steps.length - 1)));
  /** The furthest step reached; slides before it were already heard. */
  const [furthest, setFurthest] = useState(() => (progress?.passed_at ? module.steps.length : progress?.current_step ?? 0));
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [grade, setGrade] = useState<Grade | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const step = module.steps[index];
  const exercise = step.kind === 'practice' || step.kind === 'demonstration' ? (step as Exercise) : null;
  const review = step.kind === 'review' ? (step as Review) : null;
  const slide = step.kind === 'slide' ? (step as Slide) : null;
  const slideCount = module.steps.filter((s) => s.kind === 'slide').length;
  const last = index === module.steps.length - 1;

  // A fresh copy of the made-up records for every exercise and every retry.
  const reseed = useCallback(() => {
    const make = SCENARIOS[module.id];
    if (make) startSandbox(trainee, make(trainee));
    setMarks({});
    setGeneration((g) => g + 1);
  }, [module.id, trainee]);

  /** Start a graded attempt on the server; the scenario decides the task. */
  const begin = useCallback(async () => {
    setGrade(null);
    setChoice(null);
    setAnswers({});
    setAttempt(null);
    setFailure(null);
    if (!isGraded(module.steps[index])) return;
    try {
      const a = await startExercise(module.id, index);
      setAttempt(a);
      if (module.steps[index].kind === 'practice' || module.steps[index].kind === 'demonstration') reseed();
    } catch (e) {
      stopSandbox();
      setFailure({ what: 'start', message: e instanceof Error ? e.message : String(e), retry: () => void begin() });
    }
  }, [module, index, reseed]);

  useEffect(() => {
    if (!exercise) stopSandbox();
    void begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  useEffect(() => () => stopSandbox(), []);
  // Redraw when the made-up records change, so exercise buttons stay current.
  const [, redraw] = useState(0);
  useEffect(() => onSandboxChange(() => redraw((n) => n + 1)), []);
  // Training only buttons on the screens themselves (the claim window's
  // "Pretend I submitted it in Availity") record their mark here, unless the
  // step it must come before has already been taken.
  useEffect(() => {
    const onMark = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      const m = exercise?.marks?.find((x) => x.id === id);
      const db = sandboxTables();
      if (!m || (m.until && db && m.until(db))) return;
      setMarks((x) => (x[id] ? x : { ...x, [id]: new Date().toISOString() }));
    };
    window.addEventListener(TRAINING_MARK, onMark);
    return () => window.removeEventListener(TRAINING_MARK, onMark);
  }, [exercise]);

  /** Move to another step, saving the place first. The server never lets it skip an unpassed step. */
  const goTo = async (next: number) => {
    setBusy(true);
    try {
      const kept = await savePosition(module.id, next);
      setFailure(null);
      setIndex(kept);
      setFurthest((f) => Math.max(f, kept));
      window.scrollTo({ top: 0 });
    } catch (e) {
      setFailure({ what: 'save', message: e instanceof Error ? e.message : String(e), retry: () => void goTo(next) });
    } finally {
      setBusy(false);
    }
  };

  const evidence = (): Record<string, unknown> | null => {
    if (step.kind === 'question') return choice === null ? null : { choice };
    if (review) return answers;
    if (exercise) {
      const db = sandboxTables();
      if (!db) return null;
      return EVIDENCE[exercise.evidence]({ db, traineeProfileId: trainee.profileId, marks, scenario: attempt?.scenario ?? {} });
    }
    return null;
  };

  const check = async (sent = evidence()) => {
    if (!attempt || !sent) return;
    setBusy(true);
    try {
      const g = await submitExercise(attempt.attemptId, sent);
      // Nothing saved yet: say that alone, not every check that follows from it.
      const missing = g.missed.find((f) => f.id === 'saved');
      setGrade(missing ? { ...g, missed: [missing] } : g);
      setFailure(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // Retry sends the same work again; if the server already checked it, start again.
      setFailure({ what: 'check', message, retry: () => void (/already checked/.test(message) ? begin() : check(sent)) });
    } finally {
      setBusy(false);
    }
  };

  const tryAgain = () => void begin();

  const pause = async () => {
    try {
      await savePosition(module.id, index);
    } catch {
      // The server already keeps the furthest step reached; leaving is safe.
    }
    stopSandbox();
    onExit();
  };

  const position = useMemo(() => `Step ${index + 1} of ${module.steps.length}`, [index, module.steps.length]);
  const scenario = attempt?.scenario ?? null;
  const reviewContent = review && scenario ? review.content[String((scenario.member ?? scenario.records ?? Object.keys(review.content)[0]) as string)] ?? Object.values(review.content)[0] : review ? Object.values(review.content)[0] : null;

  const result = grade && (
    <div
      role="status"
      className={cn('space-y-2 rounded-lg border p-3 text-sm', grade.passed ? 'border-emerald-300 bg-emerald-50' : 'border-red-300 bg-red-50')}
    >
      <p className="font-semibold">
        {grade.passed ? 'Passed' : 'Not passed yet'}
        {(step.kind === 'demonstration' || step.kind === 'review') && ` · Score ${Math.round(grade.score * 100)}%`}
      </p>
      {grade.missed.length > 0 && (
        <>
          <p>What to improve:</p>
          <ul className="list-disc space-y-1 pl-5">
            {grade.missed.map((f) => <li key={f.id}>{f.improve}</li>)}
          </ul>
        </>
      )}
    </div>
  );

  const actions = (
    <div className="flex flex-wrap gap-2">
      {grade?.passed ? (
        <Button onClick={() => (last ? onExit() : void goTo(index + 1))} disabled={busy}>
          {last ? 'Finish module' : 'Next'}
        </Button>
      ) : grade ? (
        <Button onClick={tryAgain} disabled={busy}>
          <RotateCcw className="mr-1.5 h-4 w-4" /> Try again
        </Button>
      ) : (
        <Button onClick={() => void check()} disabled={busy || !attempt || (step.kind === 'question' && choice === null)}>
          {step.kind === 'question' ? 'Check answer' : 'Check my work'}
        </Button>
      )}
      {exercise && !grade?.passed && (
        <Button variant="outline" onClick={tryAgain} disabled={busy}>
          <RotateCcw className="mr-1.5 h-4 w-4" /> Start this exercise again
        </Button>
      )}
    </div>
  );

  return (
    <div className={cn('flex min-h-screen flex-col bg-background', exercise && 'pt-14 md:pt-0')}>
      <header className={cn('sticky z-40 flex flex-wrap items-center gap-3 border-b bg-card px-4 py-3 md:px-6', exercise ? 'top-14 md:top-0' : 'top-0')}>
        <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
          <p className="text-xs font-medium text-slate-600">{position}</p>
          <h1 className="text-lg font-semibold md:truncate">{module.title}</h1>
        </div>
        {!slide && <Badge variant="secondary" className="bg-amber-100 text-amber-900">Practice: made-up records only</Badge>}
        {step.kind !== 'instruction' && step.kind !== 'slide' && <LessonsSheet module={module} upTo={index} />}
        <Button variant="outline" size="sm" onClick={contactSupport}>
          <LifeBuoy className="mr-1.5 h-4 w-4" /> Contact support
        </Button>
        <Button variant="outline" size="sm" onClick={() => void pause()}>
          <Pause className="mr-1.5 h-4 w-4" /> Pause
        </Button>
      </header>

      {failure && failure.what !== 'start' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900 md:px-6">
          {failure.what === 'check' ? 'Your work could not be checked.' : 'Your progress could not be saved.'} {failure.message}
          <Button size="sm" variant="outline" onClick={failure.retry}>Retry</Button>
          <Button size="sm" variant="outline" onClick={contactSupport}>Contact support</Button>
        </div>
      )}

      {failure?.what === 'start' ? (
        <LoadFailed message="This step did not load." onRetry={failure.retry} />
      ) : (
        <>
          {step.kind === 'instruction' && (
            <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 p-4 pb-24 md:p-8">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <h2 className="text-2xl font-semibold">{step.title}</h2>
                <ReadAloud text={[step.title, ...step.points].join('. ')} />
              </div>
              <ul className="space-y-3 text-[15px]">
                {step.points.map((p) => (
                  <li key={p} className="flex gap-2">
                    <span aria-hidden className="text-slate-600">•</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between pt-2">
                <Button variant="outline" disabled={index === 0 || busy} onClick={() => void goTo(index - 1)}>Back</Button>
                <Button disabled={busy} onClick={() => void goTo(index + 1)}>Next</Button>
              </div>
            </main>
          )}

          {slide && (
            <main className="mx-auto w-full max-w-4xl flex-1 space-y-5 p-4 pb-24 md:p-8">
              <SlideStep
                key={`${index}-${generation}`}
                slide={slide}
                number={module.steps.slice(0, index + 1).filter((s) => s.kind === 'slide').length}
                total={slideCount}
                heard={index < furthest}
                onListened={(secs) => void check({ played_to_end: true, listened_seconds: secs })}
                onLoadError={() => setFailure({ what: 'start', message: 'The narration did not load.', retry: () => { setFailure(null); setGeneration((g) => g + 1); } })}
              />
              {grade && !grade.passed && (
                <>
                  {result}
                  <Button onClick={() => { void begin(); setGeneration((g) => g + 1); }} disabled={busy}>
                    <RotateCcw className="mr-1.5 h-4 w-4" /> Listen again
                  </Button>
                </>
              )}
              <div className="flex justify-between gap-2">
                <Button variant="outline" disabled={index === 0 || busy} onClick={() => void goTo(index - 1)}>Back</Button>
                <Button disabled={busy || !(grade?.passed || index < furthest)} onClick={() => (last ? onExit() : void goTo(index + 1))}>
                  {last ? 'Finish module' : 'Next'}
                </Button>
              </div>
            </main>
          )}

          {step.kind === 'question' && (
            <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 p-4 pb-24 md:p-8">
              <div className="flex justify-end">
                <ReadAloud text={[step.question, ...step.options.map((o, i) => `Answer ${i + 1}: ${o}`)].join('. ')} />
              </div>
              <QuestionStep q={step} answer={choice} locked={!!grade} onAnswer={setChoice} />
              {result}
              <div className="flex flex-wrap items-start justify-between gap-2">
                {actions}
                {index > 0 && <Button variant="outline" disabled={busy} onClick={() => void goTo(index - 1)}>Back</Button>}
              </div>
            </main>
          )}

          {review && reviewContent && (
            <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 p-4 pb-24 md:p-8">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Fictional records</p>
                  <h2 className="text-xl font-semibold">{review.title}</h2>
                  <p className="mt-1 text-[15px] font-medium">{review.task}</p>
                </div>
                <ReadAloud text={[review.task, ...reviewContent.sources.flatMap((s) => [s.title, ...s.lines])].join('. ')} />
              </div>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                {reviewContent.sources.length > 0 && (
                  <div className="space-y-3">
                    {reviewContent.sources.map((s) => (
                      <section key={s.title} className="rounded-lg border bg-muted/30 p-3">
                        <h3 className="text-sm font-semibold">{s.title}</h3>
                        <ul className="mt-2 space-y-1.5 text-sm">
                          {s.lines.map((l) => <li key={l}>{l}</li>)}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
                <div className={cn('space-y-4', reviewContent.sources.length === 0 && 'lg:col-span-2')}>
                  {reviewContent.fields.filter((f) => fieldShown(f, answers)).map((f) => (
                    <div key={f.path} className="space-y-1.5">
                      {f.ask && <p className="pt-2 text-base font-semibold">{f.ask}</p>}
                      <fieldset data-path={f.path} className="space-y-1.5" disabled={!!grade}>
                      <legend className="text-sm font-medium">{f.label}</legend>
                      <div className="flex flex-wrap gap-1.5">
                        {f.options.map((o) => {
                          const current = getPath(answers, f.path);
                          const on = f.multi ? Array.isArray(current) && current.includes(o.id) : current === o.id;
                          return (
                            <button
                              key={o.id}
                              type="button"
                              data-option={o.id}
                              aria-pressed={on}
                              onClick={() =>
                                setAnswers((a) => {
                                  if (!f.multi) return dropHidden(setPath(a, f.path, o.id), reviewContent.fields);
                                  const list = (Array.isArray(getPath(a, f.path)) ? getPath(a, f.path) : []) as string[];
                                  return setPath(a, f.path, on ? list.filter((x) => x !== o.id) : [...list, o.id]);
                                })
                              }
                              className={cn(
                                'rounded-md border px-2.5 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted/60',
                              )}
                            >
                              {o.label}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                    </div>
                  ))}
                </div>
              </div>
              {result}
              {actions}
            </main>
          )}

          {exercise && (
            <div className="flex flex-1 flex-col lg:flex-row">
              <aside
                aria-label="Exercise"
                className="order-first space-y-4 border-b bg-muted/30 p-4 lg:order-last lg:sticky lg:top-[61px] lg:h-[calc(100vh-61px)] lg:w-[360px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-l"
              >
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {exercise.kind === 'practice' ? 'Practice' : 'Demonstration, scored'}
                  </p>
                  <h2 className="text-lg font-semibold">{exercise.title}</h2>
                </div>
                <p className="text-[15px] font-medium">{fillIn(exercise.task, scenario)}</p>
                <ReadAloud text={[fillIn(exercise.task, scenario), ...exercise.hints.map((h) => fillIn(h, scenario))].join('. ')} />
                {exercise.hints.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-sm font-semibold">Guided steps</h3>
                    <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                      {exercise.hints.map((h) => <li key={h}>{fillIn(h, scenario)}</li>)}
                    </ol>
                  </div>
                )}
                {/* The Training only button itself sits in the claim window; this only reports it. */}
                {exercise.marks?.filter((m) => marks[m.id]).map((m) => (
                  <p key={m.id} className="flex items-center gap-1.5 rounded-md border-2 border-dashed border-violet-500 bg-violet-50 px-3 py-2 text-sm text-violet-900">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Training only: {m.label}
                  </p>
                ))}
                {result}
                {actions}
              </aside>

              <section aria-label="Practice screen" className="min-w-0 flex-1 pb-24 lg:pb-0">
                {attempt && (
                  <PracticeBoundary key={generation} onRetry={reseed}>
                    <PracticeApp key={generation} screen={exercise.screen} coach={exercise.kind === 'practice'} />
                  </PracticeBoundary>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
};

const QuestionStep: React.FC<{
  q: Question;
  answer: number | null;
  locked: boolean;
  onAnswer: (i: number) => void;
}> = ({ q, answer, locked, onAnswer }) => (
  <fieldset className="space-y-3" disabled={locked}>
    <legend className="mb-2 text-xl font-semibold">{q.question}</legend>
    {q.options.map((o, i) => (
      <label
        key={o}
        className={cn(
          'flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-[15px] focus-within:ring-2 focus-within:ring-ring',
          answer === i ? 'border-primary bg-accent' : 'hover:bg-muted/50',
        )}
      >
        <input type="radio" name="training-question" className="h-4 w-4" checked={answer === i} onChange={() => onAnswer(i)} />
        {o}
      </label>
    ))}
  </fieldset>
);
