// One client on the Clients page, as a square card: name and status, member ID,
// insurance, phone, case manager (admins), the authorization that is due next,
// and a menu for closing, reopening or restarting the case. The whole card
// opens the client.
import React from 'react';
import { AlertTriangle, Archive, ArrowRight, IdCard, MoreHorizontal, Phone, RotateCcw, ShieldCheck, User } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { isCaseClosed, isSetupComplete, missingSetupShort } from '@/lib/workflow';
import { cn } from '@/lib/utils';
import { clientListFacts, type Client } from '@/components/ClientCard';

/** Pill colors for the authorization's status. */
const PILL: Record<string, string> = {
  danger: 'bg-danger/10 text-danger',
  attention: 'bg-attention-soft text-attention',
  muted: 'bg-accent text-primary',
  done: 'bg-success-soft text-success',
};

const Pill: React.FC<{ className: string; dot?: string; children: React.ReactNode }> = ({ className, dot, children }) => (
  <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', className)}>
    {dot && <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', dot)} />}
    {children}
  </span>
);

const Fact: React.FC<{ icon: typeof IdCard; label: string; className?: string; children: React.ReactNode }> = ({ icon: Icon, label, className, children }) => (
  <div className="flex min-w-0 items-center gap-2.5 text-sm">
    <Icon className="h-[15px] w-[15px] shrink-0 text-muted-foreground" aria-hidden />
    <span className="sr-only">{label}: </span>
    <span className={cn('truncate', className ?? 'text-foreground/85')}>{children}</span>
  </div>
);

const shortDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

interface ClientListCardProps {
  client: Client;
  onSelect: (client: Client) => void;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  showManager?: boolean;
  assignedManagerName?: string | null;
  onCloseCase?: (client: Client) => void;
  onReopenCase?: (client: Client) => void;
  onRestart?: (client: Client) => void;
  acknowledgedEnds?: Set<string>;
  onAcknowledgeEnd?: (client: Client, endDate: string) => void;
}

export const ClientListCard: React.FC<ClientListCardProps> = ({
  client,
  onSelect,
  selectionMode = false,
  selected = false,
  onToggleSelect,
  showManager = false,
  assignedManagerName = null,
  onCloseCase,
  onReopenCase,
  onRestart,
  acknowledgedEnds,
  onAcknowledgeEnd,
}) => {
  const { restartPending, pendingNext, milestones, pendingApproval, latestEnd, authEnded } =
    clientListFacts(client, acknowledgedEnds);
  const name = `${client.first_name} ${client.last_name}`;
  const closed = isCaseClosed(client);

  // The authorization that matters now: the first one not finished, or the
  // last one when all are.
  const current = milestones.find((m) => !m.finished) ?? milestones[milestones.length - 1];
  const missing = !isSetupComplete(client) && !restartPending ? missingSetupShort(client) : [];

  const open = () => (selectionMode && onToggleSelect ? onToggleSelect(client.id) : onSelect(client));
  const hasMenu = !selectionMode && (onCloseCase || onReopenCase || onRestart);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      }}
      aria-label={`Open ${name}`}
      className={cn(
        'lift group flex cursor-pointer flex-col gap-3.5 rounded-2xl border bg-card px-5 py-[18px] shadow-[0_1px_3px_hsl(202_43%_19%/0.05)] transition-colors',
        'hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
        authEnded ? 'border-danger/40' : 'border-border',
        selected && 'border-primary bg-accent/50',
      )}
    >
      <div className="flex items-start gap-2">
        {selectionMode && (
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggleSelect?.(client.id)}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${name}`}
            className="mt-1"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] font-semibold text-foreground" title={name}>{name}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {closed ? (
              <Pill className="bg-muted text-muted-foreground">Closed</Pill>
            ) : restartPending ? (
              <Pill className="bg-attention-soft text-attention">Restart pending</Pill>
            ) : pendingApproval ? (
              <Pill className="bg-attention-soft text-attention">Pending approval</Pill>
            ) : (
              <Pill className="bg-success-soft text-success" dot="bg-success">
                {client.status === 'active' ? 'Active' : client.status}
              </Pill>
            )}
            {(client.billing_round ?? 1) > 1 && <Pill className="bg-muted text-muted-foreground">Round {client.billing_round}</Pill>}
            {missing.map((part) => (
              <Pill key={part} className="bg-attention-soft text-attention">{part.charAt(0).toUpperCase() + part.slice(1)}</Pill>
            ))}
            {pendingNext && (
              <Pill className="bg-danger/10 text-danger">
                <AlertTriangle className="h-3 w-3" /> Next action overdue
              </Pill>
            )}
          </div>
        </div>
        {hasMenu && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                onClick={(e) => e.stopPropagation()}
                className="-mr-1.5 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                aria-label={`More for ${name}`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              {onRestart && !closed && (
                <DropdownMenuItem onSelect={() => onRestart(client)}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  {restartPending ? 'Add start date' : 'Restart authorization'}
                </DropdownMenuItem>
              )}
              {onReopenCase && closed && (
                <DropdownMenuItem onSelect={() => onReopenCase(client)}>
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Reopen case
                </DropdownMenuItem>
              )}
              {onCloseCase && !closed && (
                <DropdownMenuItem onSelect={() => onCloseCase(client)} className="text-destructive focus:text-destructive">
                  <Archive className="mr-2 h-4 w-4" />
                  Close case
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="space-y-[7px]">
        <Fact icon={IdCard} label="Member ID">{client.member_id || '—'}</Fact>
        <Fact icon={ShieldCheck} label="Insurance">{client.insurance || '—'}</Fact>
        {client.phone && <Fact icon={Phone} label="Phone">{client.phone}</Fact>}
        {showManager && (
          <Fact icon={User} label="Case manager" className={assignedManagerName ? undefined : 'font-medium text-danger'}>
            {assignedManagerName ?? 'Unassigned'}
          </Fact>
        )}
      </div>

      <div className={cn('mt-auto flex items-center gap-2 rounded-xl px-3 py-2.5', authEnded ? 'bg-danger/10' : 'bg-muted/60')}>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-medium text-muted-foreground">Authorization</div>
          <div className="truncate text-[13px] font-medium text-foreground/85">
            {authEnded && latestEnd
              ? `Ended ${shortDate(new Date(`${latestEnd.slice(0, 10)}T00:00:00`))}`
              : current
                ? `${current.label} · ${shortDate(current.due)}`
                : 'No dates yet'}
          </div>
        </div>
        {authEnded && latestEnd
          ? onAcknowledgeEnd && !selectionMode && (
              <button
                type="button"
                className="shrink-0 rounded-full border border-danger/40 bg-card px-2.5 py-0.5 text-xs font-medium text-danger transition-colors hover:bg-danger/5"
                onClick={(e) => { e.stopPropagation(); onAcknowledgeEnd(client, latestEnd); }}
              >
                Acknowledge
              </button>
            )
          : current && <Pill className={PILL[current.status.tone ?? 'muted'] ?? PILL.muted}>{current.status.label}</Pill>}
      </div>

      {!selectionMode && (
        <div className="flex items-center justify-between text-[13px] font-semibold text-primary">
          Open client
          <ArrowRight className="nudge h-4 w-4" />
        </div>
      )}
    </div>
  );
};
