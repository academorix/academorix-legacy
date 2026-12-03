import {
  PLAN_STATUS_FIELD,
  READ_ONLY_REASON,
  SUSPENDED_REASON,
  TENANT_STATUS_FIELD,
} from "@academorix/domain";
import { APIError, middleware } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { getAuthData } from "~encore/auth";

import { coded, withCode } from "./errors";
import { READ_ONLY_AUTH_REASON, refusedForReadOnlyAuth } from "./read-only-auth-rule";
import { type FlagAnswer, suspendedRegisterReadsOn } from "./suspended-register-reads-rule";

export {
  SUSPENDED_REGISTER_READS_FLAG,
  suspendedRegisterRange,
  suspendedRegisterReader,
  suspendedRegisterSessionOpen,
} from "./suspended-register-reads-rule";

/*
 * Read-only academies (owner decision 2026-10-03). When an academy's 15-day trial ends without a
 * chosen plan, every READ keeps working and every WRITE is refused here — one middleware every
 * tenant-data service mounts in its encore.service.ts — with `failed_precondition`,
 * "Choose a plan to keep working" and one field error `{ field: "plan_status", message:
 * "read_only" }`, which the apps turn into the "Choose plan" prompt. Nothing is deleted.
 *
 *   - Whether the tenant is read-only is resolved once per request by the authHandler
 *     (`AuthData.tenantReadOnly`, from tenancy's plan record) — never from client input.
 *   - A write is any call to an EXPOSED, authenticated endpoint whose method is not GET / HEAD /
 *     OPTIONS. That includes a service-to-service call to an exposed endpoint: Encore runs an
 *     endpoint's middleware on internal calls too, with the caller's AuthData (so a safety act
 *     that calls another service's exposed write is refused there unless that one is tagged too).
 *     Internal endpoints (`expose: false`) and Pub/Sub subscriptions are never checked here.
 *   - Endpoints tagged READ_ONLY_EXEMPT stay open: choosing a plan (the way out).
 *   - Endpoints tagged SAFETY_ALWAYS stay open too (owner rule, November 2026: child safety is
 *     never metered and never locked by a plan or by billing — "registers, check-in, pickup,
 *     safeguarding, medical, incidents, emergency alerts and their messages"). Only the acts
 *     themselves carry it: marking and correcting a register, check-in / arrival at the desk,
 *     station, gate or by the coach, pickup release and code checks (a blocked pickup included),
 *     a guardian's pickup codes, revocations and pickup people (`savePickupPerson`, their own
 *     child only; owner decision 2026-11-14), reporting a lost or revoking a check-in band, the
 *     visitor log (who is on site, escorts),
 *     raising a safeguarding concern and the DSL's case actions, incident and injury reports,
 *     return-to-play progress, clearance and sign-off, emergency broadcasts, "Send again" and
 *     "Discard" of an unsent alert (Discard sends nothing; it is the only way out of an unsent
 *     alert) and roll-call acknowledgements, the medical card and profile (emergency plan), a
 *     guardian's consent
 *     WITHDRAWALS (and a medical-sharing grant: `setConsent`), registering a phone for push (so
 *     an emergency alert reaches a new device), and the upload of a safety record's file (files
 *     checks the purpose itself). Set-up and administration in the same services (session
 *     templates, ratio / pickup / autonomy settings, issuing credentials, exports, imports) stay
 *     refused.
 *     The billing rule (owner decision 2026-11-14): no NEW charge is created while the academy is
 *     paused — commerce raises no new extra or pay-as-you-go invoice for a register marked then
 *     (`pay/commerce/src/modules/billing/services/billing-pause.service.ts`) — but releases and credits still happen: an excused
 *     mark or a correction may void an unpaid pay-as-you-go invoice, credit a paid one or grant a
 *     make-up, because they favour the family and record the truth of the session. An emergency
 *     alert's "cancel sessions" is NOT done while read-only although a cancel also gives back:
 *     cancelling is a bulk administrative act on the schedule, outside the safety list; the alert
 *     itself always goes out. The acts' notices are internal `emitIntents` calls and Pub/Sub,
 *     which this guard does not check. The tag lifts the read-only refusal and, since the owner's
 *     decision of 2026-11-14, the suspension refusal (below); auth, permissions and RLS are
 *     unchanged. So a write-scoped academy API key (where the service admits keys: not safety,
 *     medical or messaging, which mount `humanOnly`) and a support session acting as a member reach
 *     these acts exactly as that person would.
 *   - Endpoints tagged FAMILY_RELEASE stay open too (owner decision D5, 2026-11-14): a family's own
 *     session-booking cancel, which only releases a seat and gives units or money back (commerce
 *     raises no new charge while the academy's billing is paused). The endpoint refuses a manager's
 *     cancel itself while read-only, so the tag opens nothing else. Suspended still refuses it.
 *   - A SUSPENDED academy (a platform operator's decision: tenancy `status = suspended`, read
 *     into `AuthData.tenantStatus`) has every call refused — reads too — with
 *     `failed_precondition` and `{ field: "tenant_status", message: "academy_suspended" }`.
 *     Open while suspended: the READ_ONLY_EXEMPT ways out (choose a plan, billing portal) and,
 *     by the owner's decision of 2026-11-14, child safety: the SAFETY_ALWAYS acts and the
 *     reads those acts need, tagged SAFETY_READ (today's registers and the register itself,
 *     check-in boards and the station lookup, the visitor log, the medical card, profile, roster and team
 *     status, the session's safety view and pickup photo, emergency alerts and their candidates,
 *     safeguarding cases and their evidence, incidents, consents and the access logs, a family's
 *     safety view, the notification inbox, an upload's status). A suspended academy keeps its
 *     children safe; nothing else works. Identity (sign-in, `me`, switching academies) does not
 *     mount the guard, so the apps can explain.
 *     The register's own reads outside the safety services (ACA-3482: the session, the session
 *     list the coach opens a register from, the team's names and the coach's teams) carry
 *     SAFETY_READ too, but answer a suspended academy only behind the platform flag
 *     `safety.suspendedRegisterReads` (off in production until the staging run), and the session
 *     list and the single session only inside the register window, and only for the register's
 *     reader (staff reach; a family or athlete view is refused, ACA-3967)
 *     (`admitSuspendedRegisterRead`, suspended-register-reads-rule.ts).
 *   - Public endpoints (auth: false: sign-up, webhooks) are untouched; identity (account-level:
 *     sessions, switching academies, profile) does not mount the guard.
 */

/** Tag for the few writes that must keep working while an academy is read-only. */
export const READ_ONLY_EXEMPT = "read-only-exempt";

/**
 * Tag for the child-safety acts that keep working while an academy is read-only or suspended (see
 * the comment above). Encore reads tags statically, so endpoints spell it as the literal
 * "safety-always".
 */
export const SAFETY_ALWAYS = "safety-always";

/**
 * Tag for a family's own release while an academy is read-only (owner decision D5): cancelling
 * their child's session booking. Read-only only; the endpoint refuses staff itself. Encore reads
 * tags statically, so endpoints spell it as the literal "family-release".
 */
export const FAMILY_RELEASE = "family-release";

/**
 * Tag for the reads the child-safety acts need while an academy is suspended (a read-only academy
 * reads everything anyway). Only lifts the suspension; auth, permissions and RLS are unchanged.
 * Endpoints spell it as the literal "safety-read".
 */
export const SAFETY_READ = "safety-read";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The refusal every write gets while the academy is read-only. */
export function readOnlyError(): APIError {
  return withCode(
    APIError.failedPrecondition(READ_ONLY_REASON).withDetails({
      fields: [{ field: PLAN_STATUS_FIELD, message: "read_only" }],
    }),
    "academy_read_only",
  );
}

/** The refusal every call gets while the academy is suspended. */
export function suspendedError(): APIError {
  return withCode(
    APIError.failedPrecondition(SUSPENDED_REASON).withDetails({
      fields: [{ field: TENANT_STATUS_FIELD, message: "academy_suspended" }],
    }),
    "academy_suspended",
  );
}

/**
 * For the register's reads outside the safety services (ACA-3482, tagged SAFETY_READ so the guard
 * lets them reach the handler): while the academy is suspended they answer only when the platform
 * flag `safety.suspendedRegisterReads` is on in config's store; off, unreadable or a catalogue
 * default refuses with `academy_suspended`, exactly as the guard did before (fails closed).
 * `readFlag` is the calling service's own `config.platformCapabilityFlag` call (each service has
 * its own generated client). Returns whether the academy is suspended, so a session list can keep
 * to the register window (`suspendedRegisterRange`). Not suspended: no flag read at all.
 */
export async function admitSuspendedRegisterRead(
  tenantStatus: string | undefined,
  readFlag: () => Promise<FlagAnswer>,
): Promise<boolean> {
  if (tenantStatus !== "suspended") return false;
  let answer: FlagAnswer | null = null;
  try {
    answer = await readFlag();
  } catch (e) {
    warn("suspended academy: register reads flag unreadable; refused", {
      error: e instanceof Error ? e.name : "error",
    });
  }
  if (!suspendedRegisterReadsOn(answer)) throw suspendedError();
  return true;
}

/**
 * Whether a call is refused because the academy is suspended (reads and writes alike). The ways
 * out and child safety stay open (owner decision 2026-11-14).
 */
export function refusedWhileSuspended(call: {
  tags: readonly string[];
  tenantStatus: string | undefined;
  /** The HTTP method; SAFETY_READ only opens GET / HEAD / OPTIONS. */
  method?: string;
}): boolean {
  const safeRead =
    call.tags.includes(SAFETY_READ) && call.method !== undefined && SAFE_METHODS.has(call.method);
  return (
    call.tenantStatus === "suspended" &&
    !call.tags.includes(READ_ONLY_EXEMPT) &&
    !call.tags.includes(SAFETY_ALWAYS) &&
    !safeRead
  );
}

/** Whether a call is a write the read-only state refuses. */
export function refusedWhileReadOnly(call: {
  method: string;
  tags: readonly string[];
  readOnly: boolean;
}): boolean {
  return (
    call.readOnly &&
    !SAFE_METHODS.has(call.method) &&
    !call.tags.includes(READ_ONLY_EXEMPT) &&
    !call.tags.includes(SAFETY_ALWAYS) &&
    !call.tags.includes(FAMILY_RELEASE)
  );
}

/**
 * For services that are a person's own (identity: sessions, switching academies, the account,
 * API keys themselves) or realtime collaboration (presence, live, studio-sync, site-sync): an
 * academy API key may not call them at all.
 */
export const humanOnly = middleware({ target: { expose: true, auth: true } }, async (req, next) => {
  if (getAuthData()?.method === "api_key")
    throw coded.permissionDenied("api_key_not_allowed", "API keys can't use this endpoint");
  return next(req);
});

/** A read-only API key (Settings → Integrations & API) may call GET / HEAD / OPTIONS only. */
export function refusedForReadKey(call: { method: string; access: string | undefined }): boolean {
  return call.access === "read" && !SAFE_METHODS.has(call.method);
}

// --- read-only AuthData (system jobs reading as a member, plan 2026-11-11 C10) -------------------

export {
  isReadOnlyAuth,
  READ_ONLY_AUTH_REASON,
  refusedForReadOnlyAuth,
  WRITES_AS_CALLER,
} from "./read-only-auth-rule";

const methodOf = (req: { requestMeta?: unknown; rawRequest?: { method?: string } }): string => {
  const meta = req.requestMeta as { type?: string; method?: string } | undefined;
  if (meta?.type === "api-call" && meta.method) return meta.method;
  return req.rawRequest?.method ?? "POST";
};

const tagsOf = (req: { requestMeta?: unknown }): string[] =>
  (req.requestMeta as { api?: { tags?: string[] } } | undefined)?.api?.tags ?? [];

/** Every exposed endpoint, every service: a read-only AuthData may only read. */
export const readOnlyAuthExposed = middleware({ target: { expose: true } }, async (req, next) => {
  if (
    refusedForReadOnlyAuth({
      exposed: true,
      method: methodOf(req),
      tags: tagsOf(req),
      auth: getAuthData(),
    })
  )
    throw coded.permissionDenied("read_only_auth", READ_ONLY_AUTH_REASON);
  return next(req);
});

/** Internal endpoints that write as their caller (tagged WRITES_AS_CALLER), every service. */
export const readOnlyAuthInternal = middleware(
  { target: { tags: ["writes-as-caller"] } },
  async (req, next) => {
    if (
      refusedForReadOnlyAuth({
        exposed: false,
        method: methodOf(req),
        tags: tagsOf(req),
        auth: getAuthData(),
      })
    )
      throw coded.permissionDenied("read_only_auth", READ_ONLY_AUTH_REASON);
    return next(req);
  },
);

export const readOnlyGuard = middleware(
  { target: { expose: true, auth: true } },
  async (req, next) => {
    const meta = req.requestMeta;
    if (meta?.type === "api-call") {
      const a = getAuthData();
      if (
        refusedWhileSuspended({
          tags: meta.api.tags,
          tenantStatus: a?.tenantStatus,
          method: meta.method,
        })
      )
        throw suspendedError();
      if (refusedForReadKey({ method: meta.method, access: a?.apiKeyAccess }))
        throw coded.permissionDenied("api_key_read_only", "This API key is read-only");
      if (
        refusedWhileReadOnly({
          method: meta.method,
          tags: meta.api.tags,
          readOnly: a?.tenantReadOnly === true,
        })
      )
        throw readOnlyError();
    }
    return next(req);
  },
);

/**
 * Suspension only, for tenant-data services that don't mount `readOnlyGuard` (realtime streams,
 * wallet, OCR, verification): a suspended academy's calls are refused there too, nothing else.
 */
export const suspendedGuard = middleware(
  { target: { expose: true, auth: true } },
  async (req, next) => {
    const meta = req.requestMeta;
    if (
      meta?.type === "api-call" &&
      refusedWhileSuspended({
        tags: meta.api.tags,
        tenantStatus: getAuthData()?.tenantStatus,
        method: meta.method,
      })
    )
      throw suspendedError();
    return next(req);
  },
);
