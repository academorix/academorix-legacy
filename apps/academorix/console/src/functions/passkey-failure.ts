import {
  isPasskeyCeremonyFailure,
  passkeyBreadcrumb,
  passkeyErrorName,
  passkeyFailureReport,
  type PasskeyApp,
  type PasskeyCeremony,
} from "@academorix/identity";

import { isDesktop } from "./desktop-env.function";
import { addPasskeyBreadcrumb } from "./error-reporting.function";
import { identity } from "./identity.function";

/*
 * A passkey ceremony failed in the console (ACA-2765): report it value-free to
 * `POST /identity/passkey/client-failed` (the ceremony, the error name read through the one shared
 * map, the app; never a credential id, an email or a message) and add the same facts as one Sentry
 * breadcrumb. Only failures of the ceremony itself (the browser's sheet), never a server or network
 * answer. Fire and forget: what the person reads never waits for it.
 */

/** The console in a browser, or inside the desktop shell. */
export const consolePasskeyApp = (): PasskeyApp => (isDesktop() ? "desktop" : "console");

export function reportPasskeyFailure(e: unknown, ceremony: PasskeyCeremony): void {
  if (!isPasskeyCeremonyFailure(e)) return;
  const facts = passkeyFailureReport(passkeyErrorName(e), ceremony, consolePasskeyApp());
  addPasskeyBreadcrumb(passkeyBreadcrumb(facts));
  void identity.reportPasskeyFailure(facts).catch(() => false);
}
