/**
 * The next value of a multiple-choice group after a press.
 *
 * Known options come back in the options' order (the saved list never depends on press order).
 * Values this build does not offer as an option (a capability the server knows and this build
 * doesn't) are kept as they were, after the known ones: the group can't show or toggle them, so
 * saving the form for an unrelated change must never remove them.
 */
export function nextChoices<T extends string>(
  value: readonly T[],
  options: readonly { id: T }[],
  selected: Iterable<unknown>,
): T[] {
  const on = new Set(selected);
  const known = new Set<T>(options.map((o) => o.id));
  const picked = options.filter((o) => on.has(o.id)).map((o) => o.id);
  const unknown = value.filter((v, i) => !known.has(v) && value.indexOf(v) === i);
  return [...picked, ...unknown];
}
