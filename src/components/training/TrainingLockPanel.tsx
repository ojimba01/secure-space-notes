// The training lock: whether it is on, who changed it last and why, and for
// superadmins the switch. The database needs a reason for every change, logs
// it, and refuses to switch the lock on until every passing score is approved
// (set_training_lock). Admins see the state and the log; staff see the state.
import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Lock, LockOpen, RotateCcw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { loadLockLog, loadSettings, setLock, type LockChange, type LockSettings } from '@/lib/training/progress';

const when = (iso: string) => format(new Date(iso), 'MMM d, yyyy h:mm a');

export function TrainingLockPanel({ canSwitch }: { canSwitch: boolean }) {
  const [settings, setSettings] = useState<LockSettings | null>(null);
  const [log, setLog] = useState<LockChange[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [s, l] = await Promise.all([loadSettings(), loadLockLog()]);
      setSettings(s);
      setLog(l);
      const ids = [...new Set(l.map((c) => c.changed_by))];
      if (ids.length) {
        const { data } = await supabase.from('profiles').select('user_id, first_name, last_name').in('user_id', ids);
        setNames(Object.fromEntries((data ?? []).map((p) => [p.user_id, `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()])));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const on = !!settings?.lock_enabled;
  const valid = reason.trim().length >= 10;

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await setLock(!on, reason.trim());
      setOpen(false);
      setReason('');
      await load();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-900">
        <span className="mr-auto">Training lock status did not load. {error}</span>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          <RotateCcw className="mr-1.5 h-4 w-4" /> Retry
        </Button>
      </div>
    );
  }
  if (!settings) return <p className="text-sm text-slate-600">Loading…</p>;

  return (
    <section aria-label="Training lock" className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Badge className={on ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-800'}>
          {on ? <Lock className="mr-1 h-3.5 w-3.5" aria-hidden /> : <LockOpen className="mr-1 h-3.5 w-3.5" aria-hidden />}
          Training lock {on ? 'on' : 'off'}
        </Badge>
        <span>Effective {format(new Date(`${String(settings.effective_date).slice(0, 10)}T12:00:00`), 'MMMM d, yyyy')}</span>
        {canSwitch && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setOpen(true)}>
            {on ? 'Turn off lock' : 'Turn on lock'}
          </Button>
        )}
      </div>
      {settings.lock_changed_at && (
        <p>
          Last changed {when(settings.lock_changed_at)}
          {settings.lock_changed_by && names[settings.lock_changed_by] ? ` by ${names[settings.lock_changed_by]}` : ''}
          {settings.lock_reason ? `. Reason: ${settings.lock_reason}` : ''}
        </p>
      )}
      {log.length > 0 && (
        <table className="w-full text-left">
          <caption className="sr-only">Training lock changes</caption>
          <thead>
            <tr className="border-b">
              <th className="py-1 pr-3 font-medium">Date</th>
              <th className="py-1 pr-3 font-medium">Changed by</th>
              <th className="py-1 pr-3 font-medium">Lock</th>
              <th className="py-1 font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {log.map((c) => (
              <tr key={c.changed_at} className="border-b last:border-0">
                <td className="py-1 pr-3 whitespace-nowrap">{when(c.changed_at)}</td>
                <td className="py-1 pr-3">{names[c.changed_by] ?? 'Unknown'}</td>
                <td className="py-1 pr-3">{c.lock_enabled ? 'On' : 'Off'}</td>
                <td className="py-1">{c.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); setSaveError(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{on ? 'Turn off training lock' : 'Turn on training lock'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="lock-reason">Reason</Label>
            <Textarea
              id="lock-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="At least 10 characters"
            />
            {saveError && <p role="alert" className="text-sm text-red-900">{saveError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={!valid || saving} onClick={() => void save()}>
              {on ? 'Turn off lock' : 'Turn on lock'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
