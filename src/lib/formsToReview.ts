// Which completed forms an admin still has to review. The Admin dashboard's
// list, the count on the Admin Dashboard menu item and the sign-in popup all
// read from here, so the three always agree.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export const INTAKE = 'Client Intake';
export const HSP = 'Housing Stabilization Plan (HSP)';
/** Admins review the Client Intake and the HSP only. */
export const REVIEWED_TYPES = [INTAKE, HSP];
/** Forms completed more than this many days ago drop off the list. */
export const REVIEW_DAYS = 30;
export const REVIEW_SOURCES = ['created_in_app', 'manual_upload'];

/** Sent when a form is marked reviewed, so every count reads again. */
export const FORMS_REVIEW_CHANGED = 'forms-review-changed';

export const reviewSince = () => new Date(Date.now() - REVIEW_DAYS * 24 * 60 * 60 * 1000).toISOString();

// Newer than the generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const formReviews = () => (supabase.from as any)('form_reviews');

/** Keeps the forms not reviewed yet, or completed again since their review. */
export async function withoutReviewed<T extends { id: string; signed_at: string | null }>(forms: T[]): Promise<T[]> {
  const ids = forms.map((f) => f.id);
  const reviewed = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await formReviews().select('client_form_id, reviewed_at').in('client_form_id', ids.slice(i, i + 200));
    for (const x of (data ?? []) as { client_form_id: string; reviewed_at: string }[]) reviewed.set(x.client_form_id, x.reviewed_at);
  }
  return forms.filter((f) => {
    const at = reviewed.get(f.id);
    return !at || (!!f.signed_at && f.signed_at > at);
  });
}

export interface ReviewCount {
  total: number;
  intake: number;
  hsp: number;
}

export async function countFormsToReview(): Promise<ReviewCount> {
  const { data, error } = await supabase
    .from('client_forms')
    .select('id, form_type, signed_at')
    .in('status', ['submitted', 'approved'])
    .in('source', REVIEW_SOURCES)
    .in('form_type', REVIEWED_TYPES)
    .gte('signed_at', reviewSince());
  if (error) throw error;
  const waiting = await withoutReviewed((data ?? []) as { id: string; form_type: string; signed_at: string | null }[]);
  return {
    total: waiting.length,
    intake: waiting.filter((f) => f.form_type === INTAKE).length,
    hsp: waiting.filter((f) => f.form_type === HSP).length,
  };
}

/**
 * The number of forms waiting for review, for admins only (null for anyone
 * else, or before it has loaded). Read again every five minutes, on coming
 * back to the tab, and when a form is marked reviewed.
 */
export function useFormsToReviewCount(enabled: boolean): ReviewCount | null {
  const [count, setCount] = useState<ReviewCount | null>(null);

  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      setCount(await countFormsToReview());
    } catch {
      // Kept as it was; the next check tries again.
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setCount(null);
      return;
    }
    void load();
    const timer = window.setInterval(() => void load(), 5 * 60_000);
    const onChange = () => void load();
    window.addEventListener('focus', onChange);
    window.addEventListener(FORMS_REVIEW_CHANGED, onChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onChange);
      window.removeEventListener(FORMS_REVIEW_CHANGED, onChange);
    };
  }, [enabled, load]);

  return count;
}
