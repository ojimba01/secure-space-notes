// Whether a person has passed their required training (2027 Required Learning).
// Edge functions that run with the service key read past the row rules, so
// any that hand out client information ask the database first.
//
// Fails closed: an error from the check counts as not cleared, except when
// the training functions are not installed at all, which means there is no
// lock to honour yet.
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }> };

export async function isTrainingCleared(supabase: Rpc, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const { data, error } = await supabase.rpc('training_cleared', { _user_id: userId });
  if (error) return error.code === 'PGRST202' || error.code === '42883';
  return data === true;
}
