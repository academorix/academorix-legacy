import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { humanOnly, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * verification — provider-neutral identity verification orchestration (backlog 17, KYC + KYB):
 * cases, attempts, evidence references (never evidence), consent records, a versioned policy
 * engine, provider adapters (Didit), KYB key-person aggregation, retention / deletion jobs and the
 * signed, idempotent provider webhook.
 *
 * Product-agnostic (placement test). It returns a result; the domain service decides what the
 * result permits. `humanOnly`: starting a check is a person's act, never an API key's; an
 * operator inside a support session can read but never consent to or start a check as the member
 * (refused in api.ts; `impersonationGuard` records every call). The public provider webhook (`auth: false`) is
 * outside all three.
 */
export default new Service("verification", {
  middlewares: [humanOnly, readOnlyGuard, impersonationGuard(supportRecorder)],
});
