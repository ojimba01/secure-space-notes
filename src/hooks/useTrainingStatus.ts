// Who the signed-in person is for training, and whether training locks the
// rest of the app for them.
//
// The database decides (training_cleared): the lock applies only once a
// superadmin switches it on, from the program's effective date, to anyone who
// is not a superadmin and has an assigned module the server has not recorded
// as passed. This route lock only spares people empty pages: the database's
// row rules keep client records closed whatever the browser does. When the
// answer cannot be read, the person is sent to the training page, which offers
// Retry and Contact support; nothing is treated as passed.
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import { supabase } from '@/integrations/supabase/client';
import { loadCleared, TrainingNotInstalled, type Person } from '@/lib/training/progress';
import type { Trainee } from '@/lib/practice/sandbox';
import { NOT_REFERRAL_FILTER } from '@/lib/referrals';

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
          .is('deleted_at', null)
          .or(NOT_REFERRAL_FILTER),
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

async function isSuperadmin(userId: string): Promise<boolean> {
  const { data } = await supabase.from('user_roles').select('role').eq('user_id', userId);
  return (data ?? []).some((r) => r.role === 'superadmin');
}

/** 'checking' until known; 'locked' sends the person to training only. */
export function useTrainingLock(): 'checking' | 'open' | 'locked' {
  const { user } = useAuth();
  // Checked again on every page change, so finishing the last module opens the app.
  const { pathname } = useLocation();
  const [state, setState] = useState<'checking' | 'open' | 'locked'>('checking');
  /** The page the last answer was for; a lock is re-checked before it applies to a new page. */
  const [checkedFor, setCheckedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setState('open');
      return;
    }
    let live = true;
    setState((s) => (s === 'locked' ? 'checking' : s));
    (async () => {
      let next: 'open' | 'locked';
      try {
        next = (await loadCleared(user.id)) ? 'open' : 'locked';
      } catch (e) {
        // No training installed means no lock anywhere, the database included.
        // Any other failure never counts as passed, except for superadmins,
        // whom the database always clears, so they can reach the lock switch
        // during a training outage.
        next = e instanceof TrainingNotInstalled || (await isSuperadmin(user.id)) ? 'open' : 'locked';
      }
      if (live) {
        setState(next);
        setCheckedFor(pathname);
      }
    })();
    return () => {
      live = false;
    };
  }, [user, pathname]);

  return state === 'locked' && checkedFor !== pathname ? 'checking' : state;
}
