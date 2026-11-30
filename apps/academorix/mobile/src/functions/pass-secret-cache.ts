/*
 * Drop an issued wallet pass from the mutation cache (HIGH RISK, a bearer secret). The answer of
 * `useIssueWalletPass` holds the one-time pass token (the in-app code), the Google save link and the
 * signed Apple file (`applePkpassBase64`). The hook keeps a settled mutation for the default 5
 * minutes (its factory takes no `gcTime: 0`: owed to the api package), and `reset()` only detaches
 * this screen's observer: the settled mutation, with the secrets in its `state.data`, stays in the
 * cache. So when the pass has been shown, and when the sheet closes, every cached mutation whose
 * answer carries a pass secret is removed. The mutation has no key to match, so the answer's shape
 * decides. No React import here.
 */

/** The part of the query client's mutation cache this helper uses. */
export interface MutationCacheLike {
  getAll(): readonly { state: { data?: unknown } }[];
  remove(mutation: never): void;
}

/** True when a mutation answer is an issued pass: a token beside a Google link or Apple file field. */
export function holdsPassSecret(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  const filled = (v: unknown) => typeof v === "string" && v.length > 0;
  if (filled(d.googleSaveUrl) || filled(d.applePkpassBase64)) return true;
  return filled(d.token) && ("googleSaveUrl" in d || "applePkpassBase64" in d);
}

/** Remove every cached mutation that holds a pass secret; returns how many were removed. */
export function dropPassMutations(cache: MutationCacheLike): number {
  let removed = 0;
  for (const m of cache.getAll()) {
    if (holdsPassSecret(m.state.data)) {
      cache.remove(m as never);
      removed += 1;
    }
  }
  return removed;
}

/**
 * The cache-time-zero half (MV3): a pass answer that SETTLES is removed as soon as its observers have
 * it, even if the sheet closed while the request was running (no screen then runs `dropPassMutations`).
 * The mutation cache calls this from its `onSettled`; the removal waits one tick so the observer that
 * issued the pass still receives the answer, which the flow copies into its own state.
 */
export function dropSettledPassSecret(
  cache: Pick<MutationCacheLike, "remove">,
  data: unknown,
  mutation: unknown,
): boolean {
  if (!holdsPassSecret(data)) return false;
  setTimeout(() => cache.remove(mutation as never), 0);
  return true;
}
