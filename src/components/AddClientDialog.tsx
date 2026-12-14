import React, { useState, useEffect, useRef } from 'react';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useAuth } from '@/components/AuthProvider';
import { supabase } from '@/integrations/supabase/client';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { fetchActiveCaseManagers, caseManagerName, CaseManagerOption } from '@/lib/billingSync';
import { syncAuthorizationsFromLegacyColumns, resyncDerivedSchedules } from '@/lib/authorizations';
import { regenerateTouchpointsForStaff } from '@/lib/touchpoints';
import { MCO_OPTIONS, hspDueDateFor, addDays } from '@/lib/billing';
import { parseReferralText, readReferral, referralFill, type ReferralDetails } from '@/lib/referralReading';
import { useEffectiveProfileId } from '@/hooks/useEffectiveProfileId';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { FileUp, Loader2, PhoneCall, PhoneMissed } from 'lucide-react';
import { clientWithMemberId, logIntakeCall, type MemberIdMatch } from '@/lib/intakeCalls';
import { MemberIdTakenNotice } from '@/components/MemberIdTakenNotice';
import {
  applyIntake,
  authorizationFromReadings,
  nameFromReadings,
  toNameCase,
  proposeFromReadings,
  readDroppedDocuments,
  type DocumentReading,
} from '@/lib/documentIntake';
import { enteredDateProblems } from '@/lib/dateSanity';
import { explainError, isSignInError, outcomeUnknown, withReference } from '@/lib/errorMessages';
import { ToastAction } from '@/components/ui/toast';
import { withFreshSession } from '@/lib/freshSession';
import { deleteClientDraft, loadClientDraft, saveClientDraft } from '@/lib/clientDrafts';

const LON_OPTIONS = ['Low Level', 'High Level'] as const;



const NJ_COUNTIES = [
  'Atlantic', 'Bergen', 'Burlington', 'Camden', 'Cape May', 'Cumberland',
  'Essex', 'Gloucester', 'Hudson', 'Hunterdon', 'Mercer', 'Middlesex',
  'Monmouth', 'Morris', 'Ocean', 'Passaic', 'Salem', 'Somerset',
  'Sussex', 'Union', 'Warren',
] as const;

/** The date boxes on this form, named as the form labels them. */
const DATE_BOX_LABELS: Record<string, string> = {
  date_of_birth: 'Date of Birth',
  intake_date: 'Intake Date',
  auth_30_start: '30-Day Start Date (IAT)',
  auth_150_start: '150-Day Start',
  auth_180_start: '180-Day Start',
};

/** Database columns that are a box on this form, for a refused empty value. */
const COLUMN_BOX_LABELS: Record<string, string> = {
  first_name: 'First Name',
  last_name: 'Last Name',
};

const clientSchema = z.object({
  first_name: z.string().trim().min(1, 'Type the client’s first name.').max(100),
  last_name: z.string().trim().min(1, 'Type the client’s last name.').max(100),
  email: z.string().trim().email('Type a full email address, such as name@example.com.').max(255).optional().or(z.literal('')),
  phone: z.string().trim().max(100).optional(),
  address: z.string().trim().max(500).optional(),
  member_id: z.string().trim().max(50).optional(),
  medicaid_id: z.string().trim().max(50).optional(),
  insurance: z.string().trim().max(50).optional(),
  level_of_need: z.string().trim().max(50).optional(),
  lon_score: z.string().trim().max(3).optional(),
  county: z.string().trim().max(50).optional(),
  mco_housing_manager: z.string().trim().max(200).optional(),
  date_of_birth: z.string().optional(),
  intake_date: z.string().optional(),
  hsp_due_date: z.string().optional(),
  auth_30_number: z.string().trim().max(100).optional(),
  auth_30_start: z.string().optional(),
  auth_30_end: z.string().optional(),
  auth_150_number: z.string().trim().max(100).optional(),
  auth_150_start: z.string().optional(),
  auth_150_end: z.string().optional(),
  auth_180_number: z.string().trim().max(100).optional(),
  auth_180_start: z.string().optional(),
  auth_180_end: z.string().optional(),
  closed_date: z.string().optional(),
  reason_closed: z.string().trim().max(100).optional(),
  assigned_employee_id: z.string().optional(),
  notes: z.string().trim().max(2000).optional(),
});


type ClientFormData = z.infer<typeof clientSchema>;

interface AddClientDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * `created` names the client that was just added, so the caller can carry on
   * with them — recording a touchpoint, for instance, which needs a client
   * that exists.
   */
  onClientAdded: (
    created?: { id: string; name: string; levelOfNeed: string | null },
    /** Where to take the person next, when they asked to go somewhere. */
    next?: 'intake' | 'forms',
  ) => void;
  /** Called instead of onClientAdded when the touchpoint button was used. */
  onAddTouchpoint?: (created: { id: string; name: string; levelOfNeed: string | null }) => void;
  /** The client did not answer the intake call: report it instead (src/lib/intakeCalls.ts). */
  onNoAnswer?: () => void;
}

export const AddClientDialog: React.FC<AddClientDialogProps> = ({
  open,
  onOpenChange,
  onClientAdded,
  onAddTouchpoint,
  onNoAnswer,
}) => {
  const { user } = useAuth();
  // Anyone can add a client; staff add to their own caseload, admins choose.
  const { isAdmin } = useIsAdmin();
  const { toast } = useToast();
  const profileId = useEffectiveProfileId();
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** The member ID typed in already belongs to a client. */
  const [taken, setTaken] = useState<{ memberId: string; match: MemberIdMatch | null } | null>(null);
  const [caseManagers, setCaseManagers] = useState<CaseManagerOption[]>([]);
  /**
   * Documents first, because the answers are usually already in a folder.
   * Typing a member ID that a PDF is holding is work nobody needs to do.
   */
  const [step, setStep] = useState<'how' | 'answered' | 'documents' | 'form'>('how');
  /**
   * The intake call, asked first: answered, or (for an administrator assigning
   * a client) not made yet. Saved on the client (intake_call_status).
   */
  const [callAnswered, setCallAnswered] = useState<boolean>(true);
  const [ocrFor, setOcrFor] = useState<string | null>(null);
  const [readings, setReadings] = useState<DocumentReading[]>([]);
  /** What each file says as a referral, by file name: the Intake calls reader. */
  const [referrals, setReferrals] = useState<Record<string, ReferralDetails>>({});
  const [reading, setReading] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  /** A saved draft of this form is open (src/lib/clientDrafts.ts). */
  const [hasDraft, setHasDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  useEffect(() => {
    if (open) {
      fetchActiveCaseManagers().then(setCaseManagers).catch(() => setCaseManagers([]));
      setStep('how');
      setCallAnswered(true);
      setReadings([]);
      setReferrals({});
      setHasDraft(false);
      // A saved draft opens straight on the form, as it was left.
      if (user?.id) {
        void loadClientDraft(user.id).then((draft) => {
          if (!draft) return;
          form.reset({ ...form.formState.defaultValues, ...draft.values });
          setCallAnswered(draft.callAnswered);
          setReadings(draft.readings);
          setHasDraft(true);
          // Documents only: back to them, to drop in more or go on to the form.
          setStep(Object.keys(draft.values).length ? 'form' : 'documents');
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.id]);

  /** Keep what is entered, whatever it is, without adding the client. */
  const saveDraft = async () => {
    if (!user?.id) return;
    setSavingDraft(true);
    try {
      await saveClientDraft(user.id, form.getValues(), callAnswered, readings);
      toast({ title: 'Draft saved' });
      onOpenChange(false);
    } catch (err) {
      toast({ title: 'Could not save the draft', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    } finally {
      setSavingDraft(false);
    }
  };

  const deleteDraft = async () => {
    if (!user?.id) return;
    try {
      await deleteClientDraft(user.id);
      setHasDraft(false);
      form.reset();
      setReadings([]);
      setStep('how');
      toast({ title: 'Draft deleted' });
    } catch (err) {
      toast({ title: 'Could not delete the draft', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };

  /**
   * Read what was dropped in and put it into the form.
   *
   * Straight into the fields rather than a separate confirmation list: the
   * form is already the place where every one of these values is checked and
   * corrected, so a review step before it would ask the same question twice.
   */
  const takeDocuments = async (files: File[]) => {
    if (!files.length) return;
    setReading(`Reading 0 of ${files.length}`);
    try {
      const result = await readDroppedDocuments(files, (done, total) =>
        setReading(`Reading ${done} of ${total}`),
      );
      setReadings((r) => [...r, ...result]);
      await readAsReferrals(result);
    } catch (err: any) {
      toast({ title: 'Could not read those', description: err.message, variant: 'destructive' });
    } finally {
      setReading('');
    }
  };

  /**
   * Read each file as a referral too, the way Intake calls does: printed PDFs,
   * scans once they are read, and Word files, which the reader above skips.
   */
  const readAsReferrals = async (rs: DocumentReading[]) => {
    const found: Record<string, ReferralDetails> = {};
    for (const r of rs) {
      try {
        if (/\.docx?$/i.test(r.file.name)) found[r.file.name] = await readReferral(r.file);
        // A fillable PDF's printed text is its blank questions, not answers:
        // read as a referral, "Address" would take the next heading.
        else if (r.text?.trim() && !Object.values(r.fromFormFields).some(Boolean)) {
          found[r.file.name] = parseReferralText(r.text);
        }
      } catch {
        // A file that cannot be read as a referral fills nothing.
      }
    }
    if (Object.keys(found).length) setReferrals((prev) => ({ ...prev, ...found }));
  };

  /** Read one picture-only document properly, and keep its result. */
  const readOne = async (target: DocumentReading) => {
    setOcrFor(target.file.name);
    try {
      const [reread] = await readDroppedDocuments([target.file], undefined, {}, { ocr: true });
      if (reread) {
        setReadings((rs) => rs.map((r) => (r.file.name === target.file.name ? reread : r)));
        await readAsReferrals([reread]);
      }
    } catch (err: any) {
      toast({ title: 'Could not read it', description: err.message, variant: 'destructive' });
    } finally {
      setOcrFor(null);
    }
  };

  /**
   * Put what the documents gave up into the form, then let it be corrected.
   *
   * Only what the PDFs' own form fields held. A date read off printed text is
   * right about 1% of the time on these forms, and a wrong date of birth typed
   * into a form somebody is about to save is worse than an empty box.
   */
  /**
   * Pictures nobody has tried to read yet.
   *
   * Trying is what clears it, not succeeding: a scan that holds nothing
   * readable would otherwise block the form for good.
   */
  const unreadPictures = readings.filter((r) => !r.hasText && !r.error && !r.ocrApplied).length;

  const enterTheRest = () => {
    const { proposals } = proposeFromReadings(readings, {}, { onlyFormFields: true });
    const byColumn: Record<string, string> = {};
    for (const p of proposals) byColumn[p.column] = p.value;
    for (const [column, value] of Object.entries(byColumn)) {
      form.setValue(column as keyof ClientFormData, value as never);
    }

    // An approval letter carries the period the whole schedule is counted
    // from. It was being read and dropped.
    const auth = authorizationFromReadings(readings);
    if (auth) {
      form.setValue(`${auth.prefix}_start` as keyof ClientFormData, auth.start as never);
      if (auth.number) {
        form.setValue(`${auth.prefix}_number` as keyof ClientFormData, auth.number as never);
      }
    }

    const name = nameFromReadings(readings);
    if (name) {
      // Documents write a name either way round. A comma is the tell.
      const [first, last] = name.includes(',')
        ? [name.split(',')[1]?.trim() ?? '', name.split(',')[0]?.trim() ?? '']
        : [name.split(/\s+/)[0] ?? '', name.split(/\s+/).slice(1).join(' ')];
      if (first) form.setValue('first_name', toNameCase(first));
      if (last) form.setValue('last_name', toNameCase(last));
    }

    // What the referrals say fills the boxes that are still empty.
    const fill = referralFill(Object.values(referrals), form.getValues() as Record<string, string>);
    for (const [column, value] of Object.entries(fill)) {
      form.setValue(column as keyof ClientFormData, value as never);
    }
    setStep('form');
  };

  /** The member ID belongs to a client already: the uploaded documents go on that client. */
  const fileOnExisting = async (clientId: string, clientName: string) => {
    if (!profileId) return;
    try {
      const { filed, failed } = await applyIntake(clientId, profileId, readings, {});
      if (filed) toast({ title: `Documents added to ${clientName}` });
      if (failed.length) {
        toast({ title: `${failed.length} document${failed.length === 1 ? '' : 's'} not added`, description: failed.map((f) => f.name).join(', '), variant: 'destructive' });
      }
    } catch (err) {
      toast({ title: 'Could not add the documents', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    }
  };

  const form = useForm<ClientFormData>({
    resolver: zodResolver(clientSchema),
    defaultValues: {
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      address: '',
      member_id: '',
      medicaid_id: '',
      insurance: '',
      level_of_need: '',
      lon_score: '',
      county: '',
      mco_housing_manager: '',
      date_of_birth: '',
      intake_date: '',
      hsp_due_date: '',
      auth_30_number: '',
      auth_30_start: '',
      auth_30_end: '',
      auth_150_number: '',
      auth_150_start: '',
      auth_150_end: '',
      auth_180_number: '',
      auth_180_start: '',
      auth_180_end: '',
      closed_date: '',
      reason_closed: '',
      assigned_employee_id: '',
      notes: '',
    },
  });


  /** Only United assigns a housing specialist, so only United is asked for one. */
  const insuranceValue = form.watch('insurance');
  const auth30Start = form.watch('auth_30_start');
  const derivedHspDue = hspDueDateFor(auth30Start || null);
  const isUnited = (insuranceValue ?? '').toLowerCase().includes('united');

  /**
   * The client is saved, but its authorizations, billing periods and
   * touchpoints were not set up from the dates. Try again runs the same two
   * steps. When the failure leaves it unknown whether they ran, the person
   * checks billing first. Saving the client again from its record
   * does not run them when no date changed, so that is not offered.
   */
  const reportScheduleNotSetUp = (clientId: string, name: string, err: unknown, documentsToo = false) => {
    const explained = explainError(err, { action: 'add client: set up schedule' });
    toast({
      title: 'Client added, but billing and touchpoints were not set up',
      description: withReference({
        ...explained,
        message: `${name} is saved. Their billing periods and touchpoints were not set up from the dates. ${
          outcomeUnknown(explained.kind)
            ? 'The app cannot tell whether they were partly set up. Open the client and check their billing periods before you press Try again.'
            : 'Press Try again.'
        }${
          documentsToo ? ' The documents you added were not filed either. Add them from the client’s Forms tab.' : ''
        }`,
      }),
      variant: 'destructive',
      duration: Infinity,
      action: (
        <ToastAction
          altText="Try again"
          onClick={async () => {
            try {
              await syncAuthorizationsFromLegacyColumns(clientId);
              await resyncDerivedSchedules(clientId);
              toast({ title: 'Billing and touchpoints set up', description: `${name} is ready.` });
            } catch (again) {
              reportScheduleNotSetUp(clientId, name, again);
            }
          }}
        >
          Try again
        </ToastAction>
      ),
    });
  };

  const handleSubmit = async (
    data: ClientFormData,
    then: 'touchpoint' | 'intake' | 'forms' | null = null,
  ) => {
    // Impossible dates are marked under their own boxes, and the first one
    // gets the cursor. What was typed stays as it is.
    const dateProblems = enteredDateProblems(
      Object.fromEntries(Object.keys(DATE_BOX_LABELS).map((k) => [k, (data as Record<string, unknown>)[k] || null])),
      undefined,
      DATE_BOX_LABELS,
    );
    if (dateProblems.length) {
      for (const p of dateProblems) {
        form.setError(p.field as keyof ClientFormData, { type: 'date', message: p.message });
      }
      form.setFocus(dateProblems[0].field as keyof ClientFormData);
      toast({
        title: 'Could not add the client',
        description: dateProblems.length === 1
          ? dateProblems[0].message
          : `${dateProblems.length} dates need correcting. Each one is marked in red under its box.`,
        variant: 'destructive',
      });
      return;
    }
    setIsSubmitting(true);
    setTaken(null);
    
    try {
      // Default to current user's profile if no case manager selected
      const { data: profile } = await supabase
        .from('profiles')
        .select('id')
        .eq('user_id', user?.id)
        .single();

      const assignedId = !isAdmin
        ? profile?.id ?? null
        : data.assigned_employee_id && data.assigned_employee_id !== '__none__'
          ? data.assigned_employee_id
          : data.assigned_employee_id === '__none__'
            ? null
            : // Their own caseload when they are a case manager; a superadmin
              // is not one, so the client stays unassigned.
              caseManagers.some((cm) => cm.id === profile?.id)
              ? profile!.id
              : null;

      const clientData = {
        first_name: data.first_name,
        last_name: data.last_name,
        email: data.email || null,
        phone: data.phone || null,
        address: data.address || null,
        member_id: data.member_id || null,
        medicaid_id: data.medicaid_id || null,
        insurance: data.insurance || null,
        level_of_need: data.level_of_need || null,
        lon_score: data.lon_score ? Number(data.lon_score) : null,
        county: data.county || null,
        date_of_birth: data.date_of_birth || null,
        intake_date: data.intake_date || undefined,
        // The IAT start and the 30-day authorization start are the same
        // day. Asked for once, stored in both, so the milestone displays
        // that read iat_date keep working.
        iat_date: data.auth_30_start || null,
        hsp_due_date: hspDueDateFor(data.auth_30_start || null),
        auth_30_number: data.auth_30_number || null,
        auth_30_start: data.auth_30_start || null,
        // The authorization still runs its full 30 days for billing, even
        // though the plan is due on the 25th. Derived, not asked for.
        auth_30_end: data.auth_30_start ? addDays(data.auth_30_start, 29) : null,
        auth_150_number: data.auth_150_number || null,
        auth_150_start: data.auth_150_start || null,
        auth_150_end: data.auth_150_start ? addDays(data.auth_150_start, 149) : null,
        auth_180_number: data.auth_180_number || null,
        auth_180_start: data.auth_180_start || null,
        auth_180_end: data.auth_180_start ? addDays(data.auth_180_start, 179) : null,
        closed_date: data.closed_date || null,
        reason_closed: data.reason_closed || null,
        notes: data.notes || null,
        assigned_employee_id: assignedId,
        // Waiting for the intake call, or reached on this one.
        intake_call_status: callAnswered ? 'reached' : 'awaiting',
        intake_call_assigned_at: callAnswered ? null : new Date().toISOString(),
        ...(isUnited ? { mco_housing_manager: data.mco_housing_manager || null } : {}),
        // Place the record in the lifecycle from the authorizations entered.
        workflow_stage: data.auth_150_start
          ? 'active_authorization'
          : data.auth_30_start
            ? 'initial_30_active'
            : 'initial_auth_pending',
      };


      const { data: inserted, error } = await withFreshSession(async () => {
        const result = await supabase
          .from('clients')
          .insert([clientData])
          .select('id')
          .single();
        // A run-out sign-in is renewed once and the insert tried again; it
        // wrote nothing the first time.
        if (result.error && isSignInError(result.error)) throw result.error;
        return result;
      });

      if (error) {
        // Member IDs are unique: say who has it, not the database's words.
        if (error.code === '23505' && data.member_id) {
          setTaken({ memberId: data.member_id, match: await clientWithMemberId(data.member_id) });
          return;
        }
        throw error;
      }

      // The answered call is the first one on the client's record.
      if (callAnswered && inserted?.id && profileId) {
        await logIntakeCall(inserted.id, profileId, 'answered').catch(() => {});
      }

      // Authorization dates entered here have to reach both places: the
      // history in client_authorizations, and the billing cycles and
      // touchpoints derived from them. Doing one without the other is the
      // single most repeated source of defects in this app, so both helpers
      // are called, in this order, exactly as everywhere else.
      // Only one popup shows at a time, so a failure here is reported last,
      // after the documents step, where nothing can cover its Try again.
      let scheduleError: unknown = null;
      let scheduleFailed = false;
      if (inserted?.id) {
        try {
          await syncAuthorizationsFromLegacyColumns(inserted.id);
          await resyncDerivedSchedules(inserted.id);
        } catch (err) {
          scheduleError = err;
          scheduleFailed = true;
        }
        // Spread the new client into the assigned case manager's existing
        // schedule rather than leaving it bunched.
        if (assignedId) {
          try {
            await regenerateTouchpointsForStaff(assignedId);
          } catch {
            // Their other clients keep the schedule they already had.
          }
        }
      }



      // The client exists now, so the draft it was saved as goes.
      if (user?.id) await deleteClientDraft(user.id).catch(() => {});
      setHasDraft(false);

      // Only one popup shows at a time: a schedule that was not set up must
      // not be replaced by "Client added". Its own popup says the client is saved.
      if (!scheduleFailed) {
        toast({
          title: 'Client added',
          description: `${data.first_name} ${data.last_name} is now on the client list.`,
        });
      }

      // The documents that filled this form belong on the client they made.
      // A failure here must not lose the client that was just created, so it
      // is reported and the rest carries on.
      let documentsFailed = false;
      if (readings.length && profileId) {
        try {
          await applyIntake(inserted.id, profileId, readings, {});
        } catch (err) {
          documentsFailed = true;
          if (!scheduleFailed) toast({
            title: 'Client added, but the documents were not added to Forms',
            description: withReference({
              ...explainError(err, { action: 'add client: file documents' }),
              message: 'The client is saved. The documents you added were not filed under Forms. Open the client and add them from the Forms tab.',
            }),
            variant: 'destructive',
          });
        }
      }

      if (scheduleFailed) {
        reportScheduleNotSetUp(inserted.id, `${data.first_name} ${data.last_name}`.trim(), scheduleError, documentsFailed);
      }

      const created = {
        id: inserted.id,
        name: `${data.first_name} ${data.last_name}`.trim(),
        levelOfNeed: data.level_of_need || null,
      };

      onOpenChange(false);
      form.reset();
      if (then === 'touchpoint' && onAddTouchpoint) onAddTouchpoint(created);
      else onClientAdded(created, then === 'intake' || then === 'forms' ? then : undefined);
    } catch (error) {
      const explained = explainError(error, {
        action: 'add client',
        permission: 'Your account could not add this client. Send a Support request and give the reference below.',
        // The insert's answer was lost: the client may exist now. Adding
        // again could make a second record, so the person checks first.
        network: 'The app did not get an answer from the server, so it cannot tell whether the client was added. Check your internet connection. Then search for the client on the Clients page in another tab before you add them again. What you entered is still here.',
        unknown: 'Something went wrong, and the app could not tell whether the client was added. Search for the client on the Clients page in another tab before you add them again. What you entered is still here.',
        fields: COLUMN_BOX_LABELS,
        constraints: {
          clients_case_number_key: 'Another client already has this Member ID. Check the Member ID, or open the client who already has it.',
        },
      });
      if (explained.column) {
        form.setError(explained.column as keyof ClientFormData, { type: 'server', message: explained.message });
        form.setFocus(explained.column as keyof ClientFormData);
      }
      toast({
        title: 'Could not add the client',
        description: withReference(explained),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Client</DialogTitle>
        </DialogHeader>

        <input
          ref={fileInput}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            takeDocuments(files);
          }}
        />

        {step === 'how' ? (
          <div className="space-y-4 py-2">
            <p className="text-base font-medium">How are you adding this client?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                className="h-14"
                onClick={() => {
                  setCallAnswered(false);
                  setStep('documents');
                }}
              >
                <FileUp className="mr-2 h-4 w-4" />
                Upload referral form
              </Button>
              <Button type="button" variant="outline" className="h-14" onClick={() => setStep('answered')}>
                <PhoneCall className="mr-2 h-4 w-4" />
                I called the client
              </Button>
            </div>
          </div>
        ) : step === 'answered' ? (
          <div className="space-y-4 py-2">
            <p className="text-base font-medium">Did the client answer your call?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                className="h-12"
                onClick={() => {
                  setCallAnswered(true);
                  setStep('documents');
                }}
              >
                <PhoneCall className="mr-2 h-4 w-4" />
                Yes
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-12 border-amber-400"
                onClick={() => {
                  onOpenChange(false);
                  onNoAnswer?.();
                }}
              >
                <PhoneMissed className="mr-2 h-4 w-4 text-amber-600" />
                No
              </Button>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => setStep('how')}>
              Back
            </Button>
          </div>
        ) : step === 'documents' ? (
          <div className="space-y-4">
            {/* The drop zone stays. Documents pile up under it, so a folder
                goes in one at a time without the screen changing underneath. */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                takeDocuments([...e.dataTransfer.files]);
              }}
              className={`flex flex-col items-center gap-3 rounded-md border-2 border-dashed p-8 text-center ${
                dragging ? 'border-primary bg-primary/5' : 'border-muted-foreground/30'
              }`}
            >
              {reading ? (
                <>
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                  <p className="text-sm">{reading}</p>
                </>
              ) : (
                <>
                  <FileUp className="h-6 w-6 text-muted-foreground" />
                  <p className="text-sm font-medium">
                    {readings.length
                      ? 'Drop another intake document here.'
                      : "Drop this client's intake documents here and the form fills itself."}
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                    Choose files
                  </Button>
                </>
              )}
            </div>

            {readings.length > 0 && (
              <div className="divide-y rounded-md border">
                {readings.map((r) => (
                  <div key={r.file.name} className="flex items-center justify-between gap-3 p-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm">{r.suggestedName}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.error && referrals[r.file.name] && Object.values(referrals[r.file.name]).some(Boolean)
                          ? 'Read'
                          : r.error
                            ? r.error
                          : r.hasText
                            ? `Read${r.ocrApplied ? ' as a picture' : ''}`
                            : 'A picture. Nothing read yet.'}
                      </p>
                    </div>
                    {!r.hasText && !r.error && !r.ocrApplied && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={!!ocrFor}
                        onClick={() => readOne(r)}
                      >
                        {ocrFor === r.file.name ? 'Reading, this takes a while' : 'Read the document'}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={enterTheRest}
                disabled={!!ocrFor || !!reading || unreadPictures > 0}
              >
                {readings.length ? 'Enter remaining info manually' : 'Enter manually'}
              </Button>
              {readings.length > 0 && (
                <Button type="button" variant="outline" disabled={!!reading || savingDraft} onClick={() => void saveDraft()}>
                  {savingDraft ? 'Saving...' : 'Save draft'}
                </Button>
              )}
              {unreadPictures > 0 && (
                <span className="text-xs text-muted-foreground">
                  Read {unreadPictures === 1 ? 'the picture' : `all ${unreadPictures} pictures`}{' '}
                  first.
                </span>
              )}
            </div>
          </div>
        ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit((d) => handleSubmit(d, null))} className="space-y-4">
            {/* Section: Client info */}
            <div className="rounded-md border p-4 space-y-4">
              <h4 className="text-sm font-semibold">Client Info</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="first_name" render={({ field }) => (
                  <FormItem><FormLabel>First Name *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="last_name" render={({ field }) => (
                  <FormItem><FormLabel>Last Name *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="insurance" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Insurance (MCO)</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || ''}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Select MCO" /></SelectTrigger></FormControl>
                      <SelectContent>{MCO_OPTIONS.map((opt) => (<SelectItem key={opt} value={opt}>{opt}</SelectItem>))}</SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="member_id" render={({ field }) => (
                  <FormItem><FormLabel>Member ID</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="medicaid_id" render={({ field }) => (
                  <FormItem><FormLabel>Medicaid ID</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem><FormLabel>Phone</FormLabel><FormControl><Input {...field} type="tel" /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="email" render={({ field }) => (
                  <FormItem><FormLabel>Email</FormLabel><FormControl><Input {...field} type="email" /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="date_of_birth" render={({ field }) => (
                  <FormItem><FormLabel>Date of Birth</FormLabel><FormControl><Input {...field} type="date" /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="county" render={({ field }) => (
                  <FormItem>
                    <FormLabel>County</FormLabel>
                    {/* Typed, with the counties offered. Twenty-one in a
                        dropdown is a scroll; four letters is not. */}
                    <FormControl>
                      <Input {...field} list="nj-counties" placeholder="Start typing" />
                    </FormControl>
                    <datalist id="nj-counties">
                      {NJ_COUNTIES.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <FormField control={form.control} name="address" render={({ field }) => (
                <FormItem><FormLabel>Address</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
              )} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {isAdmin && (
                <FormField control={form.control} name="assigned_employee_id" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Assigned Staff</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || ''}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Assign to me (default)" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="__none__">— Unassigned —</SelectItem>
                        {caseManagers.map((cm) => (<SelectItem key={cm.id} value={cm.id}>{caseManagerName(cm)}</SelectItem>))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                )}
                {isUnited && (
                  <FormField control={form.control} name="mco_housing_manager" render={({ field }) => (
                    <FormItem><FormLabel>MCO Housing Specialist</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                )}
              </div>
            </div>

            {/* Section: Status */}
            <div className="rounded-md border p-4 space-y-4">
              <h4 className="text-sm font-semibold">Status</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="level_of_need" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Level of Need (LoN)</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || ''}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Select level of need" /></SelectTrigger></FormControl>
                      <SelectContent>{LON_OPTIONS.map((opt) => (<SelectItem key={opt} value={opt}>{opt}</SelectItem>))}</SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="lon_score" render={({ field }) => (
                  <FormItem>
                    <FormLabel>LoN Score</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        inputMode="numeric"
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ''))}
                      />
                    </FormControl>
                    <FormDescription>
                      A score under 18 sets the level to Low.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* Section: Dates & authorizations */}
            <div className="rounded-md border p-4 space-y-4">
              <h4 className="text-sm font-semibold">Dates &amp; Authorizations</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField control={form.control} name="intake_date" render={({ field }) => (
                  <FormItem><FormLabel>Intake Date</FormLabel><FormControl><Input {...field} type="date" /></FormControl><FormMessage /></FormItem>
                )} />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">30-Day Authorization</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField control={form.control} name="auth_30_number" render={({ field }) => (
                    <FormItem><FormLabel>30-Day Auth #</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="auth_30_start" render={({ field }) => (
                    <FormItem><FormLabel>30-Day Start Date (IAT)</FormLabel><FormControl><Input {...field} type="date" /></FormControl><FormMessage /></FormItem>
                  )} />
                  {/* Derived, never typed. The plan is due on the 25th day of the
                      initial authorization, counting its start as day 1. A
                      deadline somebody can overtype is one that can be wrong. */}
                  <FormItem>
                    <FormLabel>HSP Due Date</FormLabel>
                    <div className="flex h-10 items-center rounded-md border border-input bg-muted px-3 text-sm">
                      {derivedHspDue ?? 'Calculated once IAT date is entered'}
                    </div>
                  </FormItem>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">150-Day Authorization (drives billing)</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField control={form.control} name="auth_150_number" render={({ field }) => (
                    <FormItem><FormLabel>150-Day Auth #</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="auth_150_start" render={({ field }) => (
                    <FormItem><FormLabel>150-Day Start</FormLabel><FormControl><Input {...field} type="date" /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormItem>
                    <FormLabel>150-Day End</FormLabel>
                    <FormControl>
                      <Input
                        readOnly
                        className="bg-muted"
                        value={
                          form.watch('auth_150_start')
                            ? addDays(form.watch('auth_150_start') as string, 149)
                            : ''
                        }
                        placeholder="Calculated from the start date"
                      />
                    </FormControl>
                  </FormItem>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">180-Day Authorization</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField control={form.control} name="auth_180_number" render={({ field }) => (
                    <FormItem><FormLabel>180-Day Auth #</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="auth_180_start" render={({ field }) => (
                    <FormItem><FormLabel>180-Day Start</FormLabel><FormControl><Input {...field} type="date" /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormItem>
                    <FormLabel>180-Day End</FormLabel>
                    <FormControl>
                      <Input
                        readOnly
                        className="bg-muted"
                        value={
                          form.watch('auth_180_start')
                            ? addDays(form.watch('auth_180_start') as string, 179)
                            : ''
                        }
                        placeholder="Calculated from the start date"
                      />
                    </FormControl>
                  </FormItem>
                </div>
              </div>
            </div>

            {/* Section: Notes */}
            <FormField control={form.control} name="notes" render={({ field }) => (
              <FormItem><FormLabel>Initial Notes</FormLabel><FormControl><Textarea {...field} rows={3} /></FormControl><FormMessage /></FormItem>
            )} />

            {/* Each saves the client first, because none of these can happen
                to a client who does not exist yet. */}
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-3">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => form.handleSubmit((d) => handleSubmit(d, 'intake'))()}
              >
                Add client intake
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => form.handleSubmit((d) => handleSubmit(d, 'forms'))()}
              >
                Add forms
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => form.handleSubmit((d) => handleSubmit(d, 'touchpoint'))()}
              >
                Add touchpoint
              </Button>
            </div>

            {taken && (
              <MemberIdTakenNotice
                memberId={taken.memberId}
                match={taken.match}
                onDone={() => onOpenChange(false)}
                onChangeMemberId={() => {
                  setTaken(null);
                  form.setFocus('member_id');
                }}
                onSamePerson={readings.length && profileId ? fileOnExisting : undefined}
              />
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-4">
              {hasDraft && (
                <Button type="button" variant="ghost" className="mr-auto text-destructive" disabled={isSubmitting || savingDraft} onClick={() => void deleteDraft()}>
                  Delete draft
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" variant="outline" disabled={isSubmitting || savingDraft} onClick={() => void saveDraft()}>
                {savingDraft ? 'Saving...' : 'Save draft'}
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Adding...' : 'Add Client'}
              </Button>
            </div>
          </form>
        </Form>
        )}
      </DialogContent>
    </Dialog>
  );
};