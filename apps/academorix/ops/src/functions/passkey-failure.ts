import {
  isPasskeyCeremonyFailure,
  passkeyErrorName,
  passkeyFailureReport,
  type PasskeyCeremony,
} from "@academorix/identity";

import { identity } from "./backend.function";

/*
 * A passkey ceremony failed in Ops (ACA-2765): report it value-free to
 * `POST /identity/passkey/client-failed` (the ceremony, the error name read through the one shared
 * map, `ops`; never a credential id, an email or a message). Ops reports no errors to Sentry, so
 * this security event is its trail. Only failures of the browser's own sheet, never a server or
 * network answer. Fire and forget.
 */
export function reportPasskeyFailure(e: unknown, ceremony: PasskeyCeremony): void {
  if (!isPasskeyCeremonyFailure(e)) return;
  void identity
    .reportPasskeyFailure(passkeyFailureReport(passkeyErrorName(e), ceremony, "ops"))
    .catch(() => false);
}
