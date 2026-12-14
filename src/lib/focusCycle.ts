// The billing period another page asked to open (the admin overview's Open
// claim). Index.tsx sets it from the navigation state; the client's Billing
// tab takes it once, scrolls to that period and highlights it.
let pending: string | null = null;

export function setFocusCycle(id: string | null | undefined): void {
  pending = id ?? null;
}

/** The waiting period id, cleared so it applies only once. */
export function takeFocusCycle(): string | null {
  const id = pending;
  pending = null;
  return id;
}
