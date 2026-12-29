// A payment file (X12 835, 005010X221A1) from Availity's mailbox, read into
// the same Remittance the payment review uses for a remittance PDF or the
// remittance API (src/lib/remittance/read.ts). One file can hold several
// payments (one ST to SE each); each becomes its own Remittance.
//
// The claim number is the patient control number the claim was sent with
// (CLP01), the same number the website stores on the billing period.
import type { Cents, RemitClaim, RemitLine, Remittance } from '@/lib/remittance/read';

interface Delims { element: string; component: string; segment: string }

function delimiters(text: string): Delims | null {
  const start = text.indexOf('ISA');
  if (start < 0 || text.length < start + 106) return null;
  const isa = text.slice(start, start + 106);
  return { element: isa[3], component: isa[104], segment: isa[105] };
}

const cents = (v: string | undefined): Cents => {
  if (v === undefined || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};
const date8 = (v: string | undefined): string | null =>
  v && /^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null;

/** CLP02, the payer's decision on the claim. */
const CLAIM_STATUS: Record<string, string> = {
  '1': 'Processed as primary', '2': 'Processed as secondary', '3': 'Processed as tertiary',
  '4': 'Denied', '19': 'Processed as primary, forwarded', '20': 'Processed as secondary, forwarded',
  '21': 'Processed as tertiary, forwarded', '22': 'Reversal of previous payment', '23': 'Not our claim, forwarded',
};

export function isPaymentFile(text: string): boolean {
  const d = delimiters(text);
  return !!d && text.includes(`ST${d.element}835${d.element}`);
}

export function readPaymentFile(text: string): Remittance[] {
  const d = delimiters(text);
  if (!d) return [];
  const segments = text
    .split(d.segment)
    .map((s) => s.replace(/^[\r\n]+/, '').trim())
    .filter(Boolean)
    .map((s) => s.split(d.element));

  const out: Remittance[] = [];
  let r: Remittance | null = null;
  let claim: RemitClaim | null = null;
  let line: RemitLine | null = null;
  let inPayer = false;

  const closeLine = () => {
    if (claim && line) {
      if (!line.serviceStart) line.problems.push('No service dates.');
      if (!line.serviceEnd) line.serviceEnd = line.serviceStart;
      const adj = (line.claimAdjustment ?? 0) + (line.patientResponsibility ?? 0);
      if (line.charged !== null && line.paid !== null) {
        line.confidence = line.charged - adj === line.paid && !line.problems.length ? 'high' : 'low';
        if (line.charged - adj !== line.paid) line.problems.push('The line amounts do not add up.');
      } else line.confidence = 'low';
      claim.lines.push(line);
    }
    line = null;
  };
  const closeClaim = () => {
    closeLine();
    if (r && claim) {
      if (!claim.lines.length) claim.problems.push('The payer sent no service lines for this claim.');
      r.claims.push(claim);
    }
    claim = null;
  };
  const closePayment = () => {
    closeClaim();
    if (r) {
      const paid = r.claims.reduce<number | null>((sum, c) => (c.subtotalPaid === null || sum === null ? null : sum + c.subtotalPaid), 0);
      r.totalPaid = r.claims.length ? paid : null;
      out.push(r);
    }
    r = null;
  };

  for (const e of segments) {
    const id = e[0];
    if (id === 'ST' && e[1] === '835') {
      closePayment();
      r = { payer: null, paymentDate: null, paymentNumber: null, paymentAmount: null, totalPaid: null, claims: [], codes: {}, pageCount: 1, problems: [] };
      inPayer = false;
      continue;
    }
    if (!r) continue;
    switch (id) {
      case 'BPR':
        r.paymentAmount = cents(e[2]);
        r.paymentDate = date8(e[16]);
        break;
      case 'TRN':
        if (e[1] === '1') r.paymentNumber = e[2] ?? null;
        break;
      case 'N1':
        inPayer = e[1] === 'PR';
        if (inPayer) r.payer = e[2] ?? null;
        break;
      case 'CLP': {
        closeClaim();
        claim = {
          index: r.claims.length, page: 1, printedName: null, memberId: null,
          claimNumber: e[1] || null,
          claimType: CLAIM_STATUS[e[2]] ?? (e[2] ? `Status ${e[2]}` : null),
          lines: [], subtotalCharged: cents(e[3]), subtotalPaid: cents(e[4]), problems: [],
        };
        if (e[2] === '22') claim.problems.push('This is a reversal of an earlier payment.');
        break;
      }
      case 'NM1':
        if (claim && e[1] === 'QC') {
          claim.printedName = [e[4], e[3]].filter(Boolean).join(' ') || null;
          claim.memberId = e[9] || claim.memberId;
        }
        if (claim && e[1] === 'IL' && e[9]) claim.memberId = e[9];
        break;
      case 'SVC': {
        if (!claim) break;
        closeLine();
        const proc = (e[1] ?? '').split(d.component);
        line = {
          id: `x12-${out.length}-${claim.index}-${claim.lines.length}`, claimIndex: claim.index, page: 1,
          serviceStart: null, serviceEnd: null,
          procedure: proc.filter(Boolean).join(':'),
          charged: cents(e[2]), claimAdjustment: null, providerAdjustment: null, allowed: null, deductible: null,
          paid: cents(e[3]), patientResponsibility: null, reasonCodes: [], remarkCodes: [], confidence: 'low', problems: [],
        };
        break;
      }
      case 'DTM':
        if (line && (e[1] === '472' || e[1] === '150')) line.serviceStart = date8(e[2]);
        if (line && (e[1] === '472' || e[1] === '151')) line.serviceEnd = date8(e[2]);
        break;
      case 'CAS': {
        // Group, then up to six reason / amount / quantity triples.
        const group = e[1];
        for (let i = 2; i + 1 < e.length; i += 3) {
          const reason = e[i];
          const amount = cents(e[i + 1]) ?? 0;
          if (!reason) continue;
          if (line) {
            line.reasonCodes.push(`${group}${reason}`);
            if (group === 'PR') {
              line.patientResponsibility = (line.patientResponsibility ?? 0) + amount;
              if (reason === '1') line.deductible = (line.deductible ?? 0) + amount;
            } else line.claimAdjustment = (line.claimAdjustment ?? 0) + amount;
          } else if (claim) claim.problems.push(`The payer adjusted the whole claim (${group}${reason}).`);
        }
        break;
      }
      case 'AMT':
        if (line && e[1] === 'B6') line.allowed = cents(e[2]);
        break;
      case 'LQ':
        if (line && e[2]) line.remarkCodes.push(e[2]);
        break;
      case 'PLB':
        closeClaim();
        r.problems.push('The payer applied a provider-level adjustment.');
        break;
      case 'SE':
        closePayment();
        break;
    }
  }
  closePayment();
  return out;
}
