// What each MCO supports through Availity, from Availity's live Payer List
// read with the agency's Pay as You Go keys on 12/29/2026, and the live
// eligibility check that day (Horizon and Wellpoint answered; UnitedHealthcare
// has no route; Aetna eligibility is portal only).
//
// - Eligibility: Horizon and Wellpoint by API; Aetna on the Availity portal;
//   UnitedHealthcare on its own provider portal.
// - Claims: none by API. All four take an 837P file through Availity's batch
//   mailbox.
// - Claim status: Horizon, Wellpoint and Aetna by API; UnitedHealthcare on its
//   own portal.
//
// Keyed by the MCO name on the client record.

export type Route = 'api' | 'availity' | 'uhc';

export interface McoRoute {
  /** The payer ID on Availity's Payer List. */
  payerId: string;
  /** The payer's name as Availity lists it. */
  payerName: string;
  eligibility: Route;
  claimStatus: Route;
}

export const MCO_ROUTES: Record<string, McoRoute> = {
  Horizon: { payerId: '22326', payerName: 'HORIZON NEW JERSEY HEALTH', eligibility: 'api', claimStatus: 'api' },
  Wellpoint: { payerId: 'WLPNT', payerName: 'WELLPOINT', eligibility: 'api', claimStatus: 'api' },
  Aetna: { payerId: '46320', payerName: 'AETNA BETTER HEALTH NEW JERSEY', eligibility: 'availity', claimStatus: 'api' },
  UnitedHealthcare: { payerId: '86047', payerName: 'UNITEDHEALTHCARE COMMUNITY PLAN NEW JERSEY', eligibility: 'uhc', claimStatus: 'uhc' },
};

export const PORTAL: Record<Exclude<Route, 'api'>, { label: string; url: string }> = {
  availity: { label: 'Open Availity', url: 'https://apps.availity.com/' },
  uhc: { label: 'Open UnitedHealthcare provider portal', url: 'https://www.uhcprovider.com/' },
};

export function routeFor(mco: string | null | undefined): McoRoute | null {
  const key = (mco ?? '').trim();
  if (!key) return null;
  return MCO_ROUTES[key] ?? Object.entries(MCO_ROUTES).find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1] ?? null;
}
