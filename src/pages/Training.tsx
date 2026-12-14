// 2027 Required Learning: a person's assigned modules, and for admins, who
// has completed what.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { CheckCircle2, LifeBuoy, LogOut, PlayCircle, RotateCcw, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/components/AuthProvider';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useIsSuperadmin } from '@/hooks/useIsSuperadmin';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AccountDialog } from '@/components/AccountDialog';
import { ModuleRunner } from '@/components/training/ModuleRunner';
import { TrainingCompletion } from '@/components/training/TrainingCompletion';
import { PROGRAM, type TrainingModule } from '@/lib/training/modules';
import {
  assignedModules,
  isPassed,
  loadProgress,
  loadResponsibilities,
  responsibilitiesFor,
  storageMode,
  type ModuleProgress,
} from '@/lib/training/progress';
import { useMyTrainee } from '@/hooks/useTrainingStatus';

const contactSupport = () => window.dispatchEvent(new Event('open-support'));

export default function Training() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const { isAdmin } = useIsAdmin();
  const { isSuperadmin } = useIsSuperadmin();
  const me = useMyTrainee();
  const [progress, setProgress] = useState<ModuleProgress[]>([]);
  const [modules, setModules] = useState<TrainingModule[]>([]);
  const [running, setRunning] = useState<TrainingModule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);
  /** A superadmin is assigned nothing; this lets them try any module. */
  const [tryAll, setTryAll] = useState(false);

  const load = useCallback(async () => {
    if (!me) return;
    setLoading(true);
    setError(null);
    try {
      const [p, set] = await Promise.all([loadProgress([me.trainee.userId]), loadResponsibilities()]);
      setProgress(p);
      setModules(assignedModules(responsibilitiesFor(me.person, set)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [me]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    if (!tryAll) return modules;
    return assignedModules(['casework', 'billing']);
  }, [modules, tryAll]);

  if (running && me) {
    return (
      <ModuleRunner
        module={running}
        trainee={me.trainee}
        progress={progress.find((r) => r.module_id === running.id && r.version === running.version && r.user_id === me.trainee.userId) ?? null}
        onExit={(row) => {
          setProgress((all) => [...all.filter((r) => !(r.module_id === row.module_id && r.version === row.version)), row]);
          setRunning(null);
        }}
      />
    );
  }

  const done = shown.filter((m) => me && isPassed(progress, me.trainee.userId, m.id, m.version)).length;

  return (
    <div className="min-h-screen bg-background">
      <header className="flex flex-wrap items-center gap-2 border-b bg-card px-4 py-3 md:px-8">
        <h1 className="mr-auto text-xl font-semibold md:text-2xl">{PROGRAM.title}</h1>
        <Button variant="ghost" size="sm" onClick={() => setAccountOpen(true)}>
          <UserRound className="mr-1.5 h-4 w-4" /> Account
        </Button>
        <Button variant="ghost" size="sm" onClick={contactSupport}>
          <LifeBuoy className="mr-1.5 h-4 w-4" /> Contact support
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void signOut()}>
          <LogOut className="mr-1.5 h-4 w-4" /> Sign out
        </Button>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
        <p className="text-sm font-medium">
          Required from {format(new Date(`${PROGRAM.effectiveDate}T12:00:00`), 'MMMM d, yyyy')} · {done} of {shown.length} complete
        </p>
        {!loading && shown.length > 0 && done === shown.length && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
            <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden />
            <p className="mr-auto font-medium text-emerald-900">All your training is complete.</p>
            <Button onClick={() => navigate('/')}>Open the app</Button>
          </div>
        )}
        {storageMode() === 'device' && !loading && (
          <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            Prototype: progress is saved in this browser only.
          </p>
        )}

        {error ? (
          <div role="alert" className="space-y-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
            <p className="font-semibold">Training did not load.</p>
            <p>{error}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void load()}>
                <RotateCcw className="mr-1.5 h-4 w-4" /> Retry
              </Button>
              <Button size="sm" variant="outline" onClick={contactSupport}>Contact support</Button>
            </div>
          </div>
        ) : loading || !me ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : shown.length === 0 ? (
          <Card>
            <CardContent className="space-y-3 p-5 text-sm">
              <p>No training is assigned to you.</p>
              {isSuperadmin && (
                <Button variant="outline" size="sm" onClick={() => setTryAll(true)}>Try every module</Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {shown.map((m) => {
              const p = progress.find((r) => r.user_id === me.trainee.userId && r.module_id === m.id && r.version === m.version);
              const passed = !!p?.passed_at;
              const started = !!p && !passed;
              return (
                <Card key={m.id}>
                  <CardContent className="flex flex-wrap items-center gap-4 p-5">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg font-semibold">{m.title}</h2>
                      <p className="text-sm text-muted-foreground">
                        About {m.minutes} minutes · Version {m.version}
                      </p>
                    </div>
                    {passed ? (
                      <Badge className="bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Completed {format(new Date(p!.passed_at!), 'MMM d, yyyy')}
                      </Badge>
                    ) : started ? (
                      <Badge variant="secondary">In progress · step {p!.current_step + 1} of {m.steps.length}</Badge>
                    ) : (
                      <Badge variant="outline">Not started</Badge>
                    )}
                    <Button onClick={() => setRunning(m)}>
                      <PlayCircle className="mr-1.5 h-4 w-4" />
                      {passed ? 'Replay' : started ? 'Resume' : 'Start'}
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {isAdmin && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Staff training</CardTitle>
            </CardHeader>
            <CardContent>
              <TrainingCompletion />
            </CardContent>
          </Card>
        )}
      </main>

      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </div>
  );
}
