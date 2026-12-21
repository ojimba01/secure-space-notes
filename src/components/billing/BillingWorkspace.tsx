import { useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Check, ChevronLeft, ChevronRight, Pencil, PlayCircle, Undo2, UserRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { BILLING_UNCERTAIN, billingNotUpdated, explainError, withReference } from '@/lib/errorMessages';
import { BillingNotRebuiltError } from '@/hooks/useBilling';
import { useBilling, BillingClient, RECOVERY_WINDOW_DAYS } from '@/hooks/useBilling';
import { BillingCycle, isCycleResolved, daysToFinalDeadline, normalizeLevel, findPossibleDuplicates, needsExtensionReview, daysUntil150End, projected180Start, todayAgency } from '@/lib/billing';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { useIsSuperadmin } from '@/hooks/useIsSuperadmin';
import { ClientProfileDialog } from '@/components/billing/ClientProfileDialog';
import { CloseCaseDialog } from '@/components/CloseCaseDialog';
import { RevenueTab } from '@/components/billing/RevenueTab';
import { PaymentsTab } from '@/components/billing/PaymentsTab';
import { ProviderSetup } from '@/components/billing/ProviderSetup';
import { BillingDashboard } from '@/components/billing/BillingDashboard';
import { REVENUE_OPENED, START_BILLING_TOUR, START_REVENUE_TOUR } from '@/components/help/BillingTour';


const fmt = (d?: string | null) => d ? format(parseISO(d), 'MMM d, yyyy') : '—';
// A level of need is not needed to build cycles, only to price them.
const complete = (c: BillingClient) => c.status === 'active' && (!!c.auth_30_start || !!c.auth_150_start);

// Long lists are shown ten at a time so the page stays readable.
// The two short lists under the dashboard show 7 rows at a time.
const PAGE_SIZE = 7;
function Pager({page,setPage,total,label}:{page:number;setPage:(n:number)=>void;total:number;label:string}){
  const pages=Math.max(1,Math.ceil(total/PAGE_SIZE));
  if(total<=PAGE_SIZE) return null;
  const from=page*PAGE_SIZE+1, to=Math.min(total,(page+1)*PAGE_SIZE);
  return <div className="flex flex-wrap items-center justify-between gap-3 py-1">
    <span className="text-sm text-muted-foreground">Showing {from}–{to} of {total} {label}</span>
    <div className="flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={page===0} onClick={()=>setPage(page-1)}><ChevronLeft className="h-4 w-4"/></Button>
      <span className="text-sm text-muted-foreground">Page {page+1} of {pages}</span>
      <Button size="sm" variant="outline" disabled={page>=pages-1} onClick={()=>setPage(page+1)}><ChevronRight className="h-4 w-4"/></Button>
    </div>
  </div>;
}

// Cycles are built from an authorization start date — the initial 30-day one or
// the 150-day one. The level of need only prices them.

// Selected dropdown values get their own colour so the grid is readable at a glance.
const lonClass = (v: string) => (v === 'Low' ? 'border-emerald-300 bg-emerald-100 text-emerald-900' : v === 'High' ? 'border-purple-300 bg-purple-100 text-purple-900' : 'bg-white');


// Needs attention = an ended cycle whose 6-month final submission deadline is
// four weeks or less away and that is not approved or closed. Once that window
// has closed the money cannot be claimed at all, so it is no longer work: those
// cycles move to their own list rather than sitting in a queue asking for action.
/** The four steps of billing, in the order they are done. */
type Section = 'bill' | 'payments' | 'revenue';

/** How close a cycle is to the last day it can be filed. */
type Band = 'overdue' | 'week' | 'month' | 'later';
const bandOf = (days: number): Band =>
  days < 0 ? 'overdue' : days <= 7 ? 'week' : days <= 30 ? 'month' : 'later';




// Client names are piped in from the client record. They read as plain text and
// only become an input once pressed, so edits stay deliberate.

// Shows the cycle end date; press to reveal the start date.

const ProfileIconButton = ({ onClick, tour }: { onClick:()=>void; tour?:boolean }) => (
  <Button variant="outline" size="icon" aria-label="View profile" title="View profile" data-tour={tour?'profile-btn':undefined} className="h-7 w-7 shrink-0 rounded-full border-primary/40 text-primary hover:bg-primary/10" onClick={(e)=>{e.stopPropagation();onClick();}}>
    <UserRound className="h-4 w-4" />
  </Button>
);

// ---- Billing tutorial practice data -------------------------------------
// The tutorial never touches real records. While it runs, the workspace shows a
// single practice client with practice cycles, and every change stays in memory.
/** One numbered step in the billing nav. The number is the whole point: these
 *  are done in order, not picked between. */
const StepButton = ({ step, label, count, active, onClick, tour }: {
  step: number; label: string; count?: number; active: boolean; onClick: () => void; tour?: string;
}) => (
  <button
    type="button"
    data-tour={tour}
    aria-pressed={active}
    className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm transition-all ${active ? 'bg-card font-semibold text-foreground shadow-sm' : 'font-medium text-muted-foreground hover:text-foreground'}`}
    onClick={onClick}
  >
    <span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] font-semibold transition-colors ${active ? 'bg-primary text-primary-foreground' : 'bg-input text-muted-foreground'}`}>{step}</span>
    {label}
    {count !== undefined && count > 0 && (
      <span className="rounded-full bg-muted px-1.5 text-xs font-semibold text-muted-foreground">{count}</span>
    )}
  </button>
);


export function BillingWorkspace() {
  const { isSuperadmin } = useIsSuperadmin();

  const { loading, refresh: refreshBilling, clients: realClients, deletedClients: realDeleted, cycles: realCycles, updateClient, rebuildBilling, deleteClient, restoreClient, updateCycle: updateRealCycle } = useBilling();
  const [section,setSection]=useState<Section>('bill');
  useEffect(()=>{ if(section==='revenue') window.dispatchEvent(new Event(REVENUE_OPENED)); },[section]);
  const [closing,setClosing]=useState<{id:string;name:string}|null>(null);
  // The agency's own boxes are the same every time, so they start folded away.
  const [agencyOpen,setAgencyOpen]=useState(false);
  const [profileId,setProfileId]=useState<string|null>(null);
  const [practice,setPractice]=useState<{ clients: BillingClient[]; cycles: BillingCycle[] }|null>(null);
  const [practiceRevenueView,setPracticeRevenueView]=useState<'projection'|'recovery'>('projection');
  const [deleteTarget,setDeleteTarget]=useState<BillingClient|null>(null);
  const [duplicate,setDuplicate]=useState<{ row: BillingClient; match: BillingClient }|null>(null);

  // Practice data replaces the live lists while the tutorial is running.
  const clients = practice ? practice.clients : realClients;
  const cycles = practice ? practice.cycles : realCycles;
  const deletedClients = practice ? [] : realDeleted;

  // Practice-only writers. Nothing reaches the database.
  const practiceUpdateClient=async(id:string,patch:Partial<BillingClient>)=>{
    setPractice(p=>p?{...p,clients:p.clients.map(c=>c.id===id?{...c,...patch}:c)}:p);
  };
  const practiceUpdateCycle=async(id:string,patch:Partial<BillingCycle>)=>{
    setPractice(p=>p?{...p,cycles:p.cycles.map(c=>c.id===id?{...c,...patch}:c)}:p);
  };


  const cycleByClient = useMemo(()=>new Map(clients.map(c=>[c.id, cycles.filter(x=>x.client_id===c.id)])),[clients,cycles]);
  const eligible=clients.filter(complete);
  const extensionClients=useMemo(()=>eligible.filter(c=>needsExtensionReview(c)).sort((a,b)=>(daysUntil150End(a)??999)-(daysUntil150End(b)??999)),[eligible]);
  // Clients ready for billing except for the level of need. They can be finished
  // here and move straight into the lists above once the level is saved.
  const lonPending=useMemo(()=>clients.filter(c=>c.status==='active'&&(!!c.auth_30_start||!!c.auth_150_start)&&!normalizeLevel(c.level_of_need)),[clients]);



  const runDuplicateCheck=(id:string)=>{
    const row=clients.find(c=>c.id===id);
    if(!row) return;
    const match=findPossibleDuplicates(row,clients)[0];
    if(match) setDuplicate({ row, match });
  };
  // While the tutorial runs, every writer points at practice data only.
  const clientWriter = practice ? practiceUpdateClient : updateClient;
  const cycleWriter = practice ? practiceUpdateCycle : updateRealCycle;
  const saveClient=(id:string,p:Partial<BillingClient>)=>clientWriter(id,p)
    .then(()=>{toast.success(practice?'Saved to practice data only.':'Saved. Billing has been updated.'); if(!practice) runDuplicateCheck(id);})
    .catch(e=>reportClientSaveError(e));
  // The change itself may be saved while billing was not rebuilt from it;
  // the two are told apart, and only the rebuild is offered again.
  const reportClientSaveError=(e:unknown)=>{
    if(e instanceof BillingNotRebuiltError){
      const name=clients.find(c=>c.id===e.clientId);
      const who=name?`${name.first_name} ${name.last_name}`.trim():'The client';
      toast.error('Change saved, but billing was not updated',{
        description:withReference(billingNotUpdated(e.cause,'billing: rebuild after save',`${who}’s change is saved.`)),
        duration:Infinity,
        action:{label:'Try again',onClick:()=>{rebuildBilling(e.clientId).then(()=>toast.success('Billing updated')).catch(again=>reportClientSaveError(new BillingNotRebuiltError(e.clientId,again)));}},
      });
      return;
    }
    toast.error('Could not save the change',{description:withReference(explainError(e,{action:'billing: save client',permission:'Your account could not change this client. Send a Support request and give the reference below.',...BILLING_UNCERTAIN}))});
  };





  if (loading) return <Card className="p-8 text-muted-foreground">Loading billing information…</Card>;

  return <div className="space-y-4">


    <ClientProfileDialog clientId={practice?null:profileId} onClose={()=>setProfileId(null)} />

    {closing && <CloseCaseDialog
      open
      onOpenChange={(o)=>{ if(!o) setClosing(null); }}
      clientId={closing.id}
      clientName={closing.name}
      onClosed={()=>{ setClosing(null); refreshBilling(); }}
    />}

    <Dialog open={!!deleteTarget} onOpenChange={(o)=>!o&&setDeleteTarget(null)}>
      <DialogContent>
        <DialogHeader><DialogTitle>Delete {deleteTarget?.first_name} {deleteTarget?.last_name}?</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">This client will be removed from billing and the client list. You can recover them from Recently deleted for {RECOVERY_WINDOW_DAYS} days.</p>
        <DialogFooter>
          <Button variant="outline" onClick={()=>setDeleteTarget(null)}>Keep client</Button>
          <Button className="bg-red-600 text-white hover:bg-red-700" onClick={()=>{const t=deleteTarget; setDeleteTarget(null); if(!t) return; if(practice){ setPractice(p=>p?{...p,clients:p.clients.filter(c=>c.id!==t.id)}:p); toast.success('Practice row removed.'); return; } deleteClient(t.id).then(()=>toast.success('Client deleted. You can recover them for 30 days.')).catch(e=>toast.error(e.message));}}>Delete client</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={!!duplicate} onOpenChange={(o)=>!o&&setDuplicate(null)}>
      <DialogContent>
        <DialogHeader><DialogTitle>This client may already exist</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">
          {duplicate?.match.first_name} {duplicate?.match.last_name} is already in the system with a matching member ID or authorization number
          {duplicate?.match.member_id ? ` (${duplicate.match.member_id})` : ''}. Did you mean that client?
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={()=>setDuplicate(null)}>No, keep the new client</Button>
          <Button onClick={()=>{const id=duplicate?.match.id; setDuplicate(null); if(id) setProfileId(id);}}>Go to that client</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>


    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1">
        <StepButton step={1} label="Claims" active={section==='bill'} onClick={()=>setSection('bill')}/>
        <StepButton step={2} label="Payments" active={section==='payments'} onClick={()=>setSection('payments')}/>
        {isSuperadmin && <StepButton step={3} label="Revenue" tour="revenue-tab" active={section==='revenue'} onClick={()=>setSection('revenue')}/>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {section==='revenue'
          ? <Button size="sm" onClick={()=>window.dispatchEvent(new Event(START_REVENUE_TOUR))}>
              <PlayCircle className="mr-2 h-4 w-4"/>How to read revenue
            </Button>
          : section==='bill' && <Button size="sm" onClick={()=>window.dispatchEvent(new Event(START_BILLING_TOUR))}>
              <PlayCircle className="mr-2 h-4 w-4"/>How to bill
            </Button>}
        <Button variant="outline" size="sm" onClick={()=>setAgencyOpen(v=>!v)}>
          <Pencil className="mr-2 h-4 w-4"/>{agencyOpen?'Hide agency details':'Edit agency details'}
        </Button>
      </div>
    </div>
    {agencyOpen && <ProviderSetup/>}

    {section==='payments' ? <PaymentsTab clients={clients} cycles={cycles}/>
    : section==='revenue' ? <RevenueTab clients={clients} cycles={cycles} viewOverride={practice?practiceRevenueView:undefined} onViewChange={practice?setPracticeRevenueView:undefined}/>
    : <>
      <BillingDashboard clients={clients} cycles={cycles} updateCycle={cycleWriter}/>


      {/* The two short lists side by side on a wide screen; either alone takes the width. */}
      {(extensionClients.length>0 || lonPending.length>0) && <div className={`grid items-start gap-4 ${extensionClients.length>0 && lonPending.length>0 ? 'lg:grid-cols-2' : ''}`}>
      {extensionClients.length>0 && <ExtensionQueue clients={extensionClients} save={saveClient} openProfile={setProfileId}/>}
      {lonPending.length>0 && <LonQueue clients={lonPending} save={saveClient} openProfile={setProfileId}/>}
      </div>}
      {deletedClients.length>0 && <Card className="p-4">
        <h3 className="font-semibold">Recently deleted</h3>
        <p className="mt-1 text-sm text-muted-foreground">Deleted clients can be recovered for {RECOVERY_WINDOW_DAYS} days.</p>
        <div className="mt-3 divide-y rounded-md border">
          {deletedClients.map(c=><div key={c.id} className="flex items-center justify-between gap-3 p-3 text-sm">
            <span><b>{c.first_name} {c.last_name}</b><span className="text-muted-foreground"> · deleted {c.deleted_at?format(new Date(c.deleted_at),'MMM d, yyyy'):'—'}</span></span>
            <Button size="sm" variant="outline" onClick={()=>restoreClient(c.id).then(()=>toast.success('Client recovered.')).catch(e=>toast.error(e.message))}><Undo2 className="mr-2 h-4 w-4"/>Recover</Button>
          </div>)}
        </div>
      </Card>}
    </>}
  </div>;
}

// Clients with an HSP approval start date but no level of need. Saving the level
// here creates their billing cycles, which moves them into the lists above.
function LonQueue({clients,save,openProfile}:{clients:BillingClient[];save:(id:string,p:Partial<BillingClient>)=>void;openProfile:(id:string)=>void}){
  const [picked,setPicked]=useState<Record<string,string>>({});
  const [page,setPage]=useState(0);
  const pages=Math.max(1,Math.ceil(clients.length/PAGE_SIZE));
  useEffect(()=>{ if(page>pages-1) setPage(pages-1); },[page,pages]);
  const rows=clients.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  return <Card className="overflow-hidden border-amber-300">
    <div className="border-b bg-amber-50 p-4">
      <h3 className="font-semibold text-amber-900">Add a level of need ({clients.length})</h3>
    </div>
    <div className="divide-y">{rows.map(c=><div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
      <div className="flex items-center gap-2">
        <ProfileIconButton onClick={()=>openProfile(c.id)}/>
        <b>{c.first_name} {c.last_name}</b>
        <span className="text-muted-foreground">· HSP approval start {fmt(c.auth_150_start)}</span>
      </div>
      <div className="flex items-center gap-2">
        <Select value={picked[c.id]} onValueChange={v=>setPicked(p=>({...p,[c.id]:v}))}>
          <SelectTrigger className={`h-9 w-32 font-medium ${lonClass(picked[c.id] ?? '')}`}><SelectValue placeholder="Level of need"/></SelectTrigger>
          <SelectContent><SelectItem value="Low">Low</SelectItem><SelectItem value="High">High</SelectItem></SelectContent>
        </Select>
        <Button size="sm" className="bg-indigo-600 text-white hover:bg-indigo-700" disabled={!picked[c.id]} onClick={()=>save(c.id,{level_of_need:picked[c.id]})}>Save</Button>
      </div>
    </div>)}</div>
    <div className="border-t px-3"><Pager page={page} setPage={setPage} total={clients.length} label="clients"/></div>
  </Card>;
}



// Clients whose 150-day authorization ends soon and still need a decision on
// the 180-day extension.
function ExtensionQueue({clients,save,openProfile}:{clients:BillingClient[];save:(id:string,p:Partial<BillingClient>)=>void;openProfile:(id:string)=>void}){
  const [numbers,setNumbers]=useState<Record<string,string>>({});
  const [page,setPage]=useState(0);
  const pages=Math.max(1,Math.ceil(clients.length/PAGE_SIZE));
  useEffect(()=>{ if(page>pages-1) setPage(pages-1); },[page,pages]);
  const rows=clients.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  return <Card className="overflow-hidden border-amber-300">
    <div className="border-b bg-amber-50 p-4">
      <h3 className="font-semibold text-amber-900">Confirm a 180-day extension ({clients.length})</h3>
    </div>
    <div className="divide-y">{rows.map(c=>{
      const days=daysUntil150End(c)??0;
      const start=projected180Start(c.auth_150_start);
      return <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
        <div className="min-w-0">
          <div className="flex items-center gap-2"><ProfileIconButton onClick={()=>openProfile(c.id)}/><b>{c.first_name} {c.last_name}</b></div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            150-day end {fmt(c.auth_150_end)} · <span className={`font-medium ${days<0?'text-red-700':days<=14?'text-amber-700':''}`}>{days<0?`${Math.abs(days)} day${Math.abs(days)===1?'':'s'} past`:days===0?'Ends today':`${days} day${days===1?'':'s'} left`}</span> · 180-day start {fmt(start)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Input className="h-9 w-36 bg-white" placeholder="180-day auth number" aria-label={`180-day auth number for ${c.first_name} ${c.last_name}`} value={numbers[c.id] ?? c.auth_180_number ?? ''} onChange={e=>setNumbers(n=>({...n,[c.id]:e.target.value}))}/>
          <Button size="icon" className="h-9 w-9 bg-emerald-600 text-white hover:bg-emerald-700" title="Approved" aria-label={`180-day extension approved for ${c.first_name} ${c.last_name}`} onClick={()=>save(c.id,{auth_180_approved:true,auth_180_number:(numbers[c.id] ?? c.auth_180_number ?? '')||null})}><Check className="h-5 w-5"/></Button>
          <Button size="icon" className="h-9 w-9 bg-red-600 text-white hover:bg-red-700" title="Not approved" aria-label={`180-day extension not approved for ${c.first_name} ${c.last_name}`} onClick={()=>save(c.id,{auth_180_approved:false})}><X className="h-5 w-5"/></Button>
        </div>
      </div>;
    })}</div>
    <div className="border-t px-3"><Pager page={page} setPage={setPage} total={clients.length} label="clients"/></div>
  </Card>;
}


// Column filter: the header shows a small caret; the options only appear once it is pressed.



