// Visit verification (EVV): every in-person visit staff started and ended,
// with the times the database recorded and where the phone was. Admins only.
// Download gives the same rows as a spreadsheet, for the state's EVV system.
import React, { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Download, MapPin, MapPinOff } from 'lucide-react';
import { PageShell } from '@/components/PageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CountUp } from '@/components/motion/CountUp';
import { supabase } from '@/integrations/supabase/client';
import { todayAgency } from '@/lib/compliance';
import { cn } from '@/lib/utils';
import { distanceMeters, durationLabel, loadVisits, visitsCsv, type Visit } from '@/lib/visits';

const daysAgo = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - n);
  return format(d, 'yyyy-MM-dd');
};

const mapUrl = (lat: number, lng: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;

const Place: React.FC<{ lat: number | null; lng: number | null; accuracy: number | null }> = ({ lat, lng, accuracy }) =>
  lat === null || lng === null ? (
    <span className="inline-flex items-center gap-1 text-attention">
      <MapPinOff className="h-3.5 w-3.5" /> Not shared
    </span>
  ) : (
    <a
      href={mapUrl(lat, lng)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
      title={`${lat.toFixed(5)}, ${lng.toFixed(5)}`}
    >
      <MapPin className="h-3.5 w-3.5" /> Map{accuracy !== null && <span className="text-muted-foreground"> · ±{Math.round(accuracy)} m</span>}
    </a>
  );

export default function VisitVerification() {
  const today = todayAgency();
  const [from, setFrom] = useState(daysAgo(today, 6));
  const [to, setTo] = useState(today);
  const [staffId, setStaffId] = useState('');
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clients, setClients] = useState(new Map<string, { name: string; memberId: string }>());
  const [staff, setStaff] = useState(new Map<string, string>());

  useEffect(() => {
    let live = true;
    setVisits(null);
    setError(null);
    loadVisits(from, to)
      .then(async (rows) => {
        const clientIds = [...new Set(rows.map((v) => v.client_id))];
        const staffIds = [...new Set(rows.map((v) => v.employee_id))];
        const [{ data: c }, { data: p }] = await Promise.all([
          clientIds.length ? supabase.from('clients').select('id, first_name, last_name, member_id').in('id', clientIds) : Promise.resolve({ data: [] }),
          staffIds.length ? supabase.from('profiles').select('id, first_name, last_name').in('id', staffIds) : Promise.resolve({ data: [] }),
        ]);
        if (!live) return;
        setClients(new Map((c ?? []).map((r) => [r.id, { name: `${r.first_name} ${r.last_name}`, memberId: r.member_id ?? '' }])));
        setStaff(new Map((p ?? []).map((r) => [r.id, `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim()])));
        setVisits(rows);
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [from, to]);

  const shown = useMemo(() => (visits ?? []).filter((v) => !staffId || v.employee_id === staffId), [visits, staffId]);
  const located = shown.filter((v) => v.start_lat !== null && (v.ended_at === null || v.end_lat !== null)).length;
  const open = shown.filter((v) => !v.ended_at).length;

  const download = () => {
    const csv = visitsCsv(shown, {
      client: (id) => clients.get(id)?.name ?? '',
      memberId: (id) => clients.get(id)?.memberId ?? '',
      staff: (id) => staff.get(id) ?? '',
    });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `visit-verification-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PageShell>
      <div className="mx-auto max-w-[1280px] space-y-6 p-4 md:px-9 md:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="animate-rise text-2xl font-semibold tracking-tight text-foreground md:text-[32px]">Visit verification</h1>
          <Button variant="outline" className="gap-2" onClick={download} disabled={!shown.length}>
            <Download className="h-4 w-4" />
            Download
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            From
            <Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-40 bg-card" />
          </label>
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            To
            <Input type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-40 bg-card" />
          </label>
          <label className="space-y-1 text-xs font-medium text-muted-foreground">
            Case manager
            <select
              value={staffId}
              onChange={(e) => setStaffId(e.target.value)}
              className="flex h-10 w-52 rounded-md border border-input bg-card px-3 text-sm text-foreground"
            >
              <option value="">All case managers</option>
              {[...staff.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            { label: 'Visits', value: shown.length, tone: 'text-foreground' },
            { label: 'With location', value: located, tone: 'text-success' },
            { label: 'In progress', value: open, tone: 'text-attention' },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl border border-border bg-card px-5 py-4">
              <div className="text-xs font-medium text-muted-foreground">{s.label}</div>
              <div className={cn('mt-1 text-[28px] font-semibold', s.tone)}>
                <CountUp value={s.value} />
              </div>
            </div>
          ))}
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1.6fr)_90px_minmax(0,1fr)_minmax(0,1fr)] gap-4 border-b border-border px-6 py-3 text-xs font-medium text-muted-foreground md:grid">
            <span>Client</span>
            <span>Case manager</span>
            <span>Time</span>
            <span>Length</span>
            <span>Start location</span>
            <span>End location</span>
          </div>
          {error ? (
            <p className="px-6 py-10 text-center text-sm text-danger">{error}</p>
          ) : visits === null ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">Loading visits…</p>
          ) : !shown.length ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">No visits in these dates.</p>
          ) : (
            <div className="stagger divide-y divide-border/70">
              {shown.map((v) => {
                const moved =
                  v.start_lat !== null && v.start_lng !== null && v.end_lat !== null && v.end_lng !== null
                    ? distanceMeters({ lat: v.start_lat, lng: v.start_lng }, { lat: v.end_lat, lng: v.end_lng })
                    : null;
                return (
                  <div
                    key={v.id}
                    className="grid grid-cols-1 gap-1 px-6 py-3.5 text-sm md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1.6fr)_90px_minmax(0,1fr)_minmax(0,1fr)] md:items-center md:gap-4"
                  >
                    <span className="truncate font-semibold text-foreground">{clients.get(v.client_id)?.name ?? 'Client'}</span>
                    <span className="truncate text-foreground/80">{staff.get(v.employee_id) ?? ''}</span>
                    <span className="text-foreground/80">
                      {format(new Date(v.started_at), 'EEE, MMM d · h:mm a')}
                      {v.ended_at && <> – {format(new Date(v.ended_at), 'h:mm a')}</>}
                    </span>
                    <span className={v.ended_at ? 'text-foreground/80' : 'font-medium text-attention'}>
                      {v.ended_at ? durationLabel(v.started_at, v.ended_at) : 'In progress'}
                    </span>
                    <Place lat={v.start_lat} lng={v.start_lng} accuracy={v.start_accuracy_m} />
                    <span className="flex flex-wrap items-center gap-x-2">
                      {v.ended_at ? <Place lat={v.end_lat} lng={v.end_lng} accuracy={v.end_accuracy_m} /> : <span className="text-muted-foreground">—</span>}
                      {moved !== null && moved > 200 && (
                        <span className="rounded-full bg-attention-soft px-2 py-0.5 text-xs font-medium text-attention" title="Distance between where the visit started and ended">
                          {moved >= 1000 ? `${(moved / 1609.34).toFixed(1)} mi` : `${Math.round(moved)} m`} apart
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
