/* eslint-disable @typescript-eslint/no-explicit-any -- Availity's JSON answers are read field by field and checked as they are read. */
// Availity's own API (Availity Extend): eligibility, claim submission, claim
// status and remittances, sent from the app instead of typed into Availity's
// website.
//
// Everything here is a pure function: it builds a request from the same
// records the copy panel uses (src/lib/availity.ts), or turns Availity's
// answer into what Billing reads. The call itself goes through the `availity`
// edge function, which holds the credentials (src/lib/availityClient.ts).
//
// Field names and codes follow Availity's OpenAPI document (v1.0.0), and the
// tests replay Availity's own demo responses (tests/fixtures/availity).

import { routeFor } from '@/lib/mcoRoutes';
import { cleanAuthorizationNumber } from '@/lib/authorizations';
import { rateForLevel, todayAgency } from '@/lib/billing';
import {
  BENEFIT_SERVICE_TYPE,
  PROCEDURE_CODE,
  findDiagnosisCode,
  patientControlNumber,
  type AvailityClient,
  type AvailityGender,
  type AvailityProviderSettings,
  type BillableCycle,
  type Relationship,
} from '@/lib/availity';
import type { Cents, RemitClaim, RemitLine, Remittance } from '@/lib/remittance/read';

// ---------------------------------------------------------------------------
// Codes
// ---------------------------------------------------------------------------

/** Where requests go. Only `standard` reaches payers and carries real data. */
export type AvailityMode = 'demo' | 'sandbox' | 'standard';

export const MODE_LABEL: Record<AvailityMode, string> = {
  demo: 'Test data',
  sandbox: 'Sandbox',
  standard: 'Live',
};

/** 837 and 270 subscriber relationship codes. */
export const RELATIONSHIP_CODE: Record<Relationship, string> = {
  Self: '18',
  Spouse: '01',
  Child: '19',
  'Other Adult': 'G8',
};

export const GENDER_CODE: Record<Exclude<AvailityGender, ''>, 'F' | 'M'> = { Female: 'F', Male: 'M' };

/** "Case Management - CQ" → "CQ". */
export const SERVICE_TYPE_CODE = BENEFIT_SERVICE_TYPE.split(' - ').pop()!.trim();

export const PLACE_OF_SERVICE_CODE = '12';
export const CLAIM_FILING_INDICATOR_CODE = 'MC';
export const CLAIM_TYPE_CODE = 'PC';

/** Z5900 → Z59.00, the form Availity's API examples use. */
export function dottedDiagnosis(code: string): string {
  const c = code.trim().toUpperCase().replace('.', '');
  return c.length > 3 ? `${c.slice(0, 3)}.${c.slice(3)}` : c;
}

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');
const clean = (s: string | null | undefined) => (s ?? '').trim();

const STATE_CODE: Record<string, string> = { 'alabama': 'AL', 'alaska': 'AK', 'arizona': 'AZ', 'arkansas': 'AR', 'california': 'CA', 'colorado': 'CO', 'connecticut': 'CT', 'delaware': 'DE', 'district of columbia': 'DC', 'florida': 'FL', 'georgia': 'GA', 'hawaii': 'HI', 'idaho': 'ID', 'illinois': 'IL', 'indiana': 'IN', 'iowa': 'IA', 'kansas': 'KS', 'kentucky': 'KY', 'louisiana': 'LA', 'maine': 'ME', 'maryland': 'MD', 'massachusetts': 'MA', 'michigan': 'MI', 'minnesota': 'MN', 'mississippi': 'MS', 'missouri': 'MO', 'montana': 'MT', 'nebraska': 'NE', 'nevada': 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', 'ohio': 'OH', 'oklahoma': 'OK', 'oregon': 'OR', 'pennsylvania': 'PA', 'puerto rico': 'PR', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', 'tennessee': 'TN', 'texas': 'TX', 'utah': 'UT', 'vermont': 'VT', 'virginia': 'VA', 'washington': 'WA', 'west virginia': 'WV', 'wisconsin': 'WI', 'wyoming': 'WY' };
/** "New Jersey" or "nj" → "NJ"; anything else that is not two letters → "". */
export function stateCode(s: string | null | undefined): string {
  const t = (s ?? '').trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  return STATE_CODE[t.toLowerCase().replace(/\s+/g, ' ')] ?? '';
}

/** The payer ID Availity's API uses for a client's MCO, from the agency settings. */
export function payerIdFor(settings: AvailityProviderSettings, mco: string | null | undefined): string {
  const key = clean(mco);
  if (!key) return '';
  return clean(settings.payerIdsApi?.[key]) || routeFor(key)?.payerId || '';
}

/** A request the app will not send, and why. */
export interface Built<T> {
  body: T | null;
  /** Each item names a missing or invalid field in plain words. */
  missing: string[];
}

// ---------------------------------------------------------------------------
// Eligibility (270): POST /api/v1/coverages
// ---------------------------------------------------------------------------

export interface CoverageRequest {
  payerIdentifier: string;
  providerNpi: string;
  providerTaxIdentifier?: string;
  providerLastName: string;
  providerType: 'Professional';
  providerCity?: string;
  providerState?: string;
  providerZipCode?: string;
  memberIdentifier: string;
  patientLastName: string;
  patientFirstName: string;
  patientBirthDate: string;
  patientGender?: 'Male' | 'Female';
  subscriberRelationshipCode: string;
  asOfDate: string;
  serviceTypes: string[];
}

export function coverageRequest(input: {
  client: AvailityClient;
  settings: AvailityProviderSettings;
  gender: AvailityGender;
  relationship: Relationship;
  asOfDate?: string;
}): Built<CoverageRequest> {
  const { client, settings, gender, relationship } = input;
  const missing: string[] = [];
  const payerIdentifier = payerIdFor(settings, client.insurance);
  if (!clean(client.insurance)) missing.push('MCO on the client record');
  else if (!payerIdentifier) missing.push(`Availity payer ID for ${clean(client.insurance)}`);
  const npi = digits(settings.providerNpi);
  if (npi.length !== 10) missing.push('Agency NPI (10 digits)');
  if (!clean(settings.providerName)) missing.push('Agency provider name');
  if (!clean(client.member_id)) missing.push('Member ID');
  if (!client.date_of_birth) missing.push('Date of birth');
  if (!clean(client.first_name) || !clean(client.last_name)) missing.push('Client name');
  if (missing.length) return { body: null, missing };

  const ein = digits(settings.providerEin);
  const body: CoverageRequest = {
    payerIdentifier,
    providerNpi: npi,
    providerLastName: clean(settings.providerName),
    providerType: 'Professional',
    memberIdentifier: clean(client.member_id),
    patientLastName: clean(client.last_name),
    patientFirstName: clean(client.first_name),
    patientBirthDate: client.date_of_birth!.slice(0, 10),
    subscriberRelationshipCode: RELATIONSHIP_CODE[relationship],
    asOfDate: input.asOfDate ?? todayAgency(),
    serviceTypes: [SERVICE_TYPE_CODE],
  };
  if (ein.length === 9) body.providerTaxIdentifier = ein;
  if (clean(settings.city)) body.providerCity = clean(settings.city);
  if (stateCode(settings.state)) body.providerState = stateCode(settings.state);
  if (digits(settings.zip)) body.providerZipCode = digits(settings.zip);
  if (gender) body.patientGender = gender;
  return { body, missing };
}

export type CoverageState = 'active' | 'inactive' | 'pending' | 'not_found' | 'error';

export const COVERAGE_LABEL: Record<CoverageState, string> = {
  active: 'Active coverage',
  inactive: 'Coverage not active',
  pending: 'Waiting for the payer',
  not_found: 'Member not found',
  error: 'Could not check',
};

export interface CoverageSummary {
  state: CoverageState;
  identifier: string | null;
  payerName: string | null;
  plans: { status: string; description: string | null; start: string | null; end: string | null }[];
  /** The member ID the payer answered with, when it differs from the one sent. */
  memberIdChanged: string | null;
  messages: string[];
}

const day = (s: unknown) => (typeof s === 'string' && s.length >= 10 ? s.slice(0, 10) : null);

/**
 * Availity's coverage answer. statusCode 4 is complete; a plan's statusCode 1
 * is active coverage and 6 is inactive (the sandbox's terminated member).
 */
export function summarizeCoverage(httpStatus: number, body: any, sentMemberId?: string | null): CoverageSummary {
  const out: CoverageSummary = {
    state: 'error', identifier: body?.identifier ?? null, payerName: body?.payer?.name ?? null,
    plans: [], memberIdChanged: null, messages: errorMessages(body),
  };
  if (httpStatus >= 400) {
    if (out.messages.some((m) => /member/i.test(m) && /not found|invalid/i.test(m))) out.state = 'not_found';
    return out;
  }
  if (httpStatus === 202 || body?.statusCode === '0' || /progress/i.test(body?.status ?? '')) {
    out.state = 'pending';
    return out;
  }
  out.plans = (body?.plans ?? []).map((p: any) => ({
    status: String(p.status ?? ''),
    description: p.description ?? null,
    start: day(p.eligibilityStartDate ?? p.coverageStartDate ?? p.planStartDate),
    end: day(p.eligibilityEndDate ?? p.coverageEndDate ?? p.planEndDate),
  }));
  const codes: string[] = (body?.plans ?? []).map((p: any) => String(p.statusCode ?? ''));
  if (codes.includes('1')) out.state = 'active';
  else if (codes.length) out.state = 'inactive';
  else if (body?.validationMessages?.length || out.messages.length) out.state = 'not_found';
  for (const v of body?.validationMessages ?? []) {
    const text = v?.errorMessage ?? v?.message ?? v?.code;
    if (text) out.messages.push(String(text));
  }
  const answered = clean(body?.subscriber?.memberIdentifier);
  if (sentMemberId && answered && answered.toUpperCase() !== clean(sentMemberId).toUpperCase()) out.memberIdChanged = answered;
  return out;
}

// ---------------------------------------------------------------------------
// Claim submission (837P): POST /api/v1/claims
// ---------------------------------------------------------------------------

export interface ClaimRequest {
  claim: {
    patient: {
      lastName: string; firstName: string; birthDate: string;
      genderCode: 'F' | 'M'; subscriberRelationshipCode: string;
    };
    subscriber: { memberIdentifier: string };
    billingProvider: {
      lastName: string; npi: string; taxIdentifier: { ein: string };
      specialtyCode?: string; addressLine1: string; city: string; stateCode: string; zipCode: string;
      countryCode: 'US';
      contactInformation?: { contactName: string; methods: { phone?: string; fax?: string } };
    };
    payer: { identifier: string; claimFilingIndicatorCode: string; responsibilitySequenceCode: 'P' };
    claimInformation: {
      controlNumber: string;
      placeOfServiceCode: string;
      frequencyTypeCode: '1';
      benefitsAssignmentCertification: 'Y';
      providerAcceptAssignmentCode: 'A';
      informationReleaseCode: 'Y';
      providerSignatureOnFile: 'Y';
      priorAuthorizationNumber?: string;
      diagnoses: { code: string }[];
      serviceLines: {
        procedureCode: string; modifierCode1?: string; amount: string; quantity: '1'; quantityTypeCode: 'UN';
        fromDate: string; toDate: string; placeOfServiceCode: string; diagnosisCodePointer1: string;
      }[];
    };
    submitter: Record<string, never>;
  };
  type: 'PC';
  customerIdentifier: string;
  payerIdentifier: string;
}

export function claimRequest(input: {
  client: AvailityClient;
  settings: AvailityProviderSettings;
  gender: AvailityGender;
  relationship: Relationship;
  selected: BillableCycle;
  diagnosisCode: string;
}): Built<ClaimRequest> {
  const { client, settings, gender, relationship, selected, diagnosisCode } = input;
  const missing: string[] = [];
  const payerIdentifier = payerIdFor(settings, client.insurance);
  if (!clean(client.insurance)) missing.push('MCO on the client record');
  else if (!payerIdentifier) missing.push(`Availity payer ID for ${clean(client.insurance)}`);
  if (!clean(settings.customerIdentifier)) missing.push('Availity customer ID');
  const npi = digits(settings.providerNpi);
  const ein = digits(settings.providerEin);
  if (npi.length !== 10) missing.push('Agency NPI (10 digits)');
  if (ein.length !== 9) missing.push('Agency EIN (9 digits)');
  for (const [k, label] of [
    ['providerName', 'Agency provider name'],
    ['addressLine1', 'Agency billing address'],
    ['city', 'Agency city'],
    ['state', 'Agency state'],
  ] as const) if (!clean(settings[k])) missing.push(label);
  if (!digits(settings.zip)) missing.push('Agency ZIP code');
  if (clean(settings.state) && !stateCode(settings.state)) missing.push('Agency state as a two-letter code');
  if (!clean(client.member_id)) missing.push('Member ID');
  if (!client.date_of_birth) missing.push('Date of birth');
  if (!gender) missing.push('Gender');
  const control = patientControlNumber(client);
  if (!control) missing.push('Patient control number');
  const dx = diagnosisCode.trim().toUpperCase();
  if (!dx) missing.push('Diagnosis code');
  else if (findDiagnosisCode(dx)?.billable === false) missing.push(`${dx} is a category, not a billable diagnosis code`);
  const charge = selected.cycle.billed_amount ?? rateForLevel(client.level_of_need) ?? null;
  if (charge === null) missing.push('Charge amount (no level of need)');
  if (!selected.billable) missing.push('Billing period is past the six-month window');
  if (missing.length) return { body: null, missing };

  const modifier = clean(selected.modifier) || clean(settings.defaultModifier);
  const auth = cleanAuthorizationNumber(selected.priorAuthNumber);
  const pointer = dottedDiagnosis(dx);
  const phone = digits(settings.phone);
  const fax = digits(settings.fax);

  const line: ClaimRequest['claim']['claimInformation']['serviceLines'][number] = {
    procedureCode: PROCEDURE_CODE,
    amount: charge!.toFixed(2),
    quantity: '1',
    quantityTypeCode: 'UN',
    fromDate: selected.cycle.cycle_start,
    toDate: selected.cycle.cycle_end,
    placeOfServiceCode: PLACE_OF_SERVICE_CODE,
    diagnosisCodePointer1: pointer,
  };
  if (modifier) line.modifierCode1 = modifier.toUpperCase().slice(0, 2);

  const body: ClaimRequest = {
    claim: {
      patient: {
        lastName: clean(client.last_name),
        firstName: clean(client.first_name),
        birthDate: client.date_of_birth!.slice(0, 10),
        genderCode: GENDER_CODE[gender as Exclude<AvailityGender, ''>],
        subscriberRelationshipCode: RELATIONSHIP_CODE[relationship],
      },
      subscriber: { memberIdentifier: clean(client.member_id) },
      billingProvider: {
        lastName: clean(settings.providerName),
        npi,
        taxIdentifier: { ein },
        addressLine1: clean(settings.addressLine1),
        city: clean(settings.city),
        stateCode: stateCode(settings.state),
        zipCode: digits(settings.zip),
        countryCode: 'US',
      },
      payer: { identifier: payerIdentifier, claimFilingIndicatorCode: CLAIM_FILING_INDICATOR_CODE, responsibilitySequenceCode: 'P' },
      claimInformation: {
        controlNumber: control,
        placeOfServiceCode: PLACE_OF_SERVICE_CODE,
        frequencyTypeCode: '1',
        benefitsAssignmentCertification: 'Y',
        providerAcceptAssignmentCode: 'A',
        informationReleaseCode: 'Y',
        providerSignatureOnFile: 'Y',
        diagnoses: [{ code: pointer }],
        serviceLines: [line],
      },
      submitter: {},
    },
    type: CLAIM_TYPE_CODE,
    customerIdentifier: clean(settings.customerIdentifier),
    payerIdentifier,
  };
  if (clean(settings.specialtyCode)) body.claim.billingProvider.specialtyCode = clean(settings.specialtyCode);
  if (clean(settings.contactName)) {
    body.claim.billingProvider.contactInformation = {
      contactName: clean(settings.contactName),
      methods: { ...(phone ? { phone } : {}), ...(fax ? { fax } : {}) },
    };
  }
  if (auth) body.claim.claimInformation.priorAuthorizationNumber = auth;
  return { body, missing };
}

export type SubmissionState = 'received' | 'duplicate' | 'rejected' | 'unavailable' | 'error';

export const SUBMISSION_LABEL: Record<SubmissionState, string> = {
  received: 'Received by Availity',
  duplicate: 'Rejected as a duplicate',
  rejected: 'Rejected',
  unavailable: 'Availity unavailable',
  error: 'Not sent',
};

export interface SubmissionSummary {
  state: SubmissionState;
  /** Availity's transaction ID, kept on the billing period. */
  transactionId: string | null;
  status: string | null;
  messages: string[];
}

export function summarizeSubmission(httpStatus: number, body: any): SubmissionSummary {
  const messages = errorMessages(body);
  const base = { transactionId: body?.identifier ?? null, status: body?.transactionStatus ?? null, messages };
  if (httpStatus >= 200 && httpStatus < 300) {
    if (body?.statusMessage) messages.push(String(body.statusMessage));
    return { ...base, state: 'received' };
  }
  if (messages.some((m) => /duplicate/i.test(m))) return { ...base, state: 'duplicate' };
  if (httpStatus === 503 || httpStatus === 504) return { ...base, state: 'unavailable' };
  if (httpStatus === 400) return { ...base, state: 'rejected' };
  return { ...base, state: 'error' };
}

// ---------------------------------------------------------------------------
// Claim status (276/277): POST then GET /api/v1/claim-status/summarySearch
// ---------------------------------------------------------------------------

export interface StatusSearchRequest {
  payerIdentifier: string;
  requestType: 'MEMBER_ID';
  memberIdentifier: string;
  providerNpi: string;
  providerTaxIdentifier?: string;
  fromDate: string;
  toDate: string;
}

export function statusSearchRequest(input: {
  client: AvailityClient;
  settings: AvailityProviderSettings;
  fromDate: string;
  toDate: string;
}): Built<StatusSearchRequest> {
  const { client, settings } = input;
  const missing: string[] = [];
  const payerIdentifier = payerIdFor(settings, client.insurance);
  if (!payerIdentifier) missing.push(clean(client.insurance) ? `Availity payer ID for ${clean(client.insurance)}` : 'MCO on the client record');
  const npi = digits(settings.providerNpi);
  if (npi.length !== 10) missing.push('Agency NPI (10 digits)');
  if (!clean(client.member_id)) missing.push('Member ID');
  if (missing.length) return { body: null, missing };
  const ein = digits(settings.providerEin);
  return {
    body: {
      payerIdentifier,
      requestType: 'MEMBER_ID',
      memberIdentifier: clean(client.member_id),
      providerNpi: npi,
      ...(ein.length === 9 ? { providerTaxIdentifier: ein } : {}),
      fromDate: input.fromDate,
      toDate: input.toDate,
    },
    missing,
  };
}

export interface ClaimStatusItem {
  claimNumber: string | null;
  /** Our patient control number, as the payer echoes it. */
  accountNumber: string | null;
  status: string;
  category: string | null;
  fromDate: string | null;
  toDate: string | null;
  billed: number | null;
  paid: number | null;
  finalizedDate: string | null;
}

export interface StatusSummary {
  /** True while the payer has not answered and the search should be read again. */
  pending: boolean;
  /** The search to read again. */
  identifier: string | null;
  items: ClaimStatusItem[];
  expired: boolean;
  messages: string[];
}

const money = (v: any): number | null => {
  const n = Number(v?.value ?? v);
  return Number.isFinite(n) ? n : null;
};

/** Words for Availity's status, e.g. "Finalized · Accepted for processing". */
function statusWords(item: any): string {
  const parts = [item?.categoryCodeDescription, item?.statusCodeDescription].map(clean).filter(Boolean);
  return parts.length ? Array.from(new Set(parts)).join(' · ') : clean(item?.status) || 'No status';
}

export function summarizeStatus(httpStatus: number, body: any): StatusSummary {
  const out: StatusSummary = {
    pending: false, identifier: body?.identifier ?? body?.traceIds?.AVAILITY_TRACE_ID ?? null,
    items: [], expired: httpStatus === 410, messages: errorMessages(body),
  };
  if (httpStatus === 202) { out.pending = true; return out; }
  if (httpStatus >= 400) return out;
  const items = body?.items ?? (body?.claim ? [body.claim] : []);
  out.items = items.map((i: any) => ({
    claimNumber: i.claimNumber ?? null,
    accountNumber: i.patient?.accountNumber ?? null,
    status: statusWords(i),
    category: i.categoryCode ?? null,
    fromDate: i.fromDate ?? null,
    toDate: i.toDate ?? null,
    billed: money(i.amounts?.BILLED),
    paid: money(i.amounts?.INSURANCE_TOTAL_PAID),
    finalizedDate: i.finalizedDate ?? null,
  }));
  return out;
}

/** The status items that belong to one billing period: their dates fall inside it. */
export function statusForPeriod(items: ClaimStatusItem[], start: string, end: string): ClaimStatusItem[] {
  return items.filter((i) => i.fromDate && i.fromDate >= start && i.fromDate <= end);
}

// ---------------------------------------------------------------------------
// Remittance (835): POST /api/v1/remittance/checks/search and checks/details
// ---------------------------------------------------------------------------

export interface CheckSearchRequest {
  checkDateFrom: string;
  checkDateTo: string;
  organizationIdentifier: string;
  taxIdentifier: string;
  npi: string;
  payerIdentifier?: string;
  checkNumber?: string;
}

/** Availity refuses a check search over more than two years. */
export function checkSearchRequest(input: {
  settings: AvailityProviderSettings;
  from: string;
  to: string;
  payerIdentifier?: string;
  checkNumber?: string;
}): Built<CheckSearchRequest> {
  const { settings } = input;
  const missing: string[] = [];
  const npi = digits(settings.providerNpi);
  const ein = digits(settings.providerEin);
  if (npi.length !== 10) missing.push('Agency NPI (10 digits)');
  if (ein.length !== 9) missing.push('Agency EIN (9 digits)');
  if (!input.from) missing.push('Check date from');
  if (!input.to) missing.push('Check date to');
  if (input.from && input.to) {
    if (input.from > input.to) missing.push('Check date from is after check date to');
    const limit = new Date(`${input.from}T00:00:00Z`);
    limit.setUTCFullYear(limit.getUTCFullYear() + 2);
    if (new Date(`${input.to}T00:00:00Z`) > limit) missing.push('Check dates span more than two years');
  }
  if (missing.length) return { body: null, missing };
  const body: CheckSearchRequest = {
    checkDateFrom: input.from, checkDateTo: input.to,
    organizationIdentifier: ein, taxIdentifier: ein, npi,
  };
  if (clean(input.payerIdentifier)) body.payerIdentifier = clean(input.payerIdentifier);
  if (clean(input.checkNumber)) body.checkNumber = clean(input.checkNumber);
  return { body, missing };
}

export interface CheckListItem {
  checkNumber: string;
  checkDate: string | null;
  amount: number | null;
  payerName: string | null;
  claimCount: number | null;
}

export function summarizeCheckSearch(httpStatus: number, body: any): { checks: CheckListItem[]; messages: string[] } {
  if (httpStatus >= 400) return { checks: [], messages: errorMessages(body) };
  const seen = new Set<string>();
  const checks: CheckListItem[] = [];
  for (const e of body?.edges ?? []) {
    const n = e?.node;
    if (!n?.checkNumber) continue;
    const key = `${n.checkNumber}|${day(n.checkDate)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    checks.push({
      checkNumber: n.checkNumber, checkDate: day(n.checkDate), amount: money(n.checkValue),
      payerName: n.payerName ?? null, claimCount: n.totalClaimCount ?? null,
    });
  }
  return { checks, messages: [] };
}

const toCents = (v: unknown): Cents => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};
const sumCents = (xs: Cents[]): number => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

/**
 * Availity's 835 check details as the same Remittance the PDF reader makes,
 * so the Payments review matches, balances and confirms it the same way.
 *
 * The claim number used for the check is the patient control number (CLP01):
 * that is what the app stores on a billing period when it files the claim.
 */
export function remittanceFromCheck(body: any): Remittance {
  const codes: Record<string, string> = {};
  const claims: RemitClaim[] = (body?.claimPaymentDetails ?? []).map((c: any, index: number) => {
    const problems: string[] = [];
    const lines: RemitLine[] = (c.serviceLines ?? []).map((s: any, n: number): RemitLine => {
      const proc = s.compositeMedicalProcedureIdentifiers?.[0];
      const procedure = proc
        ? [proc.productServiceIdentifierQualifier, proc.productServiceIdentifier, ...(proc.procedureModifiers ?? [])].filter(Boolean).join(':')
        : '';
      let contractual = 0;
      let patient = 0;
      let deductible = 0;
      const reasonCodes: string[] = [];
      for (const g of s.serviceLineAdjustments ?? []) {
        for (const a of g.adjustments ?? []) {
          const amount = toCents(a.monetaryValue) ?? 0;
          const group = clean(a.groupCode ?? g.groupCode).toUpperCase();
          const reason = clean(a.reasonCode);
          if (reason) reasonCodes.push(`${group}${reason}`);
          if (group === 'PR') { patient += amount; if (reason === '1') deductible += amount; }
          else contractual += amount;
        }
        if (g.groupCode && g.groupDescription) codes[g.groupCode] = g.groupDescription;
      }
      const remarkCodes: string[] = (s.healthCareRemarksCodes ?? [])
        .map((r: any) => clean(typeof r === 'string' ? r : r?.code ?? r?.remarkCode))
        .filter(Boolean);
      for (const v of s.serviceSupplementalValues ?? []) if (v?.code && v?.description) codes[v.code] = v.description;
      const charged = toCents(s.lineItemChargeValue);
      const paid = toCents(s.lineItemProviderPaymentValue);
      const lineProblems: string[] = [];
      const serviceStart = day(s.serviceDateFrom);
      const serviceEnd = day(s.serviceDateTo) ?? serviceStart;
      if (!serviceStart) lineProblems.push('No service dates.');
      if (charged === null) lineProblems.push('No charge.');
      const balances = charged !== null && paid !== null && charged - contractual - patient === paid;
      return {
        id: `api-${index}-${n}`,
        claimIndex: index,
        page: 1,
        serviceStart,
        serviceEnd,
        procedure,
        charged,
        claimAdjustment: contractual || null,
        providerAdjustment: null,
        allowed: toCents(s.allowedActual),
        deductible: deductible || null,
        paid,
        patientResponsibility: patient || null,
        reasonCodes,
        remarkCodes,
        confidence: !lineProblems.length && balances ? 'high' : 'low',
        problems: lineProblems,
      };
    });
    if (!lines.length) problems.push('The payer sent no service lines for this claim.');
    return {
      index,
      page: 1,
      printedName: c.patientFullName ?? null,
      memberId: c.patientIdentifier ?? null,
      claimNumber: c.patientAccountNumber ?? null,
      claimType: c.claimStatusCodeDescription ?? null,
      lines,
      subtotalCharged: toCents(c.totalClaimChargeValue),
      subtotalPaid: toCents(c.claimPaymentValue),
      problems,
    };
  });

  const problems: string[] = [];
  for (const a of body?.providerAdjustments ?? []) {
    problems.push(`The payer applied a provider-level adjustment${a?.reasonCode ? ` (${a.reasonCode})` : ''}.`);
  }
  const claimsPaid = sumCents(claims.map((c) => c.subtotalPaid));
  return {
    payer: body?.payerName ?? null,
    paymentDate: day(body?.checkDate),
    paymentNumber: body?.checkNumber ?? null,
    paymentAmount: toCents(body?.checkValue),
    totalPaid: claims.length ? claimsPaid : null,
    claims,
    codes,
    pageCount: 1,
    problems,
  };
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** Availity's error body as plain sentences, field errors first. */
export function errorMessages(body: any): string[] {
  if (!body || typeof body !== 'object') return typeof body === 'string' && body.trim() ? [body.trim()] : [];
  const out: string[] = [];
  for (const e of Array.isArray(body.errors) ? body.errors : []) {
    const text = clean(e?.errorMessage ?? e?.message);
    if (text) out.push(text);
  }
  if (!out.length) {
    for (const k of ['userMessage', 'developerMessage', 'error']) {
      const text = clean(typeof body[k] === 'string' ? body[k] : '');
      if (text) { out.push(text); break; }
    }
  }
  return Array.from(new Set(out));
}
