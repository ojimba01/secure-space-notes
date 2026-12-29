import React, { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** How many of today's events are shown before Next. */
const TODAY_PAGE = 5;

/** Set once somebody ticks "Don't ask again" on removing a touchpoint. */
const SKIP_DELETE_ASK_KEY = 'calendar.skipTouchpointDeleteConfirm';
import { ChevronLeft, ChevronRight, Plus, Clock, Trash2, Search, CalendarCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { AddCalendarEventDialog } from './AddCalendarEventDialog';
import { EditCalendarEventDialog } from './EditCalendarEventDialog';
import { useViewAs } from '@/components/ViewAsProvider';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { useEffectiveProfileId } from '@/hooks/useEffectiveProfileId';
import { AddTouchpointDialog, type TouchpointContext } from '@/components/AddTouchpointDialog';
import { regenerateTouchpointsForStaff } from '@/lib/touchpoints';
import { todayAgency } from '@/lib/billing';
import { isCaseClosed } from '@/lib/workflow';
import {
  authPhaseOn,
  AUTH_PHASE_DOT,
  AUTH_PHASE_LABEL,
  AUTH_PHASE_TINT,
  type AuthorizationSpans,
  contactMethodLabel,
} from '@/lib/compliance';
import { VisitButton } from '@/components/visits/VisitControls';
import { isPracticing } from '@/lib/practiceMode';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isSameDay, isToday, startOfWeek, endOfWeek } from 'date-fns';
import { NOT_REFERRAL_FILTER } from '@/lib/referrals';

interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string;
  event_type: string;
  status: string;
  client_id: string | null;
  employee_id: string;
  profiles?: {
    first_name: string | null;
    last_name: string | null;
  };
  is_auto_generated?: boolean;
  modality?: string | null;
  touchpoint_type?: string | null;
  clients?: ({
    first_name: string;
    last_name: string;
    status: string | null;
    workflow_stage: string | null;
  } & AuthorizationSpans) | null;
}

interface CaseManagerCalendarProps {
  /** Open a client's record. Without it the calendar offers no way through. */
  onOpenClient?: (clientId: string) => void;
}

export const CaseManagerCalendar: React.FC<CaseManagerCalendarProps> = ({ onOpenClient }) => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  /** The day popup. A day's work belongs over the calendar, not beside it. */
  const [dayOpen, setDayOpen] = useState(false);
  /** The auto-scheduled touchpoint awaiting a yes. Null when nothing is pending. */
  const [pendingDelete, setPendingDelete] = useState<CalendarEvent | null>(null);
  const [skipAsk, setSkipAsk] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<CalendarEvent[] | null>(null);
  const [searching, setSearching] = useState(false);
  /** Client ids whose case is closed. Loaded once, consulted by every filter. */
  const [closedIds, setClosedIds] = useState<Set<string>>(new Set());
  /** Five of today's at a time. A day with thirty is a wall, not a schedule. */
  const [todayPage, setTodayPage] = useState(0);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const { toast } = useToast();
  const { isViewingAs, viewAsEmployeeId } = useViewAs();
  const { isAdmin } = useIsAdmin();
  // The touchpoint being dragged. Only touchpoints move; other events keep
  // their times, which a drag would quietly destroy.
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);

  const openEditDialog = (event: CalendarEvent) => {
    // Sandbox (view-as) can open the dialog and click through; saves are skipped.
    setEditingEvent(event);
    setIsEditDialogOpen(true);
  };

  const profileId = useEffectiveProfileId();
  /** The touchpoint being recorded from the calendar. */
  const [recording, setRecording] = useState<TouchpointContext | null>(null);
  /**
   * An administrator's own clients, or everybody's. Staff only ever see their
   * own (the database decides that); an admin who carries a caseload starts on
   * theirs, since the whole agency's is too many to work from.
   */
  const [scope, setScope] = useState<'mine' | 'all'>('all');
  const showsScope = isAdmin && !isViewingAs;

  useEffect(() => {
    if (!showsScope || !profileId) return;
    let cancelled = false;
    (async () => {
      const { count } = await supabase
        .from('clients')
        .select('id', { count: 'exact', head: true })
        .eq('assigned_employee_id', profileId)
        .eq('status', 'active')
        .or(NOT_REFERRAL_FILTER);
      if (!cancelled && (count ?? 0) > 0) setScope('mine');
    })();
    return () => {
      cancelled = true;
    };
  }, [showsScope, profileId]);

  // Once a day, an administrator opening the calendar rebuilds every caseload's
  // suggested touchpoints, so the whole agency's are spread out even for case
  // managers who have not opened the app since.
  useEffect(() => {
    if (!showsScope || isPracticing()) return;
    const key = `touchpoints-respread-${todayAgency()}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {
      return;
    }
    (async () => {
      const { data } = await supabase.from('clients').select('assigned_employee_id').eq('status', 'active').or(NOT_REFERRAL_FILTER);
      const staff = [...new Set((data ?? []).map((r) => r.assigned_employee_id).filter((id): id is string => !!id))];
      for (const id of staff) await regenerateTouchpointsForStaff(id).catch(() => {});
      fetchEvents();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showsScope]);

  /** The scheduled touchpoint whose visit panel is open. */
  const [visitPanel, setVisitPanel] = useState<CalendarEvent | null>(null);

  /**
   * A scheduled touchpoint opens its visit panel: Start visit and End visit
   * for a visit happening now, and Record contact for what happened.
   * Anything else, and a touchpoint already logged, opens to be edited.
   */
  const openEvent = (event: CalendarEvent) => {
    if (event.event_type === 'touch_point' && event.client_id && event.status !== 'completed') {
      setVisitPanel(event);
      return;
    }
    openEditDialog(event);
  };

  /** Record contact for a scheduled touchpoint: client, date and method filled in. */
  const recordContact = (event: CalendarEvent) => {
    if (event.client_id) {
      const day = event.start_time.slice(0, 10);
      const today = todayAgency();
      setRecording({
        clientId: event.client_id,
        clientName: event.clients ? `${event.clients.first_name} ${event.clients.last_name}` : event.title,
        locked: true,
        calendarEventId: event.id,
        // Recorded on the day it happened: a touchpoint planned for later and
        // done today is today's.
        date: day > today ? today : day,
        contactMethod: event.modality ?? null,
        touchpointType: event.touchpoint_type ?? null,
      });
    }
  };

  useEffect(() => {
    fetchEvents();
  }, [currentDate, isViewingAs, viewAsEmployeeId, isAdmin, closedIds, scope, profileId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Staff cannot read a closed client at all, so their list comes back
      // empty and the embed guard below carries them. Admins can, which is
      // exactly the case the embed guard could not catch.
      const { data } = await supabase
        .from('clients')
        .select('id')
        .or('status.eq.closed,workflow_stage.eq.closed');
      if (!cancelled) setClosedIds(new Set((data ?? []).map((r) => r.id as string)));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * A closed case is off the calendar entirely, administrators included.
   * Closing a case ends the work but does not delete the touchpoints already
   * scheduled beyond it, so they sat there as jobs nobody was going to do. An
   * admin can still see a closed case on the record; what they cannot do is
   * act on a slot that no longer exists.
   *
   * An event whose client did not come back with it goes too: a bare "Home
   * visit" with the name missing tells nobody anything.
   */
  const onlyVisible = (rows: CalendarEvent[]) =>
    rows.filter((e) => {
      if (!e.client_id) return true;
      // Asked of a list of ids rather than of the joined row. Reading the
      // status off the embed meant trusting PostgREST to hand back the shape
      // expected, and a join that came back differently failed open — the
      // event stayed on the calendar. A closed id is closed whatever the
      // join did.
      if (closedIds.has(e.client_id)) return false;
      return !!e.clients && !isCaseClosed(e.clients);
    });

  const EVENT_SELECT = `
    *,
    profiles:employee_id (first_name, last_name),
    clients:client_id (
      first_name, last_name, status, workflow_stage,
      auth_30_start, auth_30_end, auth_150_start, auth_150_end,
      auth_180_start, auth_180_end, hsp_150_date
    )
  `;

  const fetchEvents = async () => {
    try {
      const monthStart = startOfMonth(currentDate);
      const monthEnd = endOfMonth(currentDate);

      let query = supabase
        .from('calendar_events')
        .select(EVENT_SELECT)
        .gte('start_time', monthStart.toISOString())
        .lte('start_time', monthEnd.toISOString())
        .order('start_time', { ascending: true });

      if (isViewingAs && viewAsEmployeeId) {
        query = query.eq('employee_id', viewAsEmployeeId);
      } else if (showsScope && scope === 'mine' && profileId) {
        query = query.eq('employee_id', profileId);
      }

      const { data, error } = await query;

      if (error) throw error;
      // A closed case is off the calendar entirely, administrators included.
      // Closing a case ends the work but does not delete the touchpoints
      // already scheduled beyond it, so they sat on the calendar as jobs
      // nobody was going to do. An admin can still see a closed case on the
      // record; what they cannot do is act on a slot that no longer exists.
      //
      // An event whose client did not come back with it goes too: a bare
      // "Home visit" with the name missing tells nobody anything.
      setEvents(onlyVisible(data || []));
    } catch (error) {
      console.error('Error fetching events:', error);
      toast({
        title: 'Error',
        description: 'Failed to fetch calendar events',
        variant: 'destructive',
      });
    }
  };

  // Dropping a touchpoint on a day reschedules it there. The move is marked
  // manual so regeneration leaves it exactly where staff put it.
  const rescheduleTouchpoint = async (eventId: string, day: Date) => {
    const event = events.find((e) => e.id === eventId);
    if (!event || event.event_type !== 'touch_point') return;

    const target = new Date(event.start_time);
    target.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    const end = new Date(event.end_time);
    end.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());

    if (isSameDay(new Date(event.start_time), day)) return;

    if (isViewingAs) {
      toast({ title: 'Viewing as another user', description: 'Changes are not saved in this mode.' });
      return;
    }

    // Optimistic move so the card follows the cursor's drop immediately.
    setEvents((prev) =>
      prev.map((e) =>
        e.id === eventId ? { ...e, start_time: target.toISOString(), end_time: end.toISOString() } : e,
      ),
    );

    const { error } = await supabase
      .from('calendar_events')
      .update({
        start_time: target.toISOString(),
        end_time: end.toISOString(),
        is_manually_adjusted: true,
      })
      .eq('id', eventId);

    if (error) {
      toast({ title: 'Could not reschedule', description: error.message, variant: 'destructive' });
      fetchEvents();
      return;
    }
    toast({ title: 'Touchpoint rescheduled', description: 'Manual moves are preserved.' });
  };

  /**
   * Whether to ask before removing an auto-scheduled touchpoint.
   *
   * A per-person convenience about a reversible act -- the schedule regenerates
   * -- so it lives in this browser and nowhere else. Reading it can throw in a
   * private window, and a viewer who cannot store the preference should get
   * the question, not a silent delete.
   */
  const asksBeforeDelete = (): boolean => {
    try {
      return localStorage.getItem(SKIP_DELETE_ASK_KEY) !== 'true';
    } catch {
      return true;
    }
  };

  const removeTouchpoint = async (event: CalendarEvent) => {
    if (isViewingAs) {
      toast({ title: 'Preview only', description: 'Changes are not saved while viewing as an employee.' });
      return;
    }
    setDeleting(true);
    const { error } = await supabase.from('calendar_events').delete().eq('id', event.id);
    setDeleting(false);
    if (error) {
      toast({ title: 'Could not remove it', description: error.message, variant: 'destructive' });
      return;
    }
    setEvents((prev) => prev.filter((e) => e.id !== event.id));
    toast({
      title: 'Touchpoint removed',
      description: 'It may be scheduled again on another day if the cycle still needs one.',
    });
  };

  const askThenRemove = (event: CalendarEvent) => {
    if (asksBeforeDelete()) {
      setSkipAsk(false);
      setPendingDelete(event);
      return;
    }
    removeTouchpoint(event);
  };

  const confirmRemove = async () => {
    const event = pendingDelete;
    if (!event) return;
    if (skipAsk) {
      try {
        localStorage.setItem(SKIP_DELETE_ASK_KEY, 'true');
      } catch {
        // A browser that will not remember it simply asks again next time.
      }
    }
    setPendingDelete(null);
    await removeTouchpoint(event);
  };

  /**
   * Find an event without knowing which month it is in.
   *
   * The grid only ever holds one month, so anything scheduled outside it was
   * unfindable except by pressing the arrow until it appeared. This looks a
   * year either way and matches on the title and the client's name, which are
   * the two things somebody has in their head when they go looking.
   *
   * The match is made here rather than in Postgres because the client's name
   * lives on the joined row, not on the event.
   */
  useEffect(() => {
    const term = search.trim().toLowerCase();
    if (term.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      const from = new Date(Date.now() - 365 * 86_400_000).toISOString();
      const to = new Date(Date.now() + 365 * 86_400_000).toISOString();
      let q = supabase
        .from('calendar_events')
        .select(EVENT_SELECT)
        .gte('start_time', from)
        .lte('start_time', to)
        .order('start_time');
      if (isViewingAs && viewAsEmployeeId) q = q.eq('employee_id', viewAsEmployeeId);

      const { data, error } = await q;
      if (cancelled) return;
      if (error) {
        setResults([]);
        setSearching(false);
        return;
      }
      const matches = onlyVisible((data as unknown as CalendarEvent[]) ?? []).filter((e) => {
        const name = `${e.clients?.first_name ?? ''} ${e.clients?.last_name ?? ''}`.toLowerCase();
        return e.title.toLowerCase().includes(term) || name.includes(term);
      });
      setResults(matches.slice(0, 20));
      setSearching(false);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, isViewingAs, viewAsEmployeeId]);

  /** Jump the grid to an event found by search, and open it. */
  const goToEvent = (event: CalendarEvent) => {
    const when = new Date(event.start_time);
    setCurrentDate(when);
    setSelectedDate(when);
    setSearch('');
    setResults(null);
    openEditDialog(event);
  };

  const openDay = (day: Date) => {
    setSelectedDate(day);
    setDayOpen(true);
  };

  const getDaysInMonth = () => {
    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(currentDate);
    const calendarStart = startOfWeek(monthStart);
    const calendarEnd = endOfWeek(monthEnd);
    return eachDayOfInterval({ start: calendarStart, end: calendarEnd });
  };

  const getEventsForDay = (day: Date) => {
    return events.filter(event => 
      isSameDay(new Date(event.start_time), day)
    );
  };

  const getSelectedDayEvents = () => {
    return events.filter(event => 
      isSameDay(new Date(event.start_time), selectedDate)
    );
  };

  const getTodayEvents = () => {
    return events.filter(event => 
      isToday(new Date(event.start_time))
    );
  };

  const handlePreviousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const handleToday = () => {
    const today = new Date();
    setCurrentDate(today);
    setSelectedDate(today);
  };

  const days = getDaysInMonth();
  const todayEvents = getTodayEvents();
  const selectedDayEvents = getSelectedDayEvents();

  const eventTypeColors: Record<string, string> = {
    'client_visit': 'bg-medical-blue',
    'phone_call': 'bg-medical-green',
    'team_meeting': 'bg-purple-500',
    'follow_up': 'bg-orange-500',
    'administrative': 'bg-gray-500',
    'other': 'bg-slate-500',
    'touch_point': 'bg-teal-500',
  };

  /**
   * What colour a dot on the calendar is.
   *
   * A touchpoint takes the colour of the authorization that pays for the day
   * it falls on, so a month reads as blocks of funding rather than a field of
   * identical teal. One already logged goes grey: it is done, and the eye
   * should skip it looking for what is not.
   *
   * A touchpoint on a day no authorization covers is amber. That is not a
   * display quirk — it is work nobody is paying for, and the calendar is where
   * somebody would notice.
   */
  /**
   * The fill behind an entry in a day square.
   *
   * The colour was a dot six pixels across, which is not something anyone
   * reads a month by. The whole chip is tinted instead, so a glance at the
   * grid shows which authorization the month's work belongs to.
   */
  const chipTint = (event: CalendarEvent): string => {
    if (event.event_type !== 'touch_point') return 'bg-muted/60';
    if (event.status === 'completed') return 'bg-slate-100 text-slate-500';
    const phase = authPhaseOn(event.clients ?? null, event.start_time.slice(0, 10));
    return phase ? AUTH_PHASE_TINT[phase] : 'bg-amber-100 text-amber-900';
  };

  const dotColor = (event: CalendarEvent): string => {
    if (event.event_type !== 'touch_point') {
      return eventTypeColors[event.event_type ?? 'other'] ?? 'bg-slate-500';
    }
    if (event.status === 'completed') return 'bg-slate-400';
    const phase = authPhaseOn(event.clients ?? null, event.start_time.slice(0, 10));
    return phase ? AUTH_PHASE_DOT[phase] : 'bg-amber-500';
  };
  const eventTypeLabels: Record<string, string> = {
    'touch_point': 'Touchpoint',
  };

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 p-4 md:px-9 md:py-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="animate-rise text-2xl md:text-[32px] font-semibold tracking-tight text-foreground">Calendar</h1>
        </div>
        <div className="flex items-center gap-2">
          {showsScope && (
            <div className="flex rounded-lg bg-muted p-1" role="group" aria-label="Whose calendar">
              {(['mine', 'all'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={scope === s}
                  onClick={() => setScope(s)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-all ${
                    scope === s ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {s === 'mine' ? 'My caseload' : 'All staff'}
                </button>
              ))}
            </div>
          )}
          <Button onClick={() => setIsAddDialogOpen(true)} className="gap-2">
            <Plus className="w-4 h-4" />
            Add event
          </Button>
        </div>
      </div>

      {/* Find an event without knowing its month. */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search events by title or client name"
          className="pl-9"
          aria-label="Search events"
        />
        {search.trim().length >= 2 && (
          <div className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-md border bg-background shadow-lg">
            {searching ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">Searching</p>
            ) : !results || results.length === 0 ? (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                Nothing matches, within a year either way of today.
              </p>
            ) : (
              <ul className="divide-y">
                {results.map((e) => (
                  <li key={e.id}>
                    <button
                      onClick={() => goToEvent(e)}
                      className="flex w-full items-baseline gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60"
                    >
                      <span className="w-28 shrink-0 tabular-nums text-muted-foreground">
                        {format(new Date(e.start_time), 'EEE, MMM d yyyy')}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">{e.title}</span>
                      {eventTypeLabels[e.event_type] && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {eventTypeLabels[e.event_type]}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Side by side on a wide screen: the month on the left, today's
          schedule beside it. Stacked on a narrow one. */}
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
        {/* A day's events open over the calendar. */}
        <Card className="p-5 md:p-6">
          {/* Calendar Controls */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h2 key={format(currentDate, 'yyyy-MM')} className="animate-rise text-[22px] font-semibold text-foreground">
              {format(currentDate, 'MMMM yyyy')}
            </h2>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" className="h-9 w-9" onClick={handlePreviousMonth} aria-label="Previous month">
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button variant="outline" size="icon" className="h-9 w-9" onClick={handleNextMonth} aria-label="Next month">
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={handleToday}>
                Today
              </Button>
            </div>
          </div>

          {/* Calendar Grid */}
          <div className="space-y-2">
            {/* Day Headers */}
            <div className="grid grid-cols-7">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                <div key={day} className="py-2 text-center text-xs font-medium text-muted-foreground">
                  {day}
                </div>
              ))}
            </div>

            {/* Calendar Days */}
            <div key={format(currentDate, 'yyyy-MM')} className="grid animate-rise grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border">
              {days.map((day, idx) => {
                const dayEvents = getEventsForDay(day);
                const isCurrentMonth = isSameMonth(day, currentDate);
                const isSelected = isSameDay(day, selectedDate);
                const isTodayDate = isToday(day);

                return (
                  <div
                    key={idx}
                    role="button"
                    tabIndex={0}
                    onClick={() => openDay(day)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openDay(day);
                      }
                    }}
                    onDragOver={(e) => {
                      if (!draggingId) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDragOverDay(format(day, 'yyyy-MM-dd'));
                    }}
                    onDragLeave={() => setDragOverDay((d) => (d === format(day, 'yyyy-MM-dd') ? null : d))}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = draggingId ?? e.dataTransfer.getData('text/plain');
                      setDraggingId(null);
                      setDragOverDay(null);
                      if (id) rescheduleTouchpoint(id, day);
                    }}
                    className={`
                      relative flex min-h-[5.5rem] cursor-pointer flex-col gap-1 p-2 text-left transition-colors sm:min-h-[6.5rem]
                      ${isTodayDate ? 'bg-accent' : isCurrentMonth ? 'bg-card hover:bg-muted/50' : 'bg-muted/40 text-muted-foreground/70'}
                      ${isSelected ? 'z-10 ring-2 ring-inset ring-primary' : ''}
                      ${dragOverDay === format(day, 'yyyy-MM-dd') ? 'z-10 bg-primary/5 ring-2 ring-inset ring-primary/60' : ''}
                    `}
                  >
                    <span className={`flex items-center justify-between text-sm ${isTodayDate ? 'font-semibold text-primary' : ''}`}>
                      {format(day, 'd')}
                      {isTodayDate && <span className="text-[10px] font-medium uppercase tracking-wide">Today</span>}
                    </span>
                    <div className="flex flex-col gap-0.5 overflow-hidden">
                      {dayEvents.slice(0, 2).map((event) => (
                        <button
                          key={event.id}
                          draggable={event.event_type === 'touch_point'}
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', event.id);
                            e.dataTransfer.effectAllowed = 'move';
                            setDraggingId(event.id);
                          }}
                          onDragEnd={() => { setDraggingId(null); setDragOverDay(null); }}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEvent(event);
                          }}
                          className={`flex items-center gap-1 w-full text-left rounded px-1 py-0.5 text-[10px] leading-tight transition-opacity hover:opacity-80 ${chipTint(event)} ${
                            event.event_type === 'touch_point' ? 'cursor-grab active:cursor-grabbing' : ''
                          } ${draggingId === event.id ? 'opacity-40' : ''}`}
                          title={event.event_type === 'touch_point' ? `${event.title}: select to record, drag to reschedule` : event.title}
                        >
                          <span className="truncate">{event.title}</span>
                        </button>
                      ))}
                      {dayEvents.length > 2 && (
                        <span className="text-[10px] text-muted-foreground px-1">
                          +{dayEvents.length - 2} more
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Without this the colours are decoration. A touchpoint is
                coloured by the authorization paying for the day it sits on. */}
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t pt-3 text-[11px] text-muted-foreground">
              {(Object.keys(AUTH_PHASE_LABEL) as (keyof typeof AUTH_PHASE_LABEL)[]).map((p) => (
                <span key={p} className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${AUTH_PHASE_DOT[p]}`} />
                  {AUTH_PHASE_LABEL[p]}
                </span>
              ))}
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-slate-400" />
                Logged
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Not authorized
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-medical-blue" />
                Other events
              </span>
            </div>
          </div>
        </Card>
        </div>
        <div className="lg:sticky lg:top-4">
        {/* Today at a glance, without having to click today. */}
        <Card className="p-5">
            <div className="mb-4">
              <h3 className="text-[20px] font-semibold text-foreground">{format(new Date(), 'EEEE, MMM d')}</h3>
              <p className="text-sm text-muted-foreground">
                {todayEvents.length} {todayEvents.length === 1 ? 'appointment' : 'appointments'} today
              </p>
            </div>
            <div className="stagger space-y-2">
              {todayEvents.length > 0 ? (
                todayEvents.slice(todayPage * TODAY_PAGE, todayPage * TODAY_PAGE + TODAY_PAGE).map(event => (
                  <button
                    key={event.id}
                    onClick={() => openEvent(event)}
                    className="lift group relative w-full overflow-hidden rounded-lg bg-muted/60 py-3 pl-4 pr-3 text-left hover:bg-muted"
                  >
                    <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${dotColor(event)}`} />
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(event.start_time), 'h:mm a')} – {format(new Date(event.end_time), 'h:mm a')}
                    </p>
                    <p className="mt-0.5 text-[15px] font-semibold text-foreground">{event.title}</p>
                  </button>
                ))
              ) : (
                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-8 text-sm text-muted-foreground">
                  <CalendarCheck className="h-7 w-7 animate-float text-muted-foreground/60" strokeWidth={1.5} />
                  No events today.
                </div>
              )}

              {todayEvents.length > TODAY_PAGE && (
                <div className="flex items-center gap-2 pt-1 text-xs">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={todayPage === 0}
                    onClick={() => setTodayPage(p => Math.max(0, p - 1))}
                  >
                    Back
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={(todayPage + 1) * TODAY_PAGE >= todayEvents.length}
                    onClick={() => setTodayPage(p => p + 1)}
                  >
                    Next
                  </Button>
                  <span className="text-muted-foreground">
                    {todayPage * TODAY_PAGE + 1}–
                    {Math.min((todayPage + 1) * TODAY_PAGE, todayEvents.length)} of{' '}
                    {todayEvents.length}
                  </span>
                </div>
              )}
            </div>
        </Card>
        </div>

      </div>

      {/* A day's work, over the calendar rather than beside it. Closing it
          gives the month back in full. */}
      <Dialog open={dayOpen} onOpenChange={setDayOpen}>
        <DialogContent className="max-h-[80vh] max-w-lg overflow-y-auto">
          <DialogHeader className="text-left">
            {/* Room for the Add button and the dialog's own X beside it. */}
            <div className="flex items-start justify-between gap-3 pr-8">
              <div>
                <DialogTitle>{format(selectedDate, 'EEEE, MMMM d')}</DialogTitle>
                <DialogDescription>
                  {selectedDayEvents.length === 0
                    ? 'Nothing scheduled.'
                    : `${selectedDayEvents.length} ${selectedDayEvents.length === 1 ? 'entry' : 'entries'}`}
                </DialogDescription>
              </div>
              {(
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-1.5"
                  onClick={() => {
                    setDayOpen(false);
                    setIsAddDialogOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              )}
            </div>
          </DialogHeader>

          <div className="space-y-3">
            {selectedDayEvents.map((event) => (
              <div
                key={event.id}
                className="flex items-start gap-2 rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/30"
              >
                <button
                  onClick={() => {
                    setDayOpen(false);
                    openEvent(event);
                  }}
                  className="min-w-0 flex-1 space-y-2 text-left"
                >
                <div className="flex items-center gap-2">
                  <div className={`h-2 w-2 rounded-full ${dotColor(event)}`} />
                  <h4 className="text-sm font-medium">{event.title}</h4>
                  {eventTypeLabels[event.event_type] && (
                    <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[10px] font-medium text-teal-700">
                      {eventTypeLabels[event.event_type]}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {format(new Date(event.start_time), 'h:mm a')} –{' '}
                  {format(new Date(event.end_time), 'h:mm a')}
                </p>
                {event.clients && (
                  <p className="text-xs text-muted-foreground">
                    Client: {event.clients.first_name} {event.clients.last_name}
                  </p>
                )}
                {event.description && (
                  <p className="mt-1 text-xs text-muted-foreground">{event.description}</p>
                )}
                </button>

                {/* Only the auto-scheduled ones. Something a person put in the
                    calendar themselves is theirs to open and change, not to
                    lose to a button they were aiming near. */}
                {/* Opening a touchpoint records it; changing it is here. */}
                {event.event_type === 'touch_point' && event.status !== 'completed' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="shrink-0"
                    onClick={() => {
                      setDayOpen(false);
                      openEditDialog(event);
                    }}
                  >
                    Edit
                  </Button>
                )}
                {event.event_type === 'touch_point' && event.is_auto_generated && (
                  <button
                    onClick={() => askThenRemove(event)}
                    disabled={deleting}
                    aria-label={`Remove ${event.title}`}
                    title="Remove this touchpoint"
                    className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!visitPanel} onOpenChange={(o) => !o && setVisitPanel(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader className="text-left">
            <DialogTitle>
              {visitPanel?.clients ? `${visitPanel.clients.first_name} ${visitPanel.clients.last_name}` : visitPanel?.title}
            </DialogTitle>
            <DialogDescription>
              {visitPanel && `${format(new Date(visitPanel.start_time), 'EEEE, MMMM d')} · ${contactMethodLabel(visitPanel.modality ?? 'in_person')}`}
            </DialogDescription>
          </DialogHeader>
          {visitPanel && visitPanel.client_id && (
            <div className="space-y-3">
              {/* Start visit records the moment it is pressed, so it is offered
                  on the visit's own day only. A visit that already happened is
                  recorded with Record contact and the date it happened. */}
              {visitPanel.start_time.slice(0, 10) === todayAgency() && (visitPanel.modality ?? 'in_person') === 'in_person' && (
                <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <span className="text-sm font-medium">Visit</span>
                  <VisitButton clientId={visitPanel.client_id} eventId={visitPanel.id} className="h-9" />
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    const e = visitPanel;
                    setVisitPanel(null);
                    openEditDialog(e);
                  }}
                >
                  Edit
                </Button>
                <Button
                  onClick={() => {
                    const e = visitPanel;
                    setVisitPanel(null);
                    recordContact(e);
                  }}
                >
                  Record contact
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AddTouchpointDialog
        open={!!recording}
        onOpenChange={(o) => !o && setRecording(null)}
        context={recording}
        onSaved={() => {
          setRecording(null);
          fetchEvents();
        }}
      />

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this touchpoint?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.title} on{' '}
              {pendingDelete && format(new Date(pendingDelete.start_time), 'EEEE, MMMM d')}. The
              cycle may schedule another in its place if one is still owed.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={skipAsk} onCheckedChange={(v) => setSkipAsk(v === true)} />
            Don't ask me again
          </label>

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmRemove}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AddCalendarEventDialog
        open={isAddDialogOpen}
        onOpenChange={setIsAddDialogOpen}
        onEventAdded={fetchEvents}
        defaultDate={selectedDate}
      />

      <EditCalendarEventDialog
        open={isEditDialogOpen}
        onOpenChange={setIsEditDialogOpen}
        event={editingEvent}
        canDelete={isAdmin}
        onOpenClient={onOpenClient}
        onEventUpdated={fetchEvents}
      />
    </div>
  );
};
