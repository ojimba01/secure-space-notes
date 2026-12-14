// Prototype: the intake call assistant beside the Client Intake.
// Kept apart: the verbatim transcript (SSNs removed), the suggested summary,
// and the answers staff approve. On a wide screen they sit in three columns;
// on a phone, Answers, Transcript and Summary are tabs, and every answer card
// carries its own question and answer lines so staff never leave the card to
// see the evidence. Nothing here saves or submits.
import React, { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { REPORTED_REMOVED, redactTranscript, removeReportedLines } from '@/lib/intakeCallAssistant/redact';
import {
  LOW_CONFIDENCE,
  approvedAnswers,
  consentStatus,
  decisionStands,
  displayValue,
  shortLabel,
  suggestAnswers,
  suggestedSummary,
} from '@/lib/intakeCallAssistant/suggest';
import type { CheckSource, ConsentStatus, Decision, Suggestion, Transcript, TranscriptLine } from '@/lib/intakeCallAssistant/types';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const CONSENT_PROBLEM: Record<Exclude<ConsentStatus, 'logged'>, string> = {
  not_logged: 'No consent logged',
  declined: 'Consent declined',
  logged_late: 'Consent logged after recording started',
  withdrawn: 'Member withdrew consent on recording',
};

const CHECKS: { value: CheckSource; label: string }[] = [
  { value: 'audio', label: 'Audio' },
  { value: 'document', label: 'Document' },
  { value: 'member', label: 'Member' },
];

type Tab = 'answers' | 'transcript' | 'summary';

interface Props {
  transcript: Transcript;
  /** What the Client Intake already holds. */
  current: Record<string, string>;
}

export const IntakeCallAssistant: React.FC<Props> = ({ transcript, current }) => {
  // Lines staff reported because the rules missed an SSN are removed whole.
  const [reported, setReported] = useState<Set<string>>(new Set());
  const afterReports = useMemo(() => removeReportedLines(transcript, reported), [transcript, reported]);
  // Everything on screen reads the redacted copy; the original is never shown.
  const { transcript: safe, redactions: ruleRedactions } = useMemo(() => redactTranscript(afterReports.transcript), [afterReports]);
  const redactions = [...ruleRedactions, ...afterReports.redactions];
  const suggestions = useMemo(() => suggestAnswers(afterReports.transcript, current), [afterReports, current]);
  const summary = useMemo(() => suggestedSummary(suggestions), [suggestions]);
  const byId = useMemo(() => new Map(safe.lines.map((l) => [l.id, l])), [safe]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [focus, setFocus] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>('answers');
  const approved = approvedAnswers(suggestions, decisions);
  const consent = consentStatus(transcript);
  const report = (id: string) => setReported((all) => new Set(all).add(id));
  const actionable = suggestions.filter((s) => s.state === 'fill' || s.state === 'conflict').length;

  const decide = (field: string, d: Decision | null) =>
    setDecisions((all) => {
      const next = { ...all };
      if (d) next[field] = d;
      else delete next[field];
      return next;
    });

  const sections = [...new Set(suggestions.map((s) => s.section))];
  const lit = new Set(focus);
  const showInTranscript = (ids: string[]) => {
    setFocus(ids);
    setTab('transcript');
    requestAnimationFrame(() => document.getElementById(`line-${ids[0]}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };

  const panel = (t: Tab) => cn('min-h-0 w-full flex-col lg:flex', tab === t ? 'flex' : 'hidden');

  return (
    <TooltipProvider>
      <div className="flex h-[100dvh] flex-col bg-background">
        <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 lg:px-6">
          <h1 className="text-lg font-semibold">Intake call assistant</h1>
          {transcript.fictional && <Badge variant="secondary">Fictional call</Badge>}
          {consent === 'logged' && transcript.consent ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <Badge variant="outline" className="border-emerald-600 text-emerald-700">
                    Consent logged {time(transcript.consent.loggedAt)}, before recording
                  </Badge>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                Asked by {transcript.consent.askedBy}. Wording: {transcript.consent.wordingVersion}
              </TooltipContent>
            </Tooltip>
          ) : (
            <Badge variant="destructive">{CONSENT_PROBLEM[consent as Exclude<ConsentStatus, 'logged'>]}</Badge>
          )}
          {redactions.length > 0 && (
            <Badge variant="outline" className="border-amber-600 text-amber-800">
              {redactions.length === 1 ? '1 SSN removed' : `${redactions.length} SSNs removed`} · {redactions.length === 1 ? 'Incident' : 'Incidents'} logged
            </Badge>
          )}
          <span className="ml-auto hidden text-sm text-muted-foreground sm:inline">
            {current.full_name ? `${current.full_name} · ` : ''}Client Intake
          </span>
        </header>

        <nav className="grid grid-cols-3 border-b lg:hidden" aria-label="Views">
          {(['answers', 'transcript', 'summary'] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn('py-2 text-sm font-medium', tab === t ? 'border-b-2 border-primary text-foreground' : 'text-muted-foreground')}
            >
              {t === 'answers' ? `Answers (${Object.keys(approved).length}/${actionable})` : t === 'transcript' ? 'Transcript' : 'Summary'}
            </button>
          ))}
        </nav>

        <div className="flex min-h-0 flex-1 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,1.3fr)] lg:divide-x">
          {/* 1. Verbatim transcript */}
          <section className={panel('transcript')} aria-label="Verbatim transcript">
            <h2 className="hidden border-b px-4 py-2 text-sm font-semibold lg:block">Verbatim transcript</h2>
            <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3 text-sm">
              {safe.lines.map((l) => (
                <li
                  key={l.id}
                  id={`line-${l.id}`}
                  className={cn('group grid grid-cols-[2.75rem_6.75rem_1fr_auto] gap-2 rounded px-2 py-1', lit.has(l.id) && 'bg-amber-100 ring-1 ring-amber-400')}
                >
                  <span className="tabular-nums text-muted-foreground">{clock(l.at)}</span>
                  <Speaker line={l} />
                  <LineText line={l} />
                  {l.text !== REPORTED_REMOVED ? (
                    <button
                      type="button"
                      onClick={() => report(l.id)}
                      className="self-start text-xs text-muted-foreground hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"
                    >
                      Report SSN
                    </button>
                  ) : (
                    <span />
                  )}
                </li>
              ))}
            </ol>
          </section>

          {/* 2. Suggested summary */}
          <section className={panel('summary')} aria-label="Suggested summary">
            <h2 className="hidden border-b px-4 py-2 text-sm font-semibold lg:block">Suggested summary</h2>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
              {summary.map((line) => (
                <button
                  key={line.heading}
                  type="button"
                  onClick={() => showInTranscript(line.lineIds)}
                  className="block w-full rounded p-2 text-left hover:bg-muted"
                >
                  <div className="font-medium">{line.heading}</div>
                  <div className="text-muted-foreground">{line.text}</div>
                </button>
              ))}
            </div>
          </section>

          {/* 3. Form answers for staff approval */}
          <section className={panel('answers')} aria-label="Form answers">
            <h2 className="hidden border-b px-4 py-2 text-sm font-semibold lg:block">Form answers</h2>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {sections.map((section) => (
                <div key={section} className="mb-4">
                  <h3 className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section}</h3>
                  <ul className="space-y-2">
                    {suggestions
                      .filter((s) => s.section === section)
                      .map((s) => (
                        <AnswerRow
                          key={s.field}
                          s={s}
                          lines={[s.evidence.questionLineId, ...s.evidence.answerLineIds]
                            .map((id) => byId.get(id))
                            .filter((l): l is TranscriptLine => !!l)}
                          decision={decisions[s.field]}
                          onDecide={decide}
                          onShow={() => showInTranscript([s.evidence.questionLineId, ...s.evidence.answerLineIds])}
                        />
                      ))}
                  </ul>
                </div>
              ))}
            </div>
            <footer className="flex items-center gap-3 border-t px-4 py-3">
              <span className="text-sm">
                {Object.keys(approved).length} of {actionable} approved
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

const speakerName = (l: TranscriptLine) => `${l.speaker === 'member' ? 'Member' : 'Case manager'}${l.speakerUncertain ? '?' : ''}`;

const Speaker: React.FC<{ line: TranscriptLine }> = ({ line }) => (
  <span className={cn('font-medium', line.speaker === 'member' ? 'text-sky-700' : 'text-slate-600', line.speakerUncertain && 'text-amber-700')}>
    {speakerName(line)}
  </span>
);

const LineText: React.FC<{ line: TranscriptLine }> = ({ line }) => (
  <span>
    {line.text.split(/(\[SSN removed\]|\[Removed: reported by staff\])/).map((part, i) =>
      part === '[SSN removed]' || part === REPORTED_REMOVED ? (
        <span key={i} className="rounded bg-amber-100 px-1 text-amber-900">
          {part === REPORTED_REMOVED ? 'Line removed: SSN reported' : 'SSN removed'}
        </span>
      ) : (
        part
      ),
    )}
    {(line.confidence ?? 1) < LOW_CONFIDENCE && <span className="ml-1 text-xs font-medium text-amber-700">Unclear audio</span>}
  </span>
);

const AnswerRow: React.FC<{
  s: Suggestion;
  lines: TranscriptLine[];
  decision?: Decision;
  onDecide: (field: string, d: Decision | null) => void;
  onShow: () => void;
}> = ({ s, lines, decision, onDecide, onShow }) => {
  const [checked, setChecked] = useState<CheckSource | undefined>(decision?.checkedAgainst);
  const value = displayValue(s.field, s.kind, s.value);
  const current = s.current ? displayValue(s.field, s.kind, s.current) : '';
  const stands = decisionStands(s, decision);
  const canAct = !s.mustVerify || !!checked;
  return (
    <li
      className={cn(
        'rounded-md border p-3 text-sm',
        stands && 'border-emerald-500 bg-emerald-50',
        decision?.kind === 'skipped' && 'opacity-60',
        s.state === 'unclear' && 'border-dashed',
      )}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{shortLabel(s)}</div>
          {s.state === 'fill' && <div className="mt-0.5 text-base">{value}</div>}
          {s.state === 'same' && <div className="mt-0.5 text-muted-foreground">{value} · Already in the form</div>}
          {s.state === 'conflict' && (
            <div className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 [&>span]:whitespace-nowrap">
              <span className="text-muted-foreground">In the form</span>
              <span>{current}</span>
              <span className="text-muted-foreground">On the call</span>
              <span className="font-medium">{value}</span>
            </div>
          )}
          {s.state === 'unclear' && <div className="mt-0.5 text-amber-700">Not clear on the call. {s.reason}</div>}
        </div>
        <div className="flex flex-col items-end gap-1">
          {s.sensitive && <Badge variant="outline">Sensitive</Badge>}
          {s.mustVerify && (s.state === 'fill' || s.state === 'conflict') && (
            <Badge variant="outline" className="border-amber-600 text-amber-800">
              Check: {s.verifyReason}
            </Badge>
          )}
        </div>
      </div>

      {/* The exchange the suggestion came from, on every screen size. */}
      <button type="button" onClick={onShow} className="mt-2 block w-full rounded bg-muted/60 p-2 text-left text-xs hover:bg-muted">
        {lines.map((l) => (
          <div key={l.id} className="grid grid-cols-[2.5rem_1fr] gap-1">
            <span className="tabular-nums text-muted-foreground">{clock(l.at)}</span>
            <span>
              <span className={cn('font-medium', l.speaker === 'member' ? 'text-sky-700' : 'text-slate-600', l.speakerUncertain && 'text-amber-700')}>
                {speakerName(l)}:
              </span>{' '}
              <LineText line={l} />
            </span>
          </div>
        ))}
      </button>

      {(s.state === 'fill' || s.state === 'conflict') && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {decision ? (
            <>
              <span className="text-xs text-muted-foreground">
                {decision.kind === 'skipped' ? 'Skipped' : decision.kind === 'replaced' ? 'Replaced' : 'Accepted'}
                {decision.checkedAgainst && ` · Checked: ${CHECKS.find((c) => c.value === decision.checkedAgainst)?.label}`}
              </span>
              <Button size="sm" variant="ghost" onClick={() => onDecide(s.field, null)}>
                Undo
              </Button>
            </>
          ) : (
            <>
              {s.mustVerify && (
                <div className="flex items-center gap-1" role="group" aria-label="Checked against">
                  <span className="text-xs text-muted-foreground">Checked:</span>
                  {CHECKS.map((c) => (
                    <Button
                      key={c.value}
                      size="sm"
                      variant={checked === c.value ? 'secondary' : 'outline'}
                      aria-pressed={checked === c.value}
                      className={cn('h-7 px-2 text-xs', checked === c.value && 'ring-1 ring-primary')}
                      onClick={() => setChecked(c.value)}
                    >
                      {c.label}
                    </Button>
                  ))}
                </div>
              )}
              <div className="ml-auto flex gap-2">
                {s.state === 'fill' ? (
                  <>
                    <Button size="sm" variant="outline" onClick={() => onDecide(s.field, { kind: 'skipped' })}>
                      Skip
                    </Button>
                    <Button size="sm" disabled={!canAct} onClick={() => onDecide(s.field, { kind: 'accepted', checkedAgainst: checked })}>
                      Accept
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="outline" onClick={() => onDecide(s.field, { kind: 'skipped' })}>
                      Keep form answer
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={!canAct}
                      onClick={() => onDecide(s.field, { kind: 'replaced', checkedAgainst: checked })}
                    >
                      Replace
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </li>
  );
};

export default IntakeCallAssistant;
