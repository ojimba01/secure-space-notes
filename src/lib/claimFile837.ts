// The 837P claim file for one billing period, to upload to Availity's batch
// mailbox (Send and Receive EDI Files, or the FTP mailbox).
//
// None of our MCOs take claims through Availity's API (the live Payer List,
// 12/29/2026, shows Professional Claims by Batch or Portal only), so the
// website writes the X12 file and staff upload it. The file is built from the
// same checked request as the API claim (claimRequest in availityApi.ts), so
// every missing field blocks the file the same way; nothing is guessed.
//
// Envelope, from Availity's EDI Connection Guide (updated 2026-11-09, page
// 12, "Required interchange data"): ISA05 ZZ, ISA06 AV09311993, ISA07 01,
// ISA08 030240928. The agency's Availity customer ID goes in GS02 and the
// submitter (1000A NM109). Check the loops against Availity's EDI Companion
// Guide before the first upload.
import type { ClaimRequest } from '@/lib/availityApi';

export const AVAILITY_RECEIVER_ID = '030240928';
export const AVAILITY_RECEIVER_NAME = 'AVAILITY';
/** ISA06 for every file sent to Availity (EDI Connection Guide, page 12). */
export const AVAILITY_ISA_SENDER_ID = 'AV09311993';

export interface SubscriberAddress {
  line1: string;
  city: string;
  state: string;
  zip: string;
}

/**
 * "12 Main St, Newark, NJ 07102" → its parts. Anything that does not read as
 * street, city, two-letter state and ZIP is refused, never guessed.
 */
export function parseAddress(text: string | null | undefined): SubscriberAddress | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  const m = t.match(/^(.+?)\s*,\s*([^,]+?)\s*,?\s+([A-Za-z]{2})\.?,?\s+(\d{5})(?:-?(\d{4}))?$/);
  if (!m) return null;
  return { line1: m[1].trim(), city: m[2].trim(), state: m[3].toUpperCase(), zip: m[4] + (m[5] ?? '') };
}

/** X12 text: no segment, element or component separators, upper case, plain ASCII. */
export function x12(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[~*:^]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

const ymd = (iso: string) => iso.slice(0, 10).replace(/-/g, '');
const pad = (s: string, n: number) => (s + ' '.repeat(n)).slice(0, n);
const TAXONOMY = /^\d{3}[A-Z0-9]{6}X$/;

export interface ClaimFileInput {
  claim: ClaimRequest;
  /** The payer's name as Availity lists it, for NM1*PR. */
  payerName: string;
  subscriberAddress: SubscriberAddress;
  /** When the file is made; sets the dates, times and control numbers. */
  now?: Date;
  /** P for production, T for a test file. */
  usage?: 'P' | 'T';
}

export interface ClaimFile {
  text: string;
  fileName: string;
  interchangeControlNumber: string;
  segmentCount: number;
}

/** One 837P interchange holding one claim with one service line. */
export function claimFile837(input: ClaimFileInput): ClaimFile {
  const { claim: req, payerName, subscriberAddress: addr } = input;
  const c = req.claim;
  const now = input.now ?? new Date();
  const stamp = now.toISOString(); // 2026-12-29T17:52:52.000Z
  const date8 = stamp.slice(0, 10).replace(/-/g, '');
  const time4 = stamp.slice(11, 16).replace(':', '');
  const icn = String(Math.floor(now.getTime() / 1000) % 1_000_000_000).padStart(9, '0');
  const gcn = String(Number(icn));
  const sender = x12(req.customerIdentifier);
  const bp = c.billingProvider;
  const info = c.claimInformation;
  const line = info.serviceLines[0];

  const body: string[][] = [
    ['ST', '837', '0001', '005010X222A1'],
    ['BHT', '0019', '00', icn, date8, time4, 'CH'],
    ['NM1', '41', '2', x12(bp.lastName), '', '', '', '', '46', sender],
    ['PER', 'IC', x12(bp.contactInformation?.contactName || bp.lastName),
      ...(bp.contactInformation?.methods.phone ? ['TE', bp.contactInformation.methods.phone] : [])],
    ['NM1', '40', '2', AVAILITY_RECEIVER_NAME, '', '', '', '', '46', AVAILITY_RECEIVER_ID],
    ['HL', '1', '', '20', '1'],
    ...(bp.specialtyCode && TAXONOMY.test(bp.specialtyCode.toUpperCase()) ? [['PRV', 'BI', 'PXC', bp.specialtyCode.toUpperCase()]] : []),
    ['NM1', '85', '2', x12(bp.lastName), '', '', '', '', 'XX', bp.npi],
    ['N3', x12(bp.addressLine1)],
    ['N4', x12(bp.city), bp.stateCode, bp.zipCode],
    ['REF', 'EI', bp.taxIdentifier.ein],
    ['HL', '2', '1', '22', '0'],
    ['SBR', c.payer.responsibilitySequenceCode, '18', '', '', '', '', '', '', c.payer.claimFilingIndicatorCode],
    ['NM1', 'IL', '1', x12(c.patient.lastName), x12(c.patient.firstName), '', '', '', 'MI', x12(c.subscriber.memberIdentifier)],
    ['N3', x12(addr.line1)],
    ['N4', x12(addr.city), addr.state, addr.zip],
    ['DMG', 'D8', ymd(c.patient.birthDate), c.patient.genderCode],
    ['NM1', 'PR', '2', x12(payerName), '', '', '', '', 'PI', x12(c.payer.identifier)],
    ['CLM', x12(info.controlNumber), line.amount, '', '', `${info.placeOfServiceCode}:B:${info.frequencyTypeCode}`,
      info.providerSignatureOnFile, info.providerAcceptAssignmentCode, info.benefitsAssignmentCertification, info.informationReleaseCode],
    ...(info.priorAuthorizationNumber ? [['REF', 'G1', x12(info.priorAuthorizationNumber)]] : []),
    ['HI', `ABK:${info.diagnoses[0].code.replace('.', '')}`],
    ['LX', '1'],
    ['SV1', ['HC', line.procedureCode, ...(line.modifierCode1 ? [line.modifierCode1] : [])].join(':'), line.amount, line.quantityTypeCode, line.quantity, '', '', '1'],
    ['DTP', '472', 'RD8', `${ymd(line.fromDate)}-${ymd(line.toDate)}`],
  ];
  const segs = [...body, ['SE', String(body.length + 1), '0001']];

  const isa = ['ISA', '00', pad('', 10), '00', pad('', 10), 'ZZ', pad(AVAILITY_ISA_SENDER_ID, 15), '01', pad(AVAILITY_RECEIVER_ID, 15),
    date8.slice(2), time4, '^', '00501', icn, '0', input.usage ?? 'P', ':'];
  const all = [
    isa,
    ['GS', 'HC', sender, AVAILITY_RECEIVER_ID, date8, time4, gcn, 'X', '005010X222A1'],
    ...segs,
    ['GE', '1', gcn],
    ['IEA', '1', icn],
  ];
  const text = all.map((s) => trimEmpty(s).join('*') + '~').join('\n') + '\n';
  return {
    text,
    fileName: `837P_${x12(info.controlNumber).replace(/[^A-Z0-9]/g, '')}_${date8}${time4}.txt`,
    interchangeControlNumber: icn,
    segmentCount: segs.length,
  };
}

/** Drop empty elements at the end of a segment; the ISA keeps its fixed width. */
function trimEmpty(seg: string[]): string[] {
  if (seg[0] === 'ISA') return seg;
  const out = [...seg];
  while (out.length > 1 && out[out.length - 1] === '') out.pop();
  return out;
}
