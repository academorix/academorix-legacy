import { slimAuthData } from "@academorix/backend-kit/auth-data";

import type { AuthData } from "./auth-data";

/*
 * AuthData read back from where it was kept (ACA-3113, the rest of ACA-3009 / ACA-2952 trace leak
 * lane 1). The authHandler answers ids only since lane 1: no display name, no session row id
 * (`slimAuthData`, @academorix/backend-kit/auth-data). AuthData kept before that release can still
 * carry them: a `<service>-job-requested` or `sample-load-requested` message in flight at the
 * deploy, a queued job's stored actor. Whatever passes it on (`{ authData }` into a run endpoint,
 * which Encore writes into the hop's `x-encore-meta-authdata` header and the trace) reads it
 * through here first, so an old copy runs with exactly the keys a new one has.
 *
 * The assistant's caches keep no AuthData (they key by tenant and user ids and keep tokens,
 * hashes and previews), so nothing there needs this.
 */

/**
 * A stored or in-flight AuthData with only the allowed keys (`AUTH_DATA_KEYS`, and
 * `ACTING_FOR_KEYS` inside `actingFor`): an old copy's `displayName`, `sessionID` or any other
 * dropped key is gone; an absent key stays absent. Narrowed types (`& { tenantID: string }`) are
 * kept: every allowed key the input had is copied unchanged.
 *
 * @param stored - The AuthData as it was kept (a Pub/Sub message's `actor`, a stored job actor).
 * @returns The same AuthData with ids and authorization state only.
 */
export function readStoredAuthData<T extends AuthData>(stored: T): T {
  return slimAuthData(stored) as T;
}
