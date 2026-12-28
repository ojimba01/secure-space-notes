// Availity Extend: where calls go, and the sign-in token. Shared by the
// availity and availity-sandbox-check functions.

export type Mode = 'demo' | 'sandbox' | 'standard';

export const API_HOST = 'https://build.api.availity.com';
export const TOKEN_URL = 'https://avlogin.availity.com/oauth/v1/token';
export const BASE: Record<Mode, string> = {
  demo: `${API_HOST}/demo`,
  sandbox: `${API_HOST}/sandbox`,
  standard: API_HOST,
};

/** AVAILITY_MODE, demo unless set to sandbox or standard. */
export function mode(): Mode {
  const m = (Deno.env.get('AVAILITY_MODE') ?? 'demo').trim().toLowerCase();
  return m === 'sandbox' || m === 'standard' ? m : 'demo';
}

let cached: { token: string; until: number } | null = null;

export function forgetToken() {
  cached = null;
}

/** A bearer token, reused until a minute before it expires (Availity's last 15 minutes). */
export async function token(): Promise<string> {
  if (cached && Date.now() < cached.until) return cached.token;
  const id = Deno.env.get('AVAILITY_CLIENT_ID');
  const secret = Deno.env.get('AVAILITY_CLIENT_SECRET');
  if (!id || !secret) throw new Error('Availity credentials are not set.');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'auth_extend_m2m' }),
  });
  if (!res.ok) throw new Error(res.status === 401 ? 'Availity refused the Client ID or Client Secret.' : `Availity sign-in failed (${res.status}).`);
  const body = await res.json();
  const life = Number(body.expires_in) || 900;
  cached = { token: body.access_token, until: Date.now() + Math.max(life - 60, 30) * 1000 };
  return cached.token;
}

/**
 * Availity's sandbox answers only for its own made-up members (MBR1001,
 * NOTFOUND-1001 and so on). A real client's details must never be sent there,
 * so in sandbox mode any other member ID is refused before it leaves.
 */
export const SANDBOX_MEMBER = /^(MBR\d{3,12}|NOTFOUND-\d{1,8})$/;

/** Every member ID in a request body, wherever Availity's schemas put one. */
export function memberIds(body: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (typeof x === 'string' && /^(memberIdentifier|patientIdentifier|subscriberIdentifier|medicaidIdentifier)$/.test(k)) out.push(x.trim());
      else walk(x);
    }
  };
  walk(body);
  return out;
}
