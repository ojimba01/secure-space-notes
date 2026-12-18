// Who has completed which training, for admins: each person's job
// responsibilities, their modules, the version, attempts and completion date.
// Exercise answers are not shown; only scores and dates are kept.
import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import type { Responsibility } from '@/lib/training/modules';
import {
  assignedModules,
  loadProgress,
  loadResponsibilities,
  responsibilitiesFor,
  setResponsibility,
  type ModuleProgress,
  type Person,
  type ResponsibilityRow,
} from '@/lib/training/progress';

const RESPONSIBILITIES: { id: Responsibility; label: string }[] = [
  { id: 'casework', label: 'Casework' },
  { id: 'billing', label: 'Billing' },
  { id: 'qa_review', label: 'QA review' },
  { id: 'none', label: 'No training' },
];

export const TrainingCompletion: React.FC = () => {
  const { toast } = useToast();
  const [people, setPeople] = useState<Person[]>([]);
  const [set, setSet] = useState<ResponsibilityRow[] | null>(null);
  const [progress, setProgress] = useState<ModuleProgress[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [{ data: profiles, error: pErr }, { data: roles }, { data: clients }] = await Promise.all([
        supabase.from('profiles').select('id, user_id, first_name, last_name, active').eq('active', true).order('first_name'),
        supabase.from('user_roles').select('user_id, role'),
        supabase.from('clients').select('assigned_employee_id').eq('status', 'active').is('deleted_at', null),
      ]);
      if (pErr) throw new Error(pErr.message);
      const counts = new Map<string, number>();
      for (const c of clients ?? []) if (c.assigned_employee_id) counts.set(c.assigned_employee_id, (counts.get(c.assigned_employee_id) ?? 0) + 1);
      const list: Person[] = (profiles ?? []).map((p) => ({
        profileId: p.id,
        userId: p.user_id,
        name: `${(p.first_name ?? '').trim()} ${(p.last_name ?? '').trim()}`.trim(),
        roles: (roles ?? []).filter((r) => r.user_id === p.user_id).map((r) => r.role as string),
        activeClients: counts.get(p.id) ?? 0,
      }));
      const [s, pr] = await Promise.all([loadResponsibilities(), loadProgress(list.map((p) => p.userId))]);
      setPeople(list.filter((p) => !p.roles.includes('superadmin')));
      setSet(s);
      setProgress(pr);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (p: Person, r: Responsibility, on: boolean) => {
    // The first change for a person writes down what their access implied,
    // so changing one responsibility keeps the others.
    let current = set ?? [];
    if (!current.some((x) => x.profile_id === p.profileId)) {
      for (const d of responsibilitiesFor(p, null)) {
        if (d !== r) current = await setResponsibility(p.profileId, d, true, current);
      }
    }
    try {
      // No training and the other responsibilities exclude each other.
      if (on) {
        for (const other of current.filter((x) => x.profile_id === p.profileId && (r === 'none') !== (x.responsibility === 'none'))) {
          current = await setResponsibility(p.profileId, other.responsibility, false, current);
        }
      }
      setSet(await setResponsibility(p.profileId, r, on, current));
    } catch (e) {
      toast({ title: 'Could not save', description: e instanceof Error ? e.message : String(e), variant: 'destructive' });
    }
  };

  if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (error)
    return (
      <div role="alert" className="space-y-2 text-sm">
        <p>Training records did not load. {error}</p>
        <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
      </div>
    );
  if (people.length === 0) return <p className="text-sm text-muted-foreground">No staff to train.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-2 pr-3 font-medium">Name</th>
            <th className="py-2 pr-3 font-medium">Responsibilities</th>
            <th className="py-2 font-medium">Modules</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {people.map((p) => {
            const resp = responsibilitiesFor(p, set);
            const mods = assignedModules(resp);
            return (
              <tr key={p.profileId} className="align-top">
                <td className="py-3 pr-3 font-medium">{p.name}</td>
                <td className="py-3 pr-3">
                  <div className="flex flex-col gap-1.5">
                    {RESPONSIBILITIES.map((r) => (
                      <label key={r.id} className="flex items-center gap-2">
                        <Checkbox checked={resp.includes(r.id)} onCheckedChange={(v) => void toggle(p, r.id, v === true)} />
                        {r.label}
                      </label>
                    ))}
                  </div>
                </td>
                <td className="py-3">
                  {mods.length === 0 ? (
                    <span className="text-muted-foreground">None. No client records while training is required.</span>
                  ) : (
                    <ul className="space-y-1">
                      {mods.map((m) => {
                        const row = progress.find((x) => x.user_id === p.userId && x.module_id === m.id && x.version === m.version);
                        return (
                          <li key={m.id}>
                            <span className="font-medium">{m.title}</span>
                            <span className="text-muted-foreground">
                              {' '}· v{m.version} · {row?.attempts ?? 0} attempts ·{' '}
                              {row?.passed_at ? `Completed ${format(new Date(row.passed_at), 'MM/dd/yyyy')}` : row ? 'In progress' : 'Not started'}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
