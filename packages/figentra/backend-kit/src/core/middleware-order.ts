/*
 * The explicit middleware order (ACA-193). A service lists its middlewares by phase and gets them
 * back in the one order every service shares, so a guard can never run after the code it guards:
 *
 *   principal   who is calling may call this endpoint at all (realm, authority, personal)
 *   read-only   a read-only session or tenant refuses writes
 *   residency   the tenant's data region is the one this cell serves
 *   tenant      tenant state (suspended, plan gates)
 *   session     impersonation and support recording
 *   service     the service's own middlewares, last
 *
 * Within a phase the given order stands. A phase may hold several entries; an unknown phase or a
 * name listed twice throws at start-up, never per request. Product-free and pure: the entries are
 * whatever the runtime's middleware type is.
 */

export const MIDDLEWARE_PHASES = [
  "principal",
  "read-only",
  "residency",
  "tenant",
  "session",
  "service",
] as const;

export type MiddlewarePhase = (typeof MIDDLEWARE_PHASES)[number];

export interface MiddlewareEntry<M> {
  /** A stable name (errors and tests name it). */
  name: string;
  phase: MiddlewarePhase;
  middleware: M;
}

/** The middlewares in the shared phase order (stable within a phase). */
export function orderMiddlewares<M>(entries: readonly MiddlewareEntry<M>[]): M[] {
  const seen = new Set<string>();
  for (const e of entries) {
    if (!MIDDLEWARE_PHASES.includes(e.phase))
      throw new Error(`middleware ${e.name}: unknown phase ${String(e.phase)}`);
    if (seen.has(e.name)) throw new Error(`middleware ${e.name} is listed twice`);
    seen.add(e.name);
  }
  const rank = (p: MiddlewarePhase) => MIDDLEWARE_PHASES.indexOf(p);
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e.phase) - rank(b.e.phase) || a.i - b.i)
    .map(({ e }) => e.middleware);
}

/** The phase order as names, for a check that a hand-written list follows it. */
export function middlewareOrderProblem(
  phases: readonly MiddlewarePhase[],
): { at: number; phase: MiddlewarePhase } | null {
  for (let i = 1; i < phases.length; i++)
    if (MIDDLEWARE_PHASES.indexOf(phases[i]!) < MIDDLEWARE_PHASES.indexOf(phases[i - 1]!))
      return { at: i, phase: phases[i]! };
  return null;
}
