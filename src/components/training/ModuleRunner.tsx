// One training module, step by step: instruction, practice on the real
// screens over made-up records, questions, and a scored demonstration.
//
// A step moves on only when it is passed. Pause keeps the place; nothing is
// ever marked passed because time went by or a page was read.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CircleAlert, LifeBuoy, Pause, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StaffTouchpoints } from '@/components/StaffTouchpoints';
import { CaseManagerCalendar } from '@/components/CaseManagerCalendar';
import { BillingWorkspace } from '@/components/billing/BillingWorkspace';
import { cn } from '@/lib/utils';
import { SCENARIOS } from '@/lib/practice/scenarios';
import { onSandboxChange, sandboxTables, startSandbox, stopSandbox, TRAINING_MARK, type Trainee } from '@/lib/practice/sandbox';
import {
  scoreExercise,
  type Check,
  type Exercise,
  type Question,
  type Screen,
  type TrainingModule,
} from '@/lib/training/modules';
import { saveProgress, type ModuleProgress } from '@/lib/training/progress';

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
      <div role="alert" className="flex min-h-[40vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <CircleAlert className="h-8 w-8 text-destructive" aria-hidden />
        <p className="font-semibold">This practice screen did not load.</p>
        <p className="text-sm text-muted-foreground">Your place is saved. Nothing has been marked complete.</p>
        <div className="flex gap-2">
          <Button
            onClick={() => {
              this.setState({ failed: false });
              this.props.onRetry();
            }}
          >
            <RotateCcw className="mr-1.5 h-4 w-4" /> Retry
          </Button>
          <Button variant="outline" onClick={contactSupport}>
            <LifeBuoy className="mr-1.5 h-4 w-4" /> Contact support
          </Button>
        </div>
      </div>
    );
  }
}

const PracticeScreen: React.FC<{ screen: Screen }> = ({ screen }) => {
  const noClient = () => {};
  if (screen === 'touchpoints') return <StaffTouchpoints onOpenClient={noClient} />;
  if (screen === 'calendar') return <CaseManagerCalendar onOpenClient={noClient} />;
  return <BillingWorkspace />;
};

interface Props {
  module: TrainingModule;
  trainee: Trainee;
  progress: ModuleProgress | null;
  onExit: (progress: ModuleProgress) => void;
}

export const ModuleRunner: React.FC<Props> = ({ module, trainee, progress, onExit }) => {
  // A replay of a passed module starts at the beginning.
  const [index, setIndex] = useState(() => (progress?.passed_at ? 0 : Math.min(progress?.current_step ?? 0, module.steps.length - 1)));
  const [attempts, setAttempts] = useState(progress?.attempts ?? 0);
  const [lastScore, setLastScore] = useState<number | null>(progress?.last_score ?? null);
  const [generation, setGeneration] = useState(0);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ passed: boolean; score: number; failed: Check[] } | null>(null);
  const [answer, setAnswer] = useState<number | null>(null);
  const [answerWrong, setAnswerWrong] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const step = module.steps[index];
  const exercise = step.kind === 'practice' || step.kind === 'demonstration' ? (step as Exercise) : null;

  const row = useCallback(
    (over: Partial<ModuleProgress> = {}): ModuleProgress => ({
      user_id: trainee.userId,
      module_id: module.id,
      version: module.version,
      current_step: index,
      attempts,
      passed_at: progress?.passed_at ?? null,
      last_score: lastScore,
      updated_at: new Date().toISOString(),
      ...over,
    }),
    [trainee.userId, module.id, module.version, index, attempts, progress?.passed_at, lastScore],
  );

  const persist = useCallback(
    async (r: ModuleProgress) => {
      try {
        await saveProgress(r);
        setSaveError(null);
        return true;
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [],
  );

  // A fresh copy of the made-up records for every exercise and every retry.
  const reseed = useCallback(() => {
    const make = SCENARIOS[module.id];
    if (make) startSandbox(trainee, make(trainee));
    setMarks({});
    setResult(null);
    setGeneration((g) => g + 1);
  }, [module.id, trainee]);

  useEffect(() => {
    if (exercise) reseed();
    else stopSandbox();
    setAnswer(null);
    setAnswerWrong(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  useEffect(() => () => stopSandbox(), []);
  // Redraw when the made-up records change, so exercise buttons stay current.
  const [, redraw] = useState(0);
  useEffect(() => onSandboxChange(() => redraw((n) => n + 1)), []);
  // Practice-only buttons on the screens themselves (such as the claim
  // window's "I submitted it in Availity") record their mark here, unless the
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

  const goTo = async (next: number) => {
    await persist(row({ current_step: next }));
    setIndex(next);
    window.scrollTo({ top: 0 });
  };

  const finish = async () => {
    // A replay keeps the date it was first passed.
    const done = row({ current_step: module.steps.length - 1, passed_at: progress?.passed_at ?? new Date().toISOString() });
    if (await persist(done)) {
      stopSandbox();
      onExit(done);
    }
  };

  const next = () => (index === module.steps.length - 1 ? finish() : goTo(index + 1));

  const check = async () => {
    if (!exercise) return;
    const db = sandboxTables();
    if (!db) return;
    const r = scoreExercise(exercise, { db, traineeProfileId: trainee.profileId, marks });
    // Nothing saved yet: say that alone, not every check that follows from it.
    const missing = r.failed.find((f) => f.id === 'saved');
    if (missing) r.failed = [missing];
    const tries = attempts + 1;
    setAttempts(tries);
    if (exercise.kind === 'demonstration') setLastScore(r.score);
    setResult(r);
    await persist(row({ attempts: tries, last_score: exercise.kind === 'demonstration' ? r.score : lastScore }));
  };

  const pause = async () => {
    const r = row();
    await persist(r);
    stopSandbox();
    onExit(r);
  };

  const position = useMemo(() => `Step ${index + 1} of ${module.steps.length}`, [index, module.steps.length]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 flex flex-wrap items-center gap-3 border-b bg-card px-4 py-3 md:px-6">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">{position}</p>
          <h1 className="truncate text-lg font-semibold">{module.title}</h1>
        </div>
        <Badge variant="secondary" className="bg-amber-100 text-amber-900">Practice: made-up records only</Badge>
        <Button variant="outline" size="sm" onClick={contactSupport}>
          <LifeBuoy className="mr-1.5 h-4 w-4" /> Contact support
        </Button>
        <Button variant="outline" size="sm" onClick={pause}>
          <Pause className="mr-1.5 h-4 w-4" /> Pause
        </Button>
      </header>

      {saveError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900 md:px-6">
          Your progress could not be saved. {saveError}
          <Button size="sm" variant="outline" onClick={() => void persist(row())}>Retry</Button>
          <Button size="sm" variant="outline" onClick={contactSupport}>Contact support</Button>
        </div>
      )}

      {step.kind === 'instruction' && (
        <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 p-4 md:p-8">
          <h2 className="text-2xl font-semibold">{step.title}</h2>
          <ul className="space-y-3 text-[15px]">
            {step.points.map((p) => (
              <li key={p} className="flex gap-2">
                <span aria-hidden className="text-muted-foreground">•</span>
                <span>{p}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between pt-2">
            <Button variant="outline" disabled={index === 0} onClick={() => void goTo(index - 1)}>Back</Button>
            <Button onClick={() => void next()}>Next</Button>
          </div>
        </main>
      )}

      {step.kind === 'question' && (
        <QuestionStep
          q={step}
          answer={answer}
          wrong={answerWrong}
          onAnswer={(i) => {
            setAnswer(i);
            setAnswerWrong(false);
          }}
          onCheck={() => {
            if (answer === step.correct) void next();
            else setAnswerWrong(true);
          }}
        />
      )}

      {exercise && (
        <div className="flex flex-1 flex-col lg:flex-row">
          <aside
            aria-label="Exercise"
            className="order-first space-y-4 border-b bg-muted/30 p-4 lg:order-last lg:sticky lg:top-[61px] lg:h-[calc(100vh-61px)] lg:w-[360px] lg:shrink-0 lg:overflow-y-auto lg:border-b-0 lg:border-l"
          >
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {exercise.kind === 'practice' ? 'Practice' : 'Demonstration, scored'}
              </p>
              <h2 className="text-lg font-semibold">{exercise.title}</h2>
            </div>
            <p className="text-[15px] font-medium">{exercise.task}</p>
            {exercise.hints.length > 0 && (
              <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                {exercise.hints.map((h) => <li key={h}>{h}</li>)}
              </ol>
            )}
            {exercise.marks?.map((m) => (
              <Button
                key={m.id}
                variant="outline"
                className="w-full justify-start border-2 border-dashed border-violet-500 bg-violet-50 text-violet-900 hover:bg-violet-100"
                disabled={!!marks[m.id] || (!!m.until && !!sandboxTables() && m.until(sandboxTables()!))}
                onClick={() => setMarks((x) => ({ ...x, [m.id]: new Date().toISOString() }))}
              >
                {marks[m.id] ? (
                  <CheckCircle2 className="mr-1.5 h-4 w-4 text-emerald-600" />
                ) : (
                  <span className="mr-2 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                    Training only
                  </span>
                )}
                {m.label}
              </Button>
            ))}

            {result && (
              <div
                role="status"
                className={cn('space-y-2 rounded-lg border p-3 text-sm', result.passed ? 'border-emerald-300 bg-emerald-50' : 'border-red-300 bg-red-50')}
              >
                <p className="font-semibold">
                  {result.passed ? 'Passed' : 'Not passed yet'}
                  {exercise.kind === 'demonstration' && ` · Score ${Math.round(result.score * 100)}%`}
                </p>
                {result.failed.length > 0 && (
                  <>
                    <p>What to improve:</p>
                    <ul className="list-disc space-y-1 pl-5">
                      {result.failed.map((f) => <li key={f.id}>{f.improve}</li>)}
                    </ul>
                  </>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {result?.passed ? (
                <Button onClick={() => void next()}>{index === module.steps.length - 1 ? 'Finish module' : 'Next'}</Button>
              ) : (
                <Button onClick={() => void check()}>Check my work</Button>
              )}
              <Button variant="outline" onClick={reseed}>
                <RotateCcw className="mr-1.5 h-4 w-4" /> Start this exercise again
              </Button>
            </div>
          </aside>

          <section aria-label="Practice screen" className="min-w-0 flex-1">
            <PracticeBoundary key={generation} onRetry={reseed}>
              <PracticeScreen key={generation} screen={exercise.screen} />
            </PracticeBoundary>
          </section>
        </div>
      )}
    </div>
  );
};

const QuestionStep: React.FC<{
  q: Question;
  answer: number | null;
  wrong: boolean;
  onAnswer: (i: number) => void;
  onCheck: () => void;
}> = ({ q, answer, wrong, onAnswer, onCheck }) => (
  <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 p-4 md:p-8">
    <fieldset className="space-y-3">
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
    {wrong && (
      <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
        Not quite. {q.explain} Choose again.
      </p>
    )}
    <Button disabled={answer === null} onClick={onCheck}>Check answer</Button>
  </main>
);
