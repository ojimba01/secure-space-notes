// The referral log, outreach attempts and intake checklist for one member on
// the intake list. Admins and the member's case manager can change them.
import React, { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { usDate } from '@/lib/availity';
import {
  METHOD_LABEL,
  OUTCOME_LABEL,
  saveIntakeDetails,
  type IntakeDetailsPatch,
  type IntakeListRow,
} from '@/lib/intakeCalls';

const yesNo = (v: boolean) => (
  <span className={v ? 'font-medium text-success' : 'text-muted-foreground'}>{v ? 'Yes' : 'No'}</span>
);

const Item: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center justify-between gap-3 py-1 text-sm">
    <span className="text-muted-foreground">{label}</span>
    <span className="text-right">{children}</span>
  </div>
);

/** A note box that saves when the person leaves it. */
const NoteBox: React.FC<{ value: string | null; onSave: (v: string | null) => void; label: string }> = ({
  value,
  onSave,
  label,
}) => {
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  return (
    <Textarea
      aria-label={label}
      placeholder="Notes"
      rows={2}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text.trim() !== (value ?? '')) onSave(text.trim() || null);
      }}
      className="mt-1 min-h-[56px] text-sm"
    />
  );
};

export const IntakeDetails: React.FC<{
  row: IntakeListRow;
  staffName: Map<string, string>;
  onSaved: () => void;
}> = ({ row, staffName, onSaved }) => {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const save = async (patch: IntakeDetailsPatch) => {
    setBusy(true);
    try {
      await saveIntakeDetails(row.clientId, patch);
      onSaved();
    } catch (e) {
      toast({ title: 'Could not save', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const hsp = row.forms.find((f) => f.short === 'HSP');
  const hspDone = !!hsp && (hsp.state === 'completed' || hsp.state === 'reviewed');

  const check = (key: keyof IntakeDetailsPatch, label: string, value: boolean) => (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Checkbox checked={value} disabled={busy} onCheckedChange={(v) => void save({ [key]: v === true })} />
    </label>
  );

  return (
    <div className="grid gap-4 rounded-lg border bg-muted/20 p-4 lg:grid-cols-3">
      <section>
        <h3 className="mb-1 text-sm font-semibold">Referral</h3>
        <Item label="Date received">
          <Input
            type="date"
            aria-label="Date received"
            value={row.referralDate ?? ''}
            disabled={busy}
            onChange={(e) => void save({ referral_received_date: e.target.value || null })}
            className="h-8 w-40"
          />
        </Item>
        <Item label="Member ID">{row.memberId || '—'}</Item>
        <Item label="DOB">{usDate(row.dateOfBirth) || '—'}</Item>
        <Item label="Insurance">{row.insurance || '—'}</Item>
        <NoteBox label="Referral notes" value={row.referralNotes} onSave={(v) => void save({ referral_notes: v })} />
      </section>

      <section>
        <h3 className="mb-1 text-sm font-semibold">Outreach attempts ({row.attempts.length})</h3>
        {row.attempts.length === 0 ? (
          <p className="py-1 text-sm text-muted-foreground">No attempts yet.</p>
        ) : (
          <ul className="max-h-56 space-y-2 overflow-y-auto">
            {row.attempts.map((a) => (
              <li key={a.id} className="rounded-md border bg-card px-3 py-2 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{OUTCOME_LABEL[a.outcome]}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {format(new Date(a.called_at), 'MM/dd/yyyy h:mm a')}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {METHOD_LABEL[a.method ?? 'phone']}
                  {a.called_by && staffName.get(a.called_by) ? ` · ${staffName.get(a.called_by)}` : ''}
                  {a.next_follow_up ? ` · Follow up ${usDate(a.next_follow_up)}` : ''}
                </div>
                {a.notes && <p className="mt-1 whitespace-pre-wrap text-xs">{a.notes}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-1 text-sm font-semibold">Intake</h3>
        <Item label="Scheduled date">
          <Input
            type="date"
            aria-label="Intake scheduled date"
            value={row.scheduledDate ?? ''}
            disabled={busy}
            onChange={(e) => void save({ intake_scheduled_date: e.target.value || null })}
            className="h-8 w-40"
          />
        </Item>
        <Item label="Intake completed">
          {yesNo(!!row.doneAt)}
          {row.doneAt && <span className="ml-2 tabular-nums text-muted-foreground">{usDate(row.doneAt)}</span>}
        </Item>
        <Item label="HSP completed">{yesNo(hspDone)}</Item>
        {check('intake_docs_uploaded', 'Documents uploaded', row.docsUploaded)}
        {check('intake_hmis_updated', 'HMIS updated', row.hmisUpdated)}
        {check('intake_supervisor_notified', 'Supervisor notified', row.supervisorNotified)}
        <NoteBox label="Intake notes" value={row.intakeNotes} onSave={(v) => void save({ intake_notes: v })} />
      </section>
    </div>
  );
};
