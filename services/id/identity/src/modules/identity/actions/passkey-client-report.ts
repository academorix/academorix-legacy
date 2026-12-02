import {
  PASSKEY_APPS,
  PASSKEY_CEREMONIES,
  PASSKEY_ERROR_NAMES,
  type PasskeyApp,
  type PasskeyCeremony,
  type PasskeyErrorName,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { getAuthData } from "~encore/auth";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { guard } from "../../../../../../platform/service-kit/errors";
import { hit, hitIp, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { isTrustedHostname } from "../services/better-auth.service";
import { signupAttempts } from "../../../infra/cache";
import { spendReportChallenge } from "./passkey-report-challenges";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";

/*
 * `POST /identity/passkey/client-failed` — a passkey ceremony failed in the browser or the app
 * (ACA-2765). On 28 Nov the owner's browser fetched passkey options three times and never
 * answered, and nothing told anyone why: a ceremony that never reaches `verify` was invisible.
 *
 * Value-free by construction: the page sends the ceremony (sign-in, step-up, adding a passkey),
 * the browser's error NAME and the app, each read strictly against the shared lists in
 * `@academorix/domain` (passkey-failure.ts); anything else reads as "UnknownError" or is refused
 * shape-wise by its type. The server adds the host it was called from (our own hosts only, else
 * "other"; the app sends none: "app"). Never a credential id, an email, a message or an origin
 * the page chose. Recorded as a `passkey.client_failed` security event and one log line.
 *
 * Who may report (anything else is answered `{ recorded: false }`, the same as a dropped report,
 * so the answer says nothing):
 *   - a caller with a session (the lock screen, a step-up, adding a passkey; a locked session too:
 *     it is how a failed unlock is seen). Not inside a support session (the operator's browser
 *     failing is not the member's failure).
 *   - a signed-out page that sends the challenge of a sign-in ceremony THIS server issued in the
 *     last 10 minutes (`passkeyReportChallenges`, the SHA-256 only). One report per challenge.
 *
 * Rate-limited (`PASSKEY_CLIENT_REPORT_LIMIT` per member, `PASSKEY_CLIENT_REPORT_IP_LIMIT` per
 * network for signed-out reports); a report over a limit is dropped quietly. It changes nothing
 * for the session and never counts against the step-up or code limits.
 */

export const PASSKEY_CLIENT_REPORT_LIMIT = {
  bucket: "passkey-client-report",
  max: 20,
  windowMs: 15 * 60_000,
} as const satisfies RateLimitRule;

export const PASSKEY_CLIENT_REPORT_IP_LIMIT = {
  bucket: "passkey-client-report-ip",
  max: 30,
  windowMs: 15 * 60_000,
} as const satisfies RateLimitRule;

/** Pure: a reported value read back strictly against a list (anything else is the fallback). */
export function oneOf<T extends string>(list: readonly T[], v: unknown, fallback: T): T {
  return list.find((x) => x === v) ?? fallback;
}

/**
 * Pure: the host to record. Only our own hosts are written as they are; another Origin (or one
 * that is not a URL) is "other"; no Origin at all (the phone app) is "app".
 */
export function reportHost(origin: string | undefined, trusted: (host: string) => boolean): string {
  if (!origin) return "app";
  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return "other";
  }
  return host.length <= 64 && /^[a-z0-9.-]+$/.test(host) && trusted(host) ? host : "other";
}

export interface PasskeyClientFailureRequest {
  /** Read only to name which of our hosts the report came from; never trusted for anything. */
  origin?: Header<"Origin">;
  ceremony: PasskeyCeremony;
  /** The browser's error name (`DOMException.name`, or the app's mapped name). */
  name: string;
  app: PasskeyApp;
  /** Signed out only: the WebAuthn challenge of the sign-in ceremony that failed. */
  challenge?: string;
}

/**
 * `POST /identity/passkey/client-failed` — a passkey ceremony failed in the browser or the app
 * (ACA-2765): the ceremony, the error name and the app, value-free, recorded as a
 * `passkey.client_failed` security event. Needs a session or the single-use challenge of a sign-in
 * ceremony this server issued; rate-limited; a report it does not admit answers `recorded: false`.
 */
export const reportPasskeyClientFailure = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/identity/passkey/client-failed",
    tags: ["personal", "lock-open"],
  },
  async (req: PasskeyClientFailureRequest): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a: AuthData | null = getAuthData();
      if (a?.actingFor) return { recorded: false };
      const admitted = a
        ? await hit(signupAttempts, PASSKEY_CLIENT_REPORT_LIMIT, a.userID).then(
            () => true,
            () => false,
          )
        : (await hitIp(signupAttempts, PASSKEY_CLIENT_REPORT_IP_LIMIT).then(
            () => true,
            () => false,
          )) && (await spendReportChallenge(req.challenge));
      if (!admitted) return { recorded: false };
      const ceremony = oneOf(PASSKEY_CEREMONIES, req.ceremony, "sign_in");
      const name: PasskeyErrorName = oneOf(PASSKEY_ERROR_NAMES, req.name, "UnknownError");
      const app = oneOf(PASSKEY_APPS, req.app, "console");
      const host = reportHost(req.origin, isTrustedHostname);
      info("passkey: the client ceremony failed", {
        ceremony,
        name,
        app,
        host,
        signedIn: a !== null,
      });
      await recordSecurityEvent({
        action: "passkey.client_failed",
        actorId: a?.userID ?? null,
        realm: a?.realm ?? null,
        details: { ceremony, name, app, host },
      });
      return { recorded: true };
    }),
);
