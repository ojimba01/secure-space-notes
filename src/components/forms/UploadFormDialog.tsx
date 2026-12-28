import React, { useEffect, useState } from 'react';
import { z } from 'zod';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { ClientPicker } from '@/components/ClientPicker';
import { useToast } from '@/hooks/use-toast';
import { useTaskActivity } from '@/hooks/useStaffActivity';
import { FileDropZone } from '@/components/FileDropZone';
import { useIsAdmin } from '@/hooks/useIsAdmin';
import { explainError, withReference } from '@/lib/errorMessages';
import { useViewAs } from '@/components/ViewAsProvider';

import { COMPLETED_STATUS, FORM_TYPES, STAFF_SELECTABLE_TYPES } from '@/lib/formSigning';
import { startDocumentQueue } from '@/lib/documentQueue';
import { suggestDocumentName, tagsFromFilename, extensionOf } from '@/lib/documentNaming';
import { recordFormVersion, sha256Hex } from '@/lib/formVersions';
import { duplicateMessage, findStoredCopy } from '@/lib/duplicateDocuments';
import { identityFromFields, recognizeDocument } from '@/lib/documentRecognition';
import { Upload } from 'lucide-react';
import { readUhcWorkbook } from '@/lib/uhcMoveIn/fill';
import { UHC_FORM_TYPE, type UhcAnswers } from '@/lib/uhcMoveIn/model';

const MAX_BYTES = 20 * 1024 * 1024;
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** UHC's move-in request is a spreadsheet, so a filled copy can be uploaded as one. */
const isSpreadsheet = (f: File) => f.type === XLSX_TYPE || /\.xlsx$/i.test(f.name);

const schema = z.object({
  client_id: z.string().uuid('Choose the client this form is for.'),
  form_type: z.enum(FORM_TYPES),
});

interface UploadFormDialogProps {
  open: boolean;
  onClose: () => void;
  profileId: string;
  signerName: string;
  onSubmitted: () => void;
  /** Pre-selects the form type, e.g. when arriving from a template viewer. */
  initialFormType?: string;
  /** Pre-selects the client, e.g. when arriving from their own record. */
  initialClientId?: string;
}

interface ClientOption {
  id: string;
  first_name: string;
  last_name: string;
}

export const UploadFormDialog: React.FC<UploadFormDialogProps> = ({
  open,
  onClose,
  profileId,
  signerName,
  onSubmitted,
  initialFormType,
  initialClientId,
}) => {
  const { toast } = useToast();
  const { isAdmin } = useIsAdmin();
  const finishTask = useTaskActivity(open, 'upload', 'Uploading a document', initialClientId);
  const { isViewingAs } = useViewAs();
  const [clients, setClients] = useState<ClientOption[]>([]);

  const [clientId, setClientId] = useState(initialClientId ?? '');
  const [formType, setFormType] = useState<string>(initialFormType ?? FORM_TYPES[0]);
  const [file, setFile] = useState<File | null>(null);
  const [attested, setAttested] = useState(false);
  /** Problems found on Submit, shown under the part of the form they are about. */
  const [problems, setProblems] = useState<Partial<Record<'client' | 'file' | 'attest', string>>>({});
  // A problem goes as soon as the part it is about changes.
  useEffect(() => setProblems((p) => (p.client ? { ...p, client: undefined } : p)), [clientId]);
  useEffect(() => setProblems((p) => (p.file ? { ...p, file: undefined } : p)), [file]);
  useEffect(() => setProblems((p) => (p.attest ? { ...p, attest: undefined } : p)), [attested]);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);
  /** The agency's name for this document, proposed and then editable. */
  const [saveAs, setSaveAs] = useState('');
  /** True once the name has been typed in, so suggestions stop overwriting it. */
  const [nameEdited, setNameEdited] = useState(false);
  /** Answers read off an uploaded UHC spreadsheet, so it opens in the app. */
  const [uhcAnswers, setUhcAnswers] = useState<UhcAnswers | null>(null);
  const [detected, setDetected] = useState<{
    basis: string;
    documentType: string | null;
    clientName: string | null;
    matchedOn: string | null;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    (async () => {
      let query = supabase
        .from('clients')
        .select('id, first_name, last_name')
        .is('deleted_at', null)
        .neq('status', 'closed')
        .order('first_name');

      // Employees can only file forms for clients assigned to them, so keep the
      // dropdown in sync with what the database will actually accept. Admins
      // previewing as an employee get that employee's list, not their own
      // all-clients view, so the preview matches the real experience.
      if ((!isAdmin || isViewingAs) && profileId) {
        query = query.eq('assigned_employee_id', profileId);
      }

      const { data } = await query;
      setClients(data ?? []);
    })();
  }, [open, isAdmin, isViewingAs, profileId]);


  const reset = () => {
    setClientId('');
    setFormType(FORM_TYPES[0]);
    setFile(null);
    setAttested(false);
    setProblems({});
    setDetected(null);
    setUhcAnswers(null);
  };

  /**
   * Keep the proposed name in step with the client and type as they are
   * chosen. It stops the moment somebody types their own, because a
   * suggestion that overwrites what you just typed is worse than none.
   */
  useEffect(() => {
    if (!file || nameEdited) return;
    const client = clients.find((c) => c.id === clientId);
    setSaveAs(
      suggestDocumentName({
        firstName: client?.first_name ?? null,
        lastName: client?.last_name ?? null,
        documentType: formType,
        date: new Date().toISOString().slice(0, 10),
        tags: tagsFromFilename(file.name),
        extension: extensionOf(file.name),
      }),
    );
  }, [file, clientId, formType, clients, nameEdited]);

  /**
   * Read the dropped file and fill in what it tells us about itself: which
   * form it is, and which client it belongs to. Everything is pre-filled
   * rather than committed, so the user still confirms before submitting.
   */
  const inspect = async (picked: File | null) => {
    setFile(picked);
    setDetected(null);
    setUhcAnswers(null);
    setNameEdited(false);
    if (!picked) return;

    setDetecting(true);
    try {
      const bytes = await picked.arrayBuffer();
      if (isSpreadsheet(picked)) {
        const answers = await readUhcWorkbook(bytes);
        if (!answers) {
          setDetected({ basis: 'Not UHC’s move-in spreadsheet', documentType: null, clientName: null, matchedOn: null });
          return;
        }
        setUhcAnswers(answers);
        setFormType(UHC_FORM_TYPE);
        // The Medicaid ID first, then the name, as for any other form.
        const norm = (v: string) => v.replace(/[^a-z0-9]/gi, '').toLowerCase();
        let clientName: string | null = null;
        let matchedOn: string | null = null;
        if (answers.member.medicaidId) {
          const { data } = await supabase.from('clients').select('id, first_name, last_name, medicaid_id').is('deleted_at', null);
          const hit = (data ?? []).find((c) => c.medicaid_id && norm(c.medicaid_id) === norm(answers.member.medicaidId));
          if (hit && clients.some((c) => c.id === hit.id)) {
            setClientId(hit.id);
            clientName = `${hit.last_name}, ${hit.first_name}`;
            matchedOn = 'Medicaid ID on the form';
          }
        }
        if (!clientName && answers.member.memberName) {
          const target = answers.member.memberName.trim().toLowerCase().replace(/\s+/g, ' ');
          const hits = clients.filter((c) => `${c.first_name} ${c.last_name}`.toLowerCase() === target);
          if (hits.length === 1) {
            setClientId(hits[0].id);
            clientName = `${hits[0].last_name}, ${hits[0].first_name}`;
            matchedOn = 'name on the form';
          }
        }
        setDetected({ basis: 'UHC’s move-in spreadsheet', documentType: UHC_FORM_TYPE, clientName, matchedOn });
        return;
      }
      const result = await recognizeDocument(picked.name, bytes);
      if (result.documentType) setFormType(result.documentType);

      // Match to a client on the member ID the form carries, falling back to
      // the name printed on it. Only an unambiguous match auto-selects.
      const identity = identityFromFields(result.documentType, result.fields);
      let clientName: string | null = null;
      let matchedOn: string | null = null;

      const normId = (s?: string | null) => (s ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();
      const wanted = normId(identity.memberId);
      if (wanted) {
        const { data } = await supabase
          .from('clients')
          .select('id, first_name, last_name, member_id, medicaid_id')
          .is('deleted_at', null);
        // The IAT, LON and HSP carry the Medicaid number, other forms the MCO
        // member ID, so either one on the record is a match.
        const hit = (data ?? []).find((c) => normId(c.member_id) === wanted || normId(c.medicaid_id) === wanted);
        if (hit) {
          setClientId(hit.id);
          clientName = `${hit.last_name}, ${hit.first_name}`;
          matchedOn = 'member ID on the form';
        }
      }

      if (!clientName && identity.memberName) {
        const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
        const target = norm(identity.memberName);
        const hits = clients.filter((c) => {
          const full = norm(`${c.first_name} ${c.last_name}`);
          return target === full || target === norm(`${c.last_name} ${c.first_name}`);
        });
        if (hits.length === 1) {
          setClientId(hits[0].id);
          clientName = `${hits[0].last_name}, ${hits[0].first_name}`;
          matchedOn = 'name on the form';
        }
      }

      setDetected({
        basis: result.basis,
        documentType: result.documentType,
        clientName,
        matchedOn,
      });
    } catch {
      // Recognition is a convenience; the manual pickers still work.
      setDetected(null);
    } finally {
      setDetecting(false);
    }
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = async () => {
    // Every problem is found at once and marked where it is; the popup only
    // counts them, and the first one is brought into view.
    const found: Partial<Record<'client' | 'file' | 'attest', string>> = {};
    const parsed = schema.safeParse({ client_id: clientId, form_type: formType });
    if (!parsed.success) {
      const errors = parsed.error.flatten().fieldErrors;
      if (errors.client_id?.length) found.client = errors.client_id[0];
    }
    const spreadsheet = !!file && isSpreadsheet(file);
    if (!file) {
      found.file = 'Attach the completed form as a PDF.';
    } else if (file.type !== 'application/pdf' && !spreadsheet) {
      found.file = 'This file is not a PDF. Save the form as a PDF, then attach it again.';
    } else if (spreadsheet && !uhcAnswers) {
      found.file = 'Only UHC’s move-in form can be a spreadsheet. Save this form as a PDF, then attach it again.';
    } else if (file.size > MAX_BYTES) {
      found.file = 'This file is larger than 20 MB. Scan it at a lower quality, then attach it again.';
    }
    if (!attested) found.attest = 'Check this box to confirm the form is complete and accurate.';
    const order = (['client', 'file', 'attest'] as const).filter((k) => found[k]);
    if (order.length) {
      setProblems(found);
      const first = document.getElementById(`upload-form-${order[0]}`);
      first?.scrollIntoView({ block: 'center' });
      first?.querySelector<HTMLElement>('button, input, [tabindex]')?.focus();
      toast({
        title: 'Could not submit the form',
        description: order.length === 1 ? found[order[0]] : `${order.length} things need attention. Each one is marked in red.`,
        variant: 'destructive',
      });
      return;
    }
    if (!file) return;

    setSaving(true);
    try {
      const fileHash = await sha256Hex(await file.arrayBuffer());
      const copy = await findStoredCopy(fileHash);
      if (copy) {
        const message = duplicateMessage(copy, clientId);
        setProblems({ file: message });
        toast({ title: 'Already uploaded', description: message, variant: 'destructive' });
        return;
      }
      const folder = `forms/${clientId}/${crypto.randomUUID()}`;
      const filePath = spreadsheet ? `${folder}/uhc-move-in-supports.xlsx` : `${folder}/form.pdf`;

      const { error: uploadError } = await supabase.storage
        .from('client-files')
        .upload(filePath, file, { contentType: spreadsheet ? XLSX_TYPE : 'application/pdf' });
      if (uploadError) throw uploadError;

      const { data: inserted, error } = await supabase
        .from('client_forms')
        .insert({
          client_id: clientId,
          employee_id: profileId,
          form_type: formType,
          title: saveAs.trim() || formType,
          file_path: filePath,
          original_file_path: filePath,
          file_size: file.size,
          file_hash: fileHash,
          status: COMPLETED_STATUS,
          source: 'manual_upload',
          source_filename: saveAs.trim() || file.name,
          signature_name: signerName,
          signed_by: profileId,
          signed_at: new Date().toISOString(),
          // A UHC spreadsheet's answers open in the app; there is no PDF to read.
          ...(spreadsheet && uhcAnswers
            ? {
                form_data: uhcAnswers as never,
                processing_status: 'skipped',
                field_member_name: uhcAnswers.member.memberName || null,
                field_medicaid_id: uhcAnswers.member.medicaidId || null,
              }
            : {}),
        })
        .select('id')
        .single();
      if (error) throw error;

      let versionFailed = false;
      try {
        await recordFormVersion({
          clientFormId: inserted.id,
          filePath,
          versionType: 'submitted',
          createdBy: profileId,
          sourceFilename: file.name,
          fileHash,
          fileSize: file.size,
        });
      } catch (versionErr) {
        versionFailed = true;
        toast({
          title: 'Form saved, but its edit history was not updated',
          description: withReference({
            ...explainError(versionErr, { action: 'record uploaded form version' }),
            message: 'The form is saved. Its edit history will not list this version. Nothing else needs to be done.',
          }),
          variant: 'destructive',
        });
      }

      // The row is saved and queued; reading it happens in the background so
      // nobody waits on a scan. See documentQueue.ts.
      startDocumentQueue();

      // Only one popup shows at a time; the edit history popup already says
      // the form is saved.
      if (!versionFailed) {
        toast({
          title: 'Document uploaded',
          description: 'Saved to the client record.',
        });
      }
      finishTask('completed');
      reset();
      onSubmitted();
      onClose();
    } catch (err) {
      // Nothing is filed until the insert succeeds, so submitting again
      // cannot file the form twice.
      toast({
        title: 'Could not submit the form',
        description: withReference(explainError(err, {
          action: 'upload form',
          permission: isAdmin && !isViewingAs
            ? 'Your account could not save this form. Send a Support request and give the reference below.'
            : 'This client is not assigned to you, so you cannot save forms for them. Ask an administrator to assign the client to you.',
          network: 'The app did not get an answer from the server, so it cannot tell whether the form was saved. Check your internet connection. Then look in the client’s Forms list in another tab before you submit again, so the form is not filed twice.',
          unknown: 'Something went wrong, and the app could not tell whether the form was saved. Look in the client’s Forms list in another tab before you submit again, so the form is not filed twice.',
        })),
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Upload a completed form</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Form type</Label>
            <Select value={formType} onValueChange={setFormType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STAFF_SELECTABLE_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2" id="upload-form-client">
            <Label>Client</Label>
            <ClientPicker
              clients={clients}
              value={clientId || null}
              onChange={setClientId}
              className="w-full"
            />
            {problems.client && <p className="text-sm text-destructive">{problems.client}</p>}
            {clients.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No clients are assigned to you yet, so there is nothing to file a form
                against. Ask an administrator to assign a client.
              </p>
            )}
          </div>


          <div className="space-y-2" id="upload-form-file">
            <FileDropZone
              id="form-file"
              file={file}
              onChange={inspect}
              accept={`application/pdf,.xlsx,${XLSX_TYPE}`}
              label="Upload PDF"
              hint="PDF, or UHC’s move-in spreadsheet (.xlsx), up to 20 MB. Sign it before uploading if a signature is required."
            />
            {problems.file && <p className="text-sm text-destructive">{problems.file}</p>}

            {detecting && (
              <p className="text-xs text-muted-foreground">Reading the form…</p>
            )}

            {file && (
              <div className="space-y-1.5 rounded-md border bg-muted/30 p-3">
                <Label htmlFor="save-as">Save it as</Label>
                <Input
                  id="save-as"
                  value={saveAs}
                  onChange={(e) => {
                    setSaveAs(e.target.value);
                    setNameEdited(true);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  The agency's filing name: surname, first name, what the document is, any
                  version words, then the date. Suggested from the client and the document type,
                  and yours to change.
                </p>
                {!nameEdited && (
                  <p className="text-xs text-muted-foreground">
                    Uploaded as <span className="font-medium">{file.name}</span>.
                  </p>
                )}
                {nameEdited && (
                  <button
                    type="button"
                    className="text-xs text-primary underline"
                    onClick={() => setNameEdited(false)}
                  >
                    Use the suggested name
                  </button>
                )}
              </div>
            )}

            {detected && (
              <div className="rounded-md border bg-muted/40 p-2.5 text-xs space-y-1">
                {detected.documentType ? (
                  <p>
                    Recognised as <span className="font-medium">{detected.documentType}</span>
                    <span className="text-muted-foreground"> — {detected.basis.toLowerCase()}</span>
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    Could not tell which form this is ({detected.basis.toLowerCase()}). Pick the
                    type yourself.
                  </p>
                )}
                {detected.clientName ? (
                  <p>
                    Filed to <span className="font-medium">{detected.clientName}</span>
                    <span className="text-muted-foreground"> — matched on the {detected.matchedOn}</span>
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    No client could be matched from the form. Choose one above.
                  </p>
                )}
                <p className="text-muted-foreground">Change either if this is wrong.</p>
              </div>
            )}
          </div>

          <div id="upload-form-attest" className="space-y-1">
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={attested}
              onCheckedChange={(v) => setAttested(v === true)}
              className="mt-0.5"
            />
            <span>I attest this form is complete and accurate.</span>
          </label>
          {problems.attest && <p className="text-sm text-destructive">{problems.attest}</p>}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            <Upload className="h-4 w-4 mr-2" />
            {saving ? 'Submitting...' : 'Submit form'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
