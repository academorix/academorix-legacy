import { Service } from "encore.dev/service";

import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  suspendedGuard,
} from "../../lib/read-only";
import { principalGuard } from "../../lib/principal-guard";

/**
 * wallet — Apple Wallet and Google Wallet passes (row 2.21, ADR 0023). The QR on a pass is an
 * opaque, revocable token (only its hash is stored); the desk resolves it through `resolvePass`.
 * Product-agnostic: it never decides what a pass permits.
 * `humanOnly`: adding a pass to a phone is a person's act, never an API key's.
 */
export default new Service("wallet", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    humanOnly,
    suspendedGuard,
  ],
});
