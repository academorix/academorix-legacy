import { Service } from "encore.dev/service";

import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  suspendedGuard,
} from "../../lib/read-only";
import { principalGuard } from "../../lib/principal-guard";

/**
 * verification — provider-neutral identity verification orchestration (backlog 17, KYC first):
 * cases, attempts, evidence references (never evidence), consent records, a versioned policy
 * engine, provider adapters (Didit) and the signed, idempotent provider webhook.
 *
 * Product-agnostic (placement test). It returns a result; the domain service decides what the
 * result permits. `humanOnly`: starting a check is a person's act, never an API key's.
 */
export default new Service("verification", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    suspendedGuard,
  ],
});
