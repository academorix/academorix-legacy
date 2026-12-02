import {
  passkeyBreadcrumb,
  passkeyErrorName,
  passkeyFailureReport,
  type PasskeyCeremony,
} from "@academorix/identity";

import { addPasskeyBreadcrumb } from "./error-reporting.function";
import { identity } from "./identity.function";

/*
 * A passkey ceremony failed on the phone (ACA-2765): report it value-free, the same three facts a
 * browser reports (the ceremony, the WebAuthn name the shared map gave the native error, `mobile`),
 * to `POST /identity/passkey/client-failed` and as one Sentry breadcrumb. Never a credential id, an
 * email or a message. Fire and forget: the line the person reads never waits for it.
 */
export function reportPasskeyFailure(e: unknown, ceremony: PasskeyCeremony): void {
  const facts = passkeyFailureReport(passkeyErrorName(e), ceremony, "mobile");
  addPasskeyBreadcrumb(passkeyBreadcrumb(facts));
  void identity.reportPasskeyFailure(facts).catch(() => false);
}
