/**
 * The editor shows its own working copy of the saved preference. When the saved value is replaced
 * (the server answered, a refetch) the working copy is replaced with it; the same value changes
 * nothing. Compared by identity, as the query hands out a new object only when the data changed.
 */
export function preferenceNeedsSync<T>(seen: T, incoming: T): boolean {
  return seen !== incoming;
}
