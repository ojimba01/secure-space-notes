// Prototype: the intake call assistant beside the Client Intake.
// Three columns kept apart: the verbatim transcript, the suggested summary,
// and the answers staff approve. Nothing here saves or submits: the approved
// answers would go into the Client Intake as a draft, filling empty boxes only.
import React, { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  approvedAnswers,
  consentGiven,
  displayValue,
  shortLabel,
  suggestAnswers,
  suggestedSummary,
} from '@/lib/intakeCallAssistant/suggest';
import type { Decision, Suggestion, Transcript } from '@/lib/intakeCallAssistant/types';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

interface Props {
  transcript: Transcript;
  /** What the Client Intake already holds. */
  current: Record<string, string>;
}

export const IntakeCallAssistant: React.FC<Props> = ({ transcript, current }) => {
  const suggestions = useMemo(() => suggestAnswers(transcript, current), [transcript, current]);
  const summary = useMemo(() => suggestedSummary(suggestions), [suggestions]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [focus, setFocus] = useState<string[]>([]);
  const approved = approvedAnswers(suggestions, decisions);
  const consentAt = transcript.lines.findIndex((l) => l.id === transcript.consentLineId);
  const consentAnswer = consentAt >= 0 ? transcript.lines.slice(consentAt + 1).find((l) => l.speaker === 'member') : undefined;
  const consented = consentGiven(transcript);

  const decide = (field: string, d: Decision | null) =>
    setDecisions((all) => {
      const next = { ...all };
      if (d) next[field] = d;
      else delete next[field];
      return next;
    });

  const sections = [...new Set(suggestions.map((s) => s.section))];
  const lit = new Set(focus);
  const showEvidence = (s: Suggestion) => {
    setFocus([s.evidence.questionLineId, ...s.evidence.answerLineIds]);
    document.getElementById(`line-${s.evidence.questionLineId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col bg-background">
        <header className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
          <h1 className="text-lg font-semibold">Intake call assistant</h1>
          {transcript.fictional && <Badge variant="secondary">Fictional call</Badge>}
          {consented && consentAnswer ? (
            <Badge variant="outline" className="border-emerald-600 text-emerald-700">
              Member agreed to recording at {clock(consentAnswer.at)}
            </Badge>
          ) : (
            <Badge variant="destructive">No consent to record</Badge>
          )}
          <span className="ml-auto text-sm text-muted-foreground">{current.full_name ? `${current.full_name} · ` : ''}Client Intake</span>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.3fr)] divide-x">
          {/* 1. Verbatim transcript */}
          <section className="flex min-h-0 flex-col" aria-label="Verbatim transcript">
            <h2 className="border-b px-4 py-2 text-sm font-semibold">Verbatim transcript</h2>
            <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3 text-sm">
              {transcript.lines.map((l) => (
                <li
                  key={l.id}
                  id={`line-${l.id}`}
                  className={cn('grid grid-cols-[2.75rem_6.75rem_1fr] gap-2 rounded px-2 py-1', lit.has(l.id) && 'bg-amber-100 ring-1 ring-amber-400')}
                >
                  <span className="tabular-nums text-muted-foreground">{clock(l.at)}</span>
                  <span className={cn('font-medium', l.speaker === 'member' ? 'text-sky-700' : 'text-slate-600')}>
                    {l.speaker === 'member' ? 'Member' : 'Case manager'}
                  </span>
                  <span>{l.text}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* 2. Suggested summary */}
          <section className="flex min-h-0 flex-col" aria-label="Suggested summary">
            <h2 className="border-b px-4 py-2 text-sm font-semibold">Suggested summary</h2>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
              {summary.map((line) => (
                <button
                  key={line.heading}
                  type="button"
                  onClick={() => setFocus(line.lineIds)}
                  className="block w-full rounded p-2 text-left hover:bg-muted"
                >
                  <div className="font-medium">{line.heading}</div>
                  <div className="text-muted-foreground">{line.text}</div>
                </button>
              ))}
            </div>
          </section>

          {/* 3. Form answers for staff approval */}
          <section className="flex min-h-0 flex-col" aria-label="Form answers">
            <h2 className="border-b px-4 py-2 text-sm font-semibold">Form answers</h2>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {sections.map((section) => (
                <div key={section} className="mb-4">
                  <h3 className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section}</h3>
                  <ul className="space-y-2">
                    {suggestions
                      .filter((s) => s.section === section)
                      .map((s) => (
                        <AnswerRow key={s.field} s={s} decision={decisions[s.field]} onDecide={decide} onEvidence={() => showEvidence(s)} />
                      ))}
                  </ul>
                </div>
              ))}
            </div>
            <footer className="flex items-center gap-3 border-t px-4 py-3">
              <span className="text-sm">
                {Object.keys(approved).length} of {suggestions.filter((s) => s.state === 'fill' || s.state === 'conflict').length} approved
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="ml-auto">
                    <Button disabled>Add to Client Intake draft</Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>Prototype: nothing is saved</TooltipContent>
              </Tooltip>
            </footer>
          </section>
        </div>
      </div>
    </TooltipProvider>
  );
};

const AnswerRow: React.FC<{
  s: Suggestion;
  decision?: Decision;
  onDecide: (field: string, d: Decision | null) => void;
  onEvidence: () => void;
}> = ({ s, decision, onDecide, onEvidence }) => {
  const value = displayValue(s.field, s.kind, s.value);
  const current = s.current ? displayValue(s.field, s.kind, s.current) : '';
  return (
    <li
      className={cn(
        'rounded-md border p-3 text-sm',
        decision === 'accepted' || decision === 'replaced' ? 'border-emerald-500 bg-emerald-50' : '',
        decision === 'skipped' && 'opacity-60',
        s.state === 'unclear' && 'border-dashed',
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{shortLabel(s)}</div>
          {s.state === 'fill' && <div className="mt-0.5 text-base">{value}</div>}
          {s.state === 'same' && <div className="mt-0.5 text-muted-foreground">{value} · Already in the form</div>}
          {s.state === 'conflict' && (
            <div className="mt-1 grid grid-cols-[6rem_1fr] gap-x-2">
              <span className="text-muted-foreground">In the form</span>
              <span>{current}</span>
              <span className="text-muted-foreground">On the call</span>
              <span className="font-medium">{value}</span>
            </div>
          )}
          {s.state === 'unclear' && <div className="mt-0.5 text-amber-700">Not clear on the call. {s.reason}</div>}
          <button type="button" onClick={onEvidence} className="mt-1 block text-left text-xs text-sky-700 hover:underline">
            “{s.evidence.quote}”
          </button>
        </div>
        {s.sensitive && <Badge variant="outline">Sensitive</Badge>}
      </div>
      {s.state === 'fill' && (
        <div className="mt-2 flex gap-2">
          {decision ? (
            <Button size="sm" variant="ghost" onClick={() => onDecide(s.field, null)}>
              Undo
            </Button>
          ) : (
            <>
              <Button size="sm" onClick={() => onDecide(s.field, 'accepted')}>
                Accept
              </Button>
              <Button size="sm" variant="outline" onClick={() => onDecide(s.field, 'skipped')}>
                Skip
              </Button>
            </>
          )}
        </div>
      )}
      {s.state === 'conflict' && (
        <div className="mt-2 flex gap-2">
          {decision ? (
            <Button size="sm" variant="ghost" onClick={() => onDecide(s.field, null)}>
              Undo
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={() => onDecide(s.field, 'skipped')}>
                Keep form answer
              </Button>
              <Button size="sm" variant="destructive" onClick={() => onDecide(s.field, 'replaced')}>
                Replace
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
};

export default IntakeCallAssistant;
