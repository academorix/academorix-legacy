import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { openSessionRefWith, sealSessionRefWith } from "./session-ref-core";
import { authSecret } from "../services/secrets.service";

/*
 * The session as an opaque handle in AuthData (ACA-2952 trace leak lane 1, CTO 1 Dec 2026).
 *
 * Encore writes the whole AuthData into every sampled auth span and every `x-encore-meta-authdata`
 * header, so AuthData carries no session row id. The authHandler seals the Better Auth session id
 * into `sessionRef` instead: AES-256-GCM under a key derived from BetterAuthSecret, with a synthetic
 * nonce (an HMAC of the id), so one session always gives the same handle. That makes it a stable
 * per-session key other services may compare or hash (a step-up bound to its session, the front
 * desk station's holder), while only identity can open it back into the row id (`sessionIdOf`). A
 * handle that does not open (another key, tampered, made up) is no session at all.
 *
 * Local / test only: with BetterAuthSecret unset (always under `encore test`) a fixed, obviously
 * non-secret development key is used; `authSecret()` throws anywhere else when it is missing, so a
 * deployment fails closed, as the backup codes and the one-time links do.
 */

const LOCAL_KEY = "academorix-local-session-ref-key";
const secret = (): string => authSecret() ?? LOCAL_KEY;

/** The opaque handle of a Better Auth session id, or null for no session. */
export const sealSessionRef = (sessionId: string | null | undefined): string | null =>
  sealSessionRefWith(secret(), sessionId);

/** The Better Auth session id inside a handle, or null when it is absent or does not open. */
export const openSessionRef = (ref: string | null | undefined): string | null =>
  openSessionRefWith(secret(), ref);

/** The caller's Better Auth session id (identity only), or null when the credential is no session. */
export const sessionIdOf = (a: Pick<AuthData, "sessionRef"> | null | undefined): string | null =>
  openSessionRef(a?.sessionRef);
