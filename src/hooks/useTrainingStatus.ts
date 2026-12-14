// Who the signed-in person is for training, and whether training locks the
// rest of the app for them.
//
// The lock applies only when it is switched on (LOCK_ENABLED), from the
// program's effective date, to anyone who is not a superadmin and has an
// assigned module not yet passed at its current version. When training
// cannot be read, the person is sent to the training page, which offers Retry
// and Contact support; nothing is treated as passed.
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import { supabase } from '@/integrations/supabase/client';
import { todayAgency } from '@/lib/billing';
import { LOCK_ENABLED, PROGRAM } from '@/lib/training/modules';
import {
  assignedModules,
  isPassed,
  loadProgress,
  loadResponsibilities,
  responsibilitiesFor,
  type Person,
} from '@/lib/training/progress';
import type { Trainee } from '@/lib/practice/sandbox';

export function useMyTrainee(): { trainee: Trainee; person: Person } | null {
  const { user } = useAuth();
  const [me, setMe] = useState<{ trainee: Trainee; person: Person } | null>(null);
  useEffect(() => {
    if (!user) return;
    let live = true;
    (async () => {
      const { data: p } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, email')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!p) return;
      const [{ data: roles }, { count }] = await Promise.all([
        supabase.from('user_roles').select('role').eq('user_id', user.id),
        supabase
          .from('clients')
          .select('id', { count: 'exact', head: true })
          .eq('assigned_employee_id', p.id)
          .eq('status', 'active')
          .is('deleted_at', null),
      ]);
      if (!live) return;
      const trainee: Trainee = {
        userId: user.id,
        profileId: p.id,
        firstName: (p.first_name ?? '').trim(),
        lastName: (p.last_name ?? '').trim(),
        email: p.email ?? null,
      };
      setMe({
        trainee,
        person: {
          profileId: p.id,
          userId: user.id,
          name: `${trainee.firstName} ${trainee.lastName}`.trim(),
          roles: (roles ?? []).map((r) => r.role as string),
          activeClients: count ?? 0,
        },
      });
    })();
    return () => {
      live = false;
    };
  }, [user]);
  return me;
}

/** 'checking' until known; 'locked' sends the person to training only. */
export function useTrainingLock(): 'checking' | 'open' | 'locked' {
  const me = useMyTrainee();
  const { user } = useAuth();
  // Checked again on every page change, so finishing the last module opens the app.
  const { pathname } = useLocation();
  const [state, setState] = useState<'checking' | 'open' | 'locked'>(LOCK_ENABLED ? 'checking' : 'open');
  /** The page the last answer was for; a lock is re-checked before it applies to a new page. */
  const [checkedFor, setCheckedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!LOCK_ENABLED || !user) {
      setState('open');
      return;
    }
    if (todayAgency() < PROGRAM.effectiveDate) {
      setState('open');
      return;
    }
    if (!me) return;
    let live = true;
    setState((s) => (s === 'locked' ? 'checking' : s));
    (async () => {
      try {
        const [progress, set] = await Promise.all([loadProgress([me.person.userId]), loadResponsibilities()]);
        const due = assignedModules(responsibilitiesFor(me.person, set)).filter(
          (m) => !isPassed(progress, me.person.userId, m.id, m.version),
        );
        if (live) {
          setState(due.length ? 'locked' : 'open');
          setCheckedFor(pathname);
        }
      } catch {
        // Unreadable training never counts as passed.
        if (live) {
          setState('locked');
          setCheckedFor(pathname);
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [me, user, pathname]);

  return state === 'locked' && checkedFor !== pathname ? 'checking' : state;
}
