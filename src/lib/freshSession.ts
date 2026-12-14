// A sign-in that has run out is renewed once, quietly, before anyone is told.
import { supabase } from '@/integrations/supabase/client';
import { isSignInError } from '@/lib/errorMessages';

/**
 * Run a save. If it fails only because the sign-in ran out, renew the sign-in
 * and run it once more. Use it only for saves that are safe to repeat: a
 * failed sign-in check means the first attempt wrote nothing.
 */
export async function withFreshSession<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!isSignInError(err)) throw err;
    const { error } = await supabase.auth.refreshSession();
    if (error) throw err;
    return run();
  }
}
