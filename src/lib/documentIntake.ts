import { supabase } from '@/integrations/supabase/client';
import { extractDocumentText } from '@/lib/documentText';
import { readFormValues } from '@/lib/documentRecognition';
import { recognizeFormType } from '@/lib/formAutofill';
import { recordFormVersion, sha256Hex } from '@/lib/formVersions';
import { duplicateMessage, findStoredCopy } from '@/lib/duplicateDocuments';
import { extensionOf, suggestDocumentName, tagsFromFilename } from '@/lib/documentNaming';

import {
  NO_FIELDS,
  extractDocumentFields,
  fieldsFromFormValues,
  mergeDocumentFields,
  type DocumentFields,
} from '@/lib/documentFields';

/**
 * Read documents somebody has just dropped in, and say what they claim.
 *
 * The same reading the bulk importer does, on the scale of one client: a text
 * layer if the PDF has one, the PDF's own form fields either way, and the two
 * merged with the form fields winning. That order matters. On the state's
 * fillable forms the printed labels are text and the answers are not - an IAT
 * gives up a date of birth to its form fields 98% of the time and to its
 * printed text 1% of the time.
 *
 * Nothing here writes anything. It reads, and a person decides.
 */

export interface DocumentReading {
  file: File;
  formType: string | null;
  fields: DocumentFields;
  /** False for a scan: no text layer, so only its form fields were read. */
  hasText: boolean;
  /** The agency's name for it, offered in place of whatever the file was called. */
  suggestedName: string;
  /** True once optical recognition has been run on this one. */
  ocrApplied?: boolean;
  /**
   * Only what the PDF's own form fields gave up.
   *
   * Printed text is a much weaker source for identity: on the state's forms a
   * date of birth comes off the form fields 98% of the time and off the
   * printed text 1% of the time, and a "Date of Birth" heading followed by
   * somebody's signature date reads exactly the same to a regex. So a value
   * that only the text gave is offered for a person to accept, never typed
   * into a form they are about to save.
   */
  fromFormFields: Partial<DocumentFields>;
  /** The printed text read off it (by OCR when ocrApplied). */
  text?: string;
  error?: string;
}

/** The agency's naming convention, applied to what was read off a document. */
export function nameFor(
  reading: Pick<DocumentReading, 'file' | 'formType' | 'fields'>,
  client: { first_name?: string | null; last_name?: string | null },
): string {
  return suggestDocumentName({
    firstName: client.first_name ?? null,
    lastName: client.last_name ?? null,
    documentType: reading.formType,
    date: reading.fields.serviceStart ?? reading.fields.noticeDate ?? null,
    tags: tagsFromFilename(reading.file.name),
    extension: extensionOf(reading.file.name),
  });
}

/** One proposed value, and which document said it. */
export interface ProposedValue {
  /** The column on `clients` this would fill. */
  column: string;
  label: string;
  value: string;
  /** The document it came from. */
  from: string;
  /** What the client record holds now, if anything. */
  current: string | null;
}

const FIELD_TO_COLUMN: { key: keyof DocumentFields; column: string; label: string }[] = [
  { key: 'memberId', column: 'member_id', label: 'Member ID' },
  { key: 'medicaidId', column: 'medicaid_id', label: 'Medicaid ID' },
  { key: 'njhmisId', column: 'njhmis_id', label: 'NJ HMIS ID' },
  { key: 'memberDob', column: 'date_of_birth', label: 'Date of birth' },
  { key: 'icd10Code', column: 'diagnosis_code', label: 'Diagnosis' },
  // The IAT asks for all four of these and holds them in its form fields.
  { key: 'phone', column: 'phone', label: 'Phone' },
  { key: 'email', column: 'email', label: 'Email' },
  { key: 'mco', column: 'insurance', label: 'MCO' },
  { key: 'county', column: 'county', label: 'County' },
  { key: 'lonScore', column: 'lon_score', label: 'LON score' },
  { key: 'levelOfNeed', column: 'level_of_need', label: 'Level of need' },
];

/**
 * A name in capitals, written as a name.
 *
 * The state's forms are filled in as GRACELYN POWELL, and a record that shouts
 * is a record somebody has to retype. Anything already mixed case is left
 * alone: McDonald and O'Brien are spelled that way on purpose.
 */
export function toNameCase(raw: string): string {
  if (raw !== raw.toUpperCase()) return raw;
  return raw
    .toLowerCase()
    .replace(/(^|[\s'\-])([a-z])/g, (_, before, letter) => before + letter.toUpperCase());
}

/**
 * The authorization a letter describes, decided by how long it ran.
 *
 * An approval letter carries the number and the From/To range, and those were
 * read and then dropped on this screen - which is the 30-day start date the
 * whole schedule hangs off.
 */
export function authorizationFromReadings(
  readings: DocumentReading[],
): { prefix: string; start: string; end: string; number: string | null } | null {
  const PERIODS = [
    { prefix: 'auth_30', min: 25, max: 35 },
    { prefix: 'auth_150', min: 140, max: 160 },
    { prefix: 'auth_180', min: 170, max: 190 },
  ];
  for (const r of readings) {
    const start = r.fields.serviceStart;
    const end = r.fields.serviceEnd;
    if (!start || !end) continue;
    const days = Math.round(
      (new Date(`${end}T00:00:00`).getTime() - new Date(`${start}T00:00:00`).getTime()) / 86_400_000,
    );
    const period = PERIODS.find((p) => days >= p.min && days <= p.max);
    if (!period) continue;
    return {
      prefix: period.prefix,
      start,
      end,
      number: (r.fields.authorizationNumber ?? '').trim() || null,
    };
  }
  return null;
}

export async function readDroppedDocuments(
  files: File[],
  onProgress?: (done: number, total: number) => void,
  client: { first_name?: string | null; last_name?: string | null } = {},
  options: { ocr?: boolean } = {},
): Promise<DocumentReading[]> {
  const readings: DocumentReading[] = [];

  for (const [index, file] of files.entries()) {
    try {
      const bytes = await file.arrayBuffer();
      const isPdf = file.name.toLowerCase().endsWith('.pdf');

      if (!isPdf) {
        readings.push({
          file,
          formType: null,
          fields: { ...NO_FIELDS },
          hasText: false,
          suggestedName: file.name,
          fromFormFields: {},
          error: 'Only PDFs can be read. It will still be filed.',
        });
        continue;
      }

      // Text layer first. Optical recognition is asked for one document at a
      // time, because a single full page measured at over 100 seconds and
      // nobody should wait that long without having chosen to.
      const text = await extractDocumentText(bytes, { ocr: options.ocr === true });
      const formValues = await readFormValues(bytes);
      const recognised = await recognizeFormType(bytes);

      const fromFormFields = fieldsFromFormValues(formValues);
      const reading = {
        file,
        formType: recognised.formType,
        fields: mergeDocumentFields(extractDocumentFields(text.text), fromFormFields),
        hasText: text.text.trim().length > 0,
        text: text.text,
        ocrApplied: options.ocr === true,
        fromFormFields,
      };
      readings.push({ ...reading, suggestedName: nameFor(reading, client) });
    } catch (err: any) {
      readings.push({
        file,
        formType: null,
        fields: { ...NO_FIELDS },
        hasText: false,
        suggestedName: file.name,
        fromFormFields: {},
        error: err.message ?? 'The document could not be read.',
      });
    } finally {
      onProgress?.(index + 1, files.length);
    }
  }

  return readings;
}

/**
 * Turn what the documents said into a list of proposals.
 *
 * The first document to give a value wins, and the document that gave it is
 * named. Where two documents disagree the second is not silently dropped: it
 * is not proposed, because a disagreement is a thing for a person to look at
 * and this list is meant to be accepted quickly.
 */
export function proposeFromReadings(
  readings: DocumentReading[],
  current: Record<string, unknown> = {},
  options: { onlyFormFields?: boolean } = {},
): { proposals: ProposedValue[]; conflicts: { label: string; values: string[] }[] } {
  const proposals: ProposedValue[] = [];
  const conflicts: { label: string; values: string[] }[] = [];

  for (const { key, column, label } of FIELD_TO_COLUMN) {
    const seen = new Map<string, string>();
    for (const reading of readings) {
      const raw = options.onlyFormFields ? reading.fromFormFields[key] : reading.fields[key];
      if (raw === null || raw === undefined || raw === '') continue;
      const value = String(raw);
      if (!seen.has(value)) seen.set(value, reading.file.name);
    }
    if (seen.size === 0) continue;
    if (seen.size > 1) {
      conflicts.push({ label, values: [...seen.keys()] });
      continue;
    }
    const [value, from] = [...seen.entries()][0];
    const existing = current[column];
    proposals.push({
      column,
      label,
      value,
      from,
      current: existing === null || existing === undefined || existing === '' ? null : String(existing),
    });
  }

  return { proposals, conflicts };
}

/** The client's name as the documents give it, for a client being created. */
export function nameFromReadings(readings: DocumentReading[]): string | null {
  for (const r of readings) if (r.fields.memberName) return r.fields.memberName;
  return null;
}

/**
 * File the documents against a client and apply the accepted values.
 *
 * The documents are stored whatever happens: they are the client's paperwork
 * and belong on the record, whether or not anybody accepted a value read off
 * them.
 */
export async function applyIntake(
  clientId: string,
  profileId: string,
  readings: DocumentReading[],
  accepted: Record<string, string>,
): Promise<{ filed: number; failed: { name: string; error: string }[] }> {
  const failed: { name: string; error: string }[] = [];
  let filed = 0;

  for (const reading of readings) {
    try {
      const file = reading.file;
      const bytes = await file.arrayBuffer();
      const fileHash = await sha256Hex(bytes);
      const copy = await findStoredCopy(fileHash);
      if (copy) {
        failed.push({ name: file.name, error: duplicateMessage(copy, clientId) });
        continue;
      }
      const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')) : '';
      const storagePath = `forms/${clientId}/${crypto.randomUUID()}${ext}`;
      const contentType = ext.toLowerCase() === '.pdf' ? 'application/pdf' : 'application/octet-stream';

      const { error: uploadError } = await supabase.storage
        .from('client-files')
        .upload(storagePath, new Blob([bytes], { type: contentType }), { contentType });
      if (uploadError) throw uploadError;

      const { data: inserted, error: insertError } = await supabase
        .from('client_forms')
        .insert({
          client_id: clientId,
          employee_id: profileId,
          form_type: reading.formType ?? 'Unsorted',
          title: reading.suggestedName || file.name,
          file_path: storagePath,
          original_file_path: storagePath,
          file_size: file.size,
          file_hash: fileHash,
          status: 'approved',
          external_status: 'not_applicable',
          source: 'bulk_import',
          source_filename: file.name,
        })
        .select('id')
        .single();
      if (insertError) throw insertError;

      await recordFormVersion({
        clientFormId: inserted.id,
        filePath: storagePath,
        versionType: 'historical',
        createdBy: profileId,
        sourceFilename: file.name,
        fileSize: file.size,
      });
      filed += 1;
    } catch (err: any) {
      failed.push({ name: reading.file.name, error: err.message ?? String(err) });
    }
  }

  const patch = Object.fromEntries(
    Object.entries(accepted).filter(([, v]) => v !== undefined && v !== ''),
  );
  if (Object.keys(patch).length) {
    const { error } = await supabase.from('clients').update(patch).eq('id', clientId);
    if (error) throw new Error(error.message);
  }

  return { filed, failed };
}
