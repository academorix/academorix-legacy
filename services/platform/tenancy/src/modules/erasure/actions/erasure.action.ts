import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files, iam, identity, settings } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireFreshStrongSecondFactor } from "#lib/step-up";
import { requireStepUpFor } from "#lib/step-up-policy";
import { systemAuditMessage } from "#lib/system-audit";
import { authAs } from "#lib/synthetic-auth";
import { parseVatPeriod } from "#lib/vat-period";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { TenantRow, type Tenant } from "../../../database/entities/entities";
import {
  erasureReceiptsOf,
  issueErasureCertificate,
} from "../../erasure_certificate/actions/erasure-certificate.action";
import { ERASURE_SERVICES } from "../functions/erasure-services.function";
import { anonymiseErasedTenantGrant } from "../../founding/services/founding-grants.service";
import { retentionWindowDays } from "../../tenancy/services/retention-window.service";
import { stepUpReaders } from "../../tenancy/services/step-up-readers.service";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureHandledV1,
} from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Closing an academy (apps/academorix/docs/src/internal/policies/tenant-erasure.md). Slice 1: the `closing` state and its
 * versioned event — nothing is deleted here. The 30-day grace period is read-only (planState
 * reports it, so platform/service-kit/read-only.ts refuses writes) and cancellable. Once it ends, the hourly
 * erasureSweep moves the academy to `erasing` (no way back) and publishes `due`; per-service
 * erasure handlers subscribe to that (later slices).
 *
 *   GET  /tenancy/close                      the closure state (owner), for Settings → Data & privacy
 *   POST /tenancy/close                      the owner (settings.ownership.transfer) types the academy name
 *   POST /tenancy/close/cancel               the owner brings it back (works while read-only)
 *   POST /internal/tenancy/erasure/request   a platform operator, with a reason and optionally the day the
 *                                            agreement ended (support checks the roster; ACA-2110)
 *   POST /internal/tenancy/erasure/status    the progress (state, dates, services reported), for Ops
 *   POST /internal/tenancy/erasure/cancel    an operator takes back an operator-started closure, only
 *                                            before erase_after (support checks the roster; ACA-2110)
 *   POST /internal/tenancy/erasure/sweep     cron (jobs.ts): closing → erasing + `due` after the grace period;
 *                                            also flips an erasing academy whose receipts are all in
 *   POST /internal/tenancy/erasure/retention-targets  academies erasing / erased + their retention
 *                                            periods, for the carve-out retention sweeps
 *
 * Completion: each service reports `tenancy.tenant-erasure-handled` v1 after its `due` run; the
 * subscription below records a receipt per service (tenant_erasure_receipts) and, once every
 * service in ERASURE_SERVICES has one, flips `erasing` → `erased` (audited, idempotent).
 *
 * The owner path also needs a fresh STRONG second factor (`requireFreshStrongSecondFactor`,
 * platform/service-kit/step-up.ts): an authenticator app, a backup code or a passkey proved at sign-in or with
 * POST /identity/me/step-up in the last ten minutes; a code emailed to the member does not count.
 * The operator path is checked by support.
 */

/** The default grace period; the platform setting `retention.academy.erasureGraceDays` decides. */
export const GRACE_DAYS = RETENTION_WINDOWS["retention.academy.erasureGraceDays"].default;

/** The statutory floors (apps/academorix/docs/src/internal/policies/tenant-erasure.md): an academy may lengthen, never shorten. */
export const RETENTION_FLOORS = { financial: 5, safeguarding: 7, audit: 7 } as const;
const DAY_MS = 86_400_000;

export interface ClosureReceiptWire {
  service: string;
  handledAt: string;
  /** Tables the service kept as statutory carve-outs (names only). */
  retained: string[];
}

export interface ClosureWire {
  status: string;
  closingAt: string | null;
  eraseAfter: string | null;
  /** Each service's erasure receipt so far (`erasing` / `erased`); empty before. */
  receipts: ClosureReceiptWire[];
  /** How many services report a receipt. */
  expectedServices: number;
  /** The certificate of erasure, for the owner recorded at closing only (ACA-854). */
  certificateFileId: string | null;
  certificateIssuedAt: string | null;
}

interface CloseRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The academy's name, typed by the owner as the confirmation. */
  academyName: string;
}

const wire = (
  t: Tenant,
  receipts: ClosureReceiptWire[] = [],
  reader: string | null = null,
): ClosureWire => {
  const mayRead = !!reader && (t.closureOwnerUserId as string | null) === reader;
  return {
    status: t.status,
    closingAt: t.closingAt?.toISOString() ?? null,
    eraseAfter: t.eraseAfter?.toISOString() ?? null,
    receipts,
    expectedServices: ERASURE_SERVICES.length,
    certificateFileId: mayRead ? ((t.erasureCertificateFileId as string | null) ?? null) : null,
    certificateIssuedAt: mayRead ? (t.erasureCertificateIssuedAt?.toISOString() ?? null) : null,
  };
};

/**
 * The academy's owner when an operator starts the closure (ACA-854): the holder of
 * `settings.ownership.transfer`, read inside the tenant; the first by id when there are several.
 * A failed lookup records no owner (logged, class only): the closure itself never waits on it.
 */
async function currentOwner(tenantId: string): Promise<string | null> {
  try {
    const { holders } = await iam.permissionHolders(
      { permission: "settings.ownership.transfer" },
      { authData: authAs({ tenantID: tenantId, name: "Academy closure" }) },
    );
    return [...new Set(holders.map((h) => h.userId))].sort()[0] ?? null;
  } catch (e) {
    warn("tenancy: closure owner not resolved", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return null;
  }
}

/** The owner check for a closure read: the owner role, or the owner recorded at closing. */
function mayReadClosure(a: ReturnType<typeof tenantCaller>, t: Tenant): boolean {
  return (
    can(a, "settings.ownership.transfer", null) ||
    (!!t.closureOwnerUserId && (t.closureOwnerUserId as string) === a.userID)
  );
}

/**
 * Pilot agreement v1.3 clause 9.3 (ACA-2110): the academy's data, backups included, is deleted
 * within 90 days after the agreement ends. When an operator starts erasure for an agreement that
 * has ended, the grace period is cut so `due` is published at the latest FINISH_DAYS before that
 * deadline (time for every service's run and for backups to age out: 14-day PITR, AWS Backup),
 * never later than the usual grace period (`retention.academy.erasureGraceDays`, ACA-1547; 30
 * days by default), and never sooner than a day from now (a mistaken request
 * can still be cancelled by the owner).
 */
export const EXIT_DEADLINE_DAYS = 90;
export const EXIT_FINISH_DAYS = 30;
export const EXIT_MIN_GRACE_MS = DAY_MS;

export function exitEraseAfter(
  now: Date,
  endedAt: Date | null,
  graceDays: number = GRACE_DAYS,
): Date {
  const usual = now.getTime() + graceDays * DAY_MS;
  if (!endedAt) return new Date(usual);
  const latest = endedAt.getTime() + (EXIT_DEADLINE_DAYS - EXIT_FINISH_DAYS) * DAY_MS;
  return new Date(Math.max(now.getTime() + EXIT_MIN_GRACE_MS, Math.min(usual, latest)));
}

/** The day erasure must be complete by (clause 9.3), from the agreement's end date. */
export const exitDeadline = (endedAt: Date): Date =>
  new Date(endedAt.getTime() + EXIT_DEADLINE_DAYS * DAY_MS);

/**
 * Who started a closure: the owner (Settings), an operator (Ops, ACA-2110), or the trial sweep once
 * an expired trial's 30-day export window has closed (`trial_expiry`, Legal v2.2 T09: the restricted
 * archive of days 31–90, erased inside day 90; `@academorix/domain` end-of-service.ts).
 */
export type ClosureSource = "owner" | "operator" | "trial_expiry";

/**
 * Move an academy into `closing`. Repeating it while closing is a no-op returning the state, with
 * one exception (T09, an earlier deletion request): the owner closing an academy that the trial
 * sweep archived takes the closure over and brings erasure forward to a day from now (the least a
 * mistaken request needs to be cancelled), never later than the archive's own date.
 */
export async function beginClosing(
  tenantId: string,
  source: ClosureSource,
  reason: string | null,
  /** The owner closing it; null for an operator or trial-expiry closure (the owner is looked up). */
  ownerUserId: string | null = null,
  /** The day the academy's agreement ended (operator closures, clause 9.3); null otherwise. */
  endedAt: Date | null = null,
  /** A fixed `erase_after` (trial-expiry closures: inside day 90 of the lifecycle); null = the grace rule. */
  eraseAt: Date | null = null,
): Promise<{ closure: ClosureWire; changed: boolean; before: string }> {
  const orm = await getOrm();
  const owner = ownerUserId ?? (await currentOwner(tenantId));
  // Stored on the academy (`erase_after`) when it starts closing, so a later change never moves it.
  const graceDays = await retentionWindowDays("retention.academy.erasureGraceDays");
  const out = await withGlobal(orm, async (em) => {
    const t = await em.findOne(
      TenantRow,
      { id: tenantId },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
    const before = t.closureSource === "trial_expiry" ? "archived" : t.status;
    const now = new Date();
    if (t.status === "closing") {
      const early = earlyDeletionOf(t, source, now);
      if (!early) return { t, changed: false, before };
      t.eraseAfter = early;
      t.closureSource = source;
      t.closureReason = reason;
      t.closureOwnerUserId = owner;
      await em.flush();
      return { t, changed: true, before };
    }
    if (t.status !== "active" && t.status !== "setup")
      throw coded.failedPrecondition(
        "tenancy_this_academy_cannot_be_closed",
        "This academy can't be closed in its current state",
      );
    t.status = "closing";
    t.closingAt = now;
    t.eraseAfter = eraseAt ?? exitEraseAfter(now, endedAt, graceDays);
    t.closureSource = source;
    t.closureReason = reason;
    t.closureOwnerUserId = owner as never;
    await em.flush();
    return { t, changed: true, before };
  });
  if (out.changed)
    await tenantErasureRequested.publish({
      version: 1,
      // An early deletion request during the archive is its own `requested` (a new erase_after).
      dedupeKey: `erasure:${tenantId}:${out.t.closingAt!.toISOString()}:requested${
        out.before === "archived" ? `:early:${out.t.eraseAfter!.toISOString()}` : ""
      }`,
      tenantId,
      kind: "requested",
      source,
      eraseAfter: out.t.eraseAfter!.toISOString(),
      occurredAt: new Date().toISOString(),
    });
  return { closure: wire(out.t), changed: out.changed, before: out.before };
}

/**
 * Pure (T09, an earlier deletion request): the owner asking to close an academy the trial sweep has
 * archived gets erasure a day from now (the least a mistake needs to be undone), never later than
 * the archive's own `erase_after`. Anything else while closing changes nothing (null).
 */
export function earlyDeletionOf(
  t: { status: string; closureSource?: string | null; eraseAfter?: Date | null },
  source: ClosureSource,
  now: Date,
): Date | null {
  if (t.status !== "closing" || t.closureSource !== "trial_expiry" || source !== "owner")
    return null;
  const soon = now.getTime() + EXIT_MIN_GRACE_MS;
  const at = t.eraseAfter ? Math.min(t.eraseAfter.getTime(), soon) : soon;
  return new Date(at);
}

/**
 * T09: the trial sweep archives an expired trial once its 30-day export window has closed — a
 * `trial_expiry` closure, read-only and erased at `eraseAt` (inside day 90). Audited on the
 * academy's chain as a system act. Repeating it changes nothing.
 */
export async function beginTrialArchive(tenantId: string, eraseAt: Date): Promise<boolean> {
  const { changed } = await beginClosing(
    tenantId,
    "trial_expiry",
    "The trial ended and its 30-day export window closed",
    null,
    null,
    eraseAt,
  );
  if (changed)
    await auditRecorded.publish(
      systemAuditMessage(tenantId, "Trial lifecycle", {
        action: "tenant.closure_requested",
        scopePath: "root",
        target: { type: "settings", id: `${tenantId}:closure`, label: "Academy closure" },
        changes: [
          { field: "status", before: "active", after: "closing", class: "public" },
          { field: "eraseAfter", before: null, after: eraseAt.toISOString(), class: "public" },
        ],
        reason: "The trial ended and its 30-day export window closed",
        dedupeKey: `erasure:${tenantId}:trial-archive:${eraseAt.toISOString()}`,
      }),
    );
  return changed;
}

/**
 * T09: a plan was chosen (or an operator gave a new trial) while the academy was archived after its
 * trial: the trial-expiry closure is taken back and the academy is active again. Any other closure
 * is left alone. Locked, so a concurrent erasure sweep can't flip it to `erasing` underneath.
 */
export async function restoreTrialArchive(tenantId: string): Promise<boolean> {
  const closingAt = await withGlobal(await getOrm(), async (em) => {
    const row = await em.findOne(
      TenantRow,
      { id: tenantId },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!row || row.status !== "closing" || row.closureSource !== "trial_expiry") return null;
    const was = row.closingAt;
    row.status = "active";
    row.closingAt = null;
    row.eraseAfter = null;
    row.closureSource = null;
    row.closureReason = null;
    row.closureOwnerUserId = null;
    await em.flush();
    return was;
  });
  if (!closingAt) return false;
  await tenantErasureRequested.publish({
    version: 1,
    dedupeKey: `erasure:${tenantId}:${closingAt.toISOString()}:cancelled`,
    tenantId,
    kind: "cancelled",
    source: "trial_expiry",
    eraseAfter: null,
    occurredAt: new Date().toISOString(),
  });
  await auditRecorded.publish(
    systemAuditMessage(tenantId, "Trial lifecycle", {
      action: "tenant.closure_cancelled",
      scopePath: "root",
      target: { type: "settings", id: `${tenantId}:closure`, label: "Academy closure" },
      changes: [{ field: "status", before: "closing", after: "active", class: "public" }],
      reason: "A plan was chosen while the academy was archived",
      dedupeKey: `erasure:${tenantId}:${closingAt.toISOString()}:restored`,
    }),
  );
  info("tenant-erasure: an archived trial chose a plan and is active again", { tenantId });
  return true;
}

/** `GET /tenancy/close` — the academy's closure state (owner only; a read, so it works while read-only). */
export const closureStatus = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/close" },
  async (): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      const t = await withTenant(await getOrm(), a, (em) =>
        em.findOne(TenantRow, { id: a.tenantID as never }),
      );
      if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      // The owner role, or the owner recorded at closing (its grants go with the erasure).
      if (!mayReadClosure(a, t))
        throw coded.permissionDenied(
          "tenancy_only_the_owner_can_see_the_closure",
          "Only the academy owner can see the closure",
        );
      const receipts =
        t.status === "erasing" || t.status === "erased" ? await erasureReceiptsOf(a.tenantID) : [];
      return wire(t, receipts, a.userID);
    }),
);

export const closeAcademy = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/close" },
  async (req: CloseRequest): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.ownership.transfer", null);
      // A fresh second factor from an authenticator app, a backup code or a passkey (sign-in or
      // POST /identity/me/step-up, in the last few minutes). A code mailed to the member's own
      // address is not enough to close an academy; a member with none is told to turn one on.
      // ACA-3565: with the "Confirm it's you" policy on, closing asks every time (a confirmation
      // the prompt has just made); off, today's ten-minute strong step-up.
      await requireStepUpFor(a, "closeAcademy", stepUpReaders(a.tenantID), {
        whenOff: () => requireFreshStrongSecondFactor(a, () => identity.secondFactorEnrolled()),
      });
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "closeAcademy",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const name = await withTenant(
            orm,
            a,
            async (em) => (await em.findOne(TenantRow, { id: a.tenantID as never }))?.name,
          );
          if (!name || req.academyName.trim() !== name)
            throw coded.invalidArgument(
              "tenancy_type_academy_name_exactly_to_confirm",
              "Type the academy's name exactly to confirm",
            );
          const { closure, changed, before } = await beginClosing(
            a.tenantID,
            "owner",
            null,
            a.userID,
          );
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "tenant.closure_requested",
              scopePath: "root",
              target: { type: "settings", id: `${a.tenantID}:closure`, label: "Academy closure" },
              changes: [
                {
                  field: "status",
                  before: before === "archived" ? "archived" : "active",
                  after: "closing",
                  class: "public",
                },
              ],
              reason:
                before === "archived"
                  ? "Owner asked for the archived academy to be deleted early"
                  : "Owner closed the academy",
              idempotencyKey: req.idempotencyKey,
            });
          return closure;
        },
      );
    }),
);

export const cancelClosing = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/close/cancel",
    // READ_ONLY_EXEMPT (platform/service-kit/read-only.ts) — Encore needs the literal here; it is the way out.
    tags: ["read-only-exempt"],
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<ClosureWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.ownership.transfer", null);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelClosing",
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the academy's own existence.
          const orm = await getOrm();
          const { t, closingAt } = await withGlobal(orm, async (em) => {
            // Locked so a concurrent erasureSweep can't flip it to `erasing` underneath us.
            const row = await em.findOne(
              TenantRow,
              { id: a.tenantID as never },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!row) throw coded.notFound("tenancy_academy_not_found", "academy not found");
            if (row.status !== "closing") return { t: row, closingAt: null };
            // T09: an academy archived after its trial comes back by choosing a plan, not a cancel.
            if (row.closureSource === "trial_expiry")
              throw coded.failedPrecondition(
                "tenancy_choose_a_plan_to_restore",
                "Choose a plan to bring this academy back",
              );
            const was = row.closingAt;
            row.status = "active";
            row.closingAt = null;
            row.eraseAfter = null;
            row.closureSource = null;
            row.closureReason = null;
            row.closureOwnerUserId = null;
            await em.flush();
            return { t: row, closingAt: was };
          });
          if (closingAt) {
            await tenantErasureRequested.publish({
              version: 1,
              dedupeKey: `erasure:${a.tenantID}:${closingAt.toISOString()}:cancelled`,
              tenantId: a.tenantID,
              kind: "cancelled",
              source: "owner",
              eraseAfter: null,
              occurredAt: new Date().toISOString(),
            });
            await recordAudit(a, a.tenantID, {
              action: "tenant.closure_cancelled",
              scopePath: "root",
              target: { type: "settings", id: `${a.tenantID}:closure`, label: "Academy closure" },
              changes: [{ field: "status", before: "closing", after: "active", class: "public" }],
              reason: "Owner cancelled the closure",
              idempotencyKey: req.idempotencyKey,
            });
          }
          return wire(t, [], a.userID);
        },
      );
    }),
);

/**
 * Internal, for the Support Service's Operator Console, which checks the roster, the step-up and
 * the typed academy name first. `endedAt` (optional, ISO): the day the academy's agreement ended
 * (pilot agreement clause 9.3, ACA-2110); it brings `eraseAfter` forward so the 90-day deletion
 * deadline holds. A day in the future, or not a date, is refused.
 */
export const operatorRequestErasure = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/request" },
  async (req: {
    tenantId: string;
    reason: string;
    endedAt?: string | null;
  }): Promise<ClosureWire> =>
    guard(async () => {
      const reason = req.reason?.trim();
      if (!reason)
        throw coded.invalidArgument("tenancy_reason_is_required", "a reason is required");
      let endedAt: Date | null = null;
      if (req.endedAt != null && req.endedAt !== "") {
        endedAt = new Date(req.endedAt);
        if (Number.isNaN(endedAt.getTime()) || endedAt.getTime() > Date.now())
          throw coded.invalidArgument(
            "tenancy_ended_at_is_a_past_date",
            "endedAt is the day the agreement ended, today or earlier",
          );
      }
      return (await beginClosing(req.tenantId, "operator", reason, null, endedAt)).closure;
    }),
);

export interface OperatorErasureWire extends ClosureWire {
  /** `owner` / `operator` / `trial_expiry`, while closing or after. */
  source: string | null;
  erasedAt: string | null;
  /** Services that reported their erasure run (names only). */
  reported: string[];
  /** Services still to report; empty once erased. */
  waiting: string[];
}

/**
 * Internal, for the Operator Console: one academy's erasure progress — its state, dates and which
 * services have reported (`tenant_erasure_receipts`). Names and dates only; never a reason, a
 * count of records or anything from the academy.
 */
export const operatorErasureStatus = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/status" },
  async (req: { tenantId: string }): Promise<OperatorErasureWire> =>
    guard(async () => erasureStatusOf(req.tenantId)),
);

async function erasureStatusOf(tenantId: string): Promise<OperatorErasureWire> {
  const orm = await getOrm();
  return withGlobal(orm, async (em) => {
    const t = await em.findOne(TenantRow, { id: tenantId as never });
    if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
    const got = await em.execute<{ service: string }[]>(
      `SELECT service FROM tenant_erasure_receipts WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    const have = new Set(got.map((r) => r.service));
    const started = t.status === "erasing" || t.status === "erased";
    return {
      ...wire(t),
      source: t.closureSource ?? null,
      erasedAt: t.erasedAt?.toISOString() ?? null,
      reported: ERASURE_SERVICES.filter((s) => have.has(s)),
      waiting: started && t.status !== "erased" ? ERASURE_SERVICES.filter((s) => !have.has(s)) : [],
    };
  });
}

/** Why an operator cancel is refused, or null when it may go ahead (ACA-2110). */
export type ErasureCancelRefusal =
  | "tenancy_erasure_not_closing"
  | "tenancy_erasure_owner_started"
  | "tenancy_erasure_trial_archive"
  | "tenancy_erasure_past_erase_after";

/**
 * Pure: an operator may take back only an operator-started closure that is still `closing` and
 * whose `erase_after` has not come (from then on the sweep may already be erasing; an owner's
 * own closure is the owner's to cancel, in Settings).
 */
export function erasureCancelRefusal(
  t: { status: string; closureSource?: string | null; eraseAfter?: Date | null },
  now: Date,
): ErasureCancelRefusal | null {
  if (t.status !== "closing") return "tenancy_erasure_not_closing";
  if (t.closureSource === "trial_expiry") return "tenancy_erasure_trial_archive";
  if (t.closureSource !== "operator") return "tenancy_erasure_owner_started";
  if (!t.eraseAfter || t.eraseAfter.getTime() <= now.getTime())
    return "tenancy_erasure_past_erase_after";
  return null;
}

const CANCEL_REFUSED: Record<ErasureCancelRefusal, string> = {
  tenancy_erasure_not_closing: "Only an academy that is still closing can be taken back",
  tenancy_erasure_owner_started: "The owner started this closure; only the owner can cancel it",
  tenancy_erasure_trial_archive:
    "The trial's export window closed and the academy is archived; choosing a plan brings it back",
  tenancy_erasure_past_erase_after:
    "The grace period has ended and erasure may have started; it can no longer be cancelled",
};

/**
 * Internal, for the Support Service's Operator Console (roster `support`, a fresh second factor
 * and a reason are checked there): take back an operator-started closure before `erase_after`
 * (ACA-2110). The row is locked, so a concurrent sweep can't flip it to `erasing` underneath;
 * after `erase_after` the answer is `failed_precondition` even if the sweep has not run yet.
 * Publishes `cancelled` (source operator); support audits it on the academy's chain.
 */
export const operatorCancelErasure = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/cancel" },
  async (req: { tenantId: string }): Promise<OperatorErasureWire & { changed: boolean }> =>
    guard(async () => {
      const orm = await getOrm();
      const closingAt = await withGlobal(orm, async (em) => {
        const row = await em.findOne(
          TenantRow,
          { id: req.tenantId as never },
          { lockMode: LockMode.PESSIMISTIC_WRITE },
        );
        if (!row) throw coded.notFound("tenancy_academy_not_found", "academy not found");
        const refusal = erasureCancelRefusal(row, new Date());
        if (refusal) throw coded.failedPrecondition(refusal, CANCEL_REFUSED[refusal]);
        const was = row.closingAt;
        row.status = "active";
        row.closingAt = null;
        row.eraseAfter = null;
        row.closureSource = null;
        row.closureReason = null;
        row.closureOwnerUserId = null;
        await em.flush();
        return was;
      });
      await tenantErasureRequested.publish({
        version: 1,
        dedupeKey: `erasure:${req.tenantId}:${closingAt!.toISOString()}:cancelled`,
        tenantId: req.tenantId,
        kind: "cancelled",
        source: "operator",
        eraseAfter: null,
        occurredAt: new Date().toISOString(),
      });
      info("tenant-erasure: an operator took back the closure", { tenantId: req.tenantId });
      return { ...(await erasureStatusOf(req.tenantId)), changed: true };
    }),
);

/** Whether a closing academy's grace period has ended. */
export const erasureDue = (t: Pick<Tenant, "status" | "eraseAfter">, now: Date): boolean =>
  t.status === "closing" && !!t.eraseAfter && t.eraseAfter.getTime() <= now.getTime();

/**
 * Cron (jobs.ts): every closing academy past `eraseAfter` becomes `erasing` and `due` is
 * published. The rows are locked FOR UPDATE (a concurrent cancel waits) and `due` is published
 * before the status commits: a failed publish rolls the flip back and the next run retries; a
 * failed commit after a publish republishes the same `dedupeKey`, which handlers dedupe on.
 * The academy's retention periods are read first and kept on the row: its settings are erased
 * with it, and the carve-out retention sweeps need them for years afterwards. A Settings
 * Service outage fails the run (retried next hour) rather than losing a lengthened period.
 *
 * It also finishes any `erasing` academy whose receipts are all in (a lost subscription run).
 */
export const erasureSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/sweep" },
  async (): Promise<{ due: number; erased: number }> =>
    guard(async () => {
      const now = new Date();
      const orm = await getOrm();
      const dueIds = await withGlobal(orm, async (em) => {
        const rows = (
          await em.find(
            TenantRow,
            { status: "closing", eraseAfter: { $lte: now } },
            { lockMode: LockMode.PESSIMISTIC_WRITE },
          )
        ).filter((t) => erasureDue(t, now));
        for (const t of rows) {
          const keep = await retentionSnapshot(t.id as string);
          t.retentionFinancialYears = keep.financial;
          t.retentionVatPeriod = keep.vatPeriod;
          t.retentionSafeguardingYears = keep.safeguarding;
          t.retentionAuditYears = keep.audit;
          // T09: the tombstone first, outside the database, so a restore from an earlier backup
          // can't bring the academy back for good (erasure-tombstones.ts replays it).
          await files.recordErasureTombstone({
            tenantId: t.id as string,
            closingAt: t.closingAt?.toISOString() ?? null,
            erasingSince: now.toISOString(),
            source: t.closureSource ?? "owner",
          });
          await tenantErasureRequested.publish({
            version: 1,
            dedupeKey: `erasure:${t.id}:${t.closingAt?.toISOString() ?? "unknown"}:due`,
            tenantId: t.id as string,
            kind: "due",
            source: t.closureSource ?? "owner",
            eraseAfter: t.eraseAfter!.toISOString(),
            occurredAt: now.toISOString(),
          });
          t.status = "erasing";
        }
        await em.flush();
        return rows.map((t) => t.id as string);
      });
      // L13 confirming read: their founding offer places stay taken ("the first ten" is ten ever);
      // once `erasing` has committed, the grants keep ids only (granted_by → erased). Idempotent,
      // so a lost run is redone next sweep.
      for (const id of dueIds) await anonymiseErasedTenantGrant(id);
      const due = dueIds.length;
      const erasing = await withGlobal(orm, (em) => em.find(TenantRow, { status: "erasing" }));
      let erased = 0;
      for (const t of erasing) if (await flipIfComplete(t.id as string)) erased++;
      return { due, erased };
    }),
);

/**
 * T09, restored backups: the academy's tombstone says its erasure started, but the row (restored
 * from an earlier backup) says it is live again. It goes straight back to `erasing` — no grace, no
 * cancel: the deletion was already due — and `due` is published again under a key of its own, so
 * every service erases what the restore brought back (handlers are idempotent). Audited.
 */
export async function replayErasure(
  tomb: { tenantId: string; closingAt: string | null; source: string },
  now: Date,
): Promise<boolean> {
  const orm = await getOrm();
  const replayed = await withGlobal(orm, async (em) => {
    const t = await em.findOne(
      TenantRow,
      { id: tomb.tenantId },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!t || t.status === "erasing" || t.status === "erased") return null;
    const before = t.status;
    const keep = await retentionSnapshot(t.id as string);
    t.retentionFinancialYears = keep.financial;
    t.retentionVatPeriod = keep.vatPeriod;
    t.retentionSafeguardingYears = keep.safeguarding;
    t.retentionAuditYears = keep.audit;
    t.closingAt = t.closingAt ?? (tomb.closingAt ? new Date(tomb.closingAt) : now);
    t.eraseAfter = now;
    t.closureSource = tomb.source;
    await tenantErasureRequested.publish({
      version: 1,
      dedupeKey: `erasure:${t.id}:replay:${now.toISOString().slice(0, 10)}:due`,
      tenantId: t.id as string,
      kind: "due",
      source: tomb.source,
      eraseAfter: now.toISOString(),
      occurredAt: now.toISOString(),
    });
    t.status = "erasing";
    await em.flush();
    return before;
  });
  if (!replayed) return false;
  await anonymiseErasedTenantGrant(tomb.tenantId);
  warn("tenant-erasure: a restored academy had a tombstone; erasure replayed", {
    tenantId: tomb.tenantId,
  });
  await auditRecorded.publish(
    systemAuditMessage(tomb.tenantId, "Tenant erasure", {
      action: "tenant.erasure_replayed",
      scopePath: "root",
      target: { type: "settings", id: `${tomb.tenantId}:closure`, label: "Academy closure" },
      changes: [{ field: "status", before: replayed, after: "erasing", class: "public" }],
      reason: "A restored backup brought back an academy whose erasure had started",
      dedupeKey: `erasure:${tomb.tenantId}:replay:${now.toISOString().slice(0, 10)}`,
    }),
  );
  return true;
}

/** The retention periods in force for an academy (its settings, never below the floors). */
async function retentionSnapshot(tenantId: string) {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "retention." });
  const years = (key: string, floor: number): number => {
    const v = Number(entries.find((e) => e.key === key)?.value);
    return Number.isInteger(v) ? Math.max(floor, v) : floor;
  };
  const vat = await settings.tenantValuesInternal({ tenantId, prefix: "tax." });
  return {
    financial: years("retention.financial.years", RETENTION_FLOORS.financial),
    vatPeriod: parseVatPeriod(vat.entries.find((e) => e.key === "tax.vat.period")?.value),
    safeguarding: years("retention.safeguarding.yearsAfterClose", RETENTION_FLOORS.safeguarding),
    audit: years("retention.audit.years", RETENTION_FLOORS.audit),
  };
}

const SERVICE_NAME = /^[a-z][a-z0-9-]*$/;
const TABLE_NAME = /^[a-z_][a-z0-9_]*$/;

/**
 * Subscription handler: record one service's receipt (upsert on tenant + service, so a
 * redelivery changes nothing) and flip the academy when that was the last one. Reports from
 * services outside ERASURE_SERVICES are ignored.
 */
export async function onErasureHandled(msg: TenantErasureHandledV1): Promise<boolean> {
  if (msg.version !== 1) return false;
  if (
    !SERVICE_NAME.test(msg.service) ||
    !(ERASURE_SERVICES as readonly string[]).includes(msg.service)
  )
    return false;
  const uuid = fromPublicId("tenant", msg.tenantId);
  const retained = msg.retained.filter((t) => TABLE_NAME.test(t));
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO tenant_erasure_receipts (tenant_id, service, deleted, anonymised, retained, handled_at)
       VALUES (?::uuid, ?, ?, ?, ?::text[], ?::timestamptz)
       ON CONFLICT (tenant_id, service) DO UPDATE
         SET deleted = EXCLUDED.deleted, anonymised = EXCLUDED.anonymised,
             retained = EXCLUDED.retained, handled_at = EXCLUDED.handled_at`,
      [
        uuid,
        msg.service,
        Math.max(0, Math.trunc(msg.deleted)),
        Math.max(0, Math.trunc(msg.anonymised)),
        `{${retained.join(",")}}`,
        msg.occurredAt,
      ],
    ),
  );
  return flipIfComplete(msg.tenantId);
}

/**
 * `erasing` -> `erased` when every expected service has a receipt. The tenant row is locked, so
 * two receipts arriving together flip it once; an academy in any other state is left alone
 * (`closing`: the sweep has not committed yet and re-evaluates; `erased`: already done).
 * Counts only are logged; the flip is audited on the academy's own chain.
 */
export async function flipIfComplete(tenantId: string): Promise<boolean> {
  const uuid = fromPublicId("tenant", tenantId);
  const flipped = await withGlobal(await getOrm(), async (em) => {
    const t = await em.findOne(
      TenantRow,
      { id: tenantId },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!t || t.status !== "erasing") return null;
    const got = await em.execute<{ service: string }[]>(
      `SELECT service FROM tenant_erasure_receipts WHERE tenant_id = ?::uuid`,
      [uuid],
    );
    const have = new Set(got.map((r) => r.service));
    if (!ERASURE_SERVICES.every((s) => have.has(s))) return null;
    t.status = "erased";
    t.erasedAt = new Date();
    await em.flush();
    return t.erasedAt;
  });
  if (!flipped) return false;
  info("tenant-erasure: every service reported, academy erased", {
    tenantId,
    services: ERASURE_SERVICES.length,
  });
  await auditRecorded.publish(
    systemAuditMessage(tenantId, "Tenant erasure", {
      action: "tenant.erased",
      scopePath: "root",
      target: { type: "settings", id: `${tenantId}:closure`, label: "Academy closure" },
      changes: [{ field: "status", before: "erasing", after: "erased", class: "public" }],
      reason: "Every service reported its erasure",
      dedupeKey: `erasure:${tenantId}:erased`,
    }),
  );
  // The certificate of erasure (ACA-854). A failure here never undoes the flip: the daily
  // certificate sweep issues any certificate a lost run missed.
  try {
    await issueErasureCertificate(tenantId);
  } catch (e) {
    warn("tenant-erasure: certificate not issued, the daily sweep retries", {
      tenantId,
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
  return true;
}

export const _erasureReceipts = new Subscription(tenantErasureHandled, "tenancy-erasure-receipts", {
  handler: async (msg) => {
    await onErasureHandled(msg);
  },
});

export interface RetentionTargetWire {
  tenantId: string;
  status: string;
  /** `erase_after`: the day `due` was published; the sweeps count their periods from the rows' own dates. */
  erasingSince: string | null;
  erasedAt: string | null;
  financialYears: number;
  /** `quarterly` or `monthly`: how each financial record's VAT period is taken (owner decision P-7). */
  vatPeriod: string;
  safeguardingYears: number;
  auditYears: number;
}

/** Platform `retention.purge.enabled`; off when settings can't answer (nothing is purged on a guess). */
async function retentionPurgeOn(tenantId: string): Promise<boolean> {
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "retention." });
    return entries.find((e) => e.key === "retention.purge.enabled")?.value === true;
  } catch {
    return false;
  }
}

/**
 * Internal: the academies the carve-out retention sweeps (commerce / finance ledger, safety
 * safeguarding, audit log) work for: only `erasing` / `erased`, with the periods snapshotted
 * when erasure began (never below the statutory floors). Ids and numbers only.
 */
export const retentionTargets = api(
  { expose: false, method: "POST", path: "/internal/tenancy/erasure/retention-targets" },
  async (): Promise<{ targets: RetentionTargetWire[] }> =>
    guard(async () => {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.find(TenantRow, { status: { $in: ["erasing", "erased"] } }),
      );
      // Off until the owner turns retention purges on (platform `retention.purge.enabled`):
      // no target means every carve-out sweep deletes nothing.
      const first = rows[0];
      if (!first || !(await retentionPurgeOn(first.id as string))) return { targets: [] };
      return {
        targets: rows.map((t) => ({
          tenantId: t.id as string,
          status: t.status,
          erasingSince: t.eraseAfter?.toISOString() ?? null,
          erasedAt: t.erasedAt?.toISOString() ?? null,
          financialYears: Math.max(RETENTION_FLOORS.financial, t.retentionFinancialYears ?? 0),
          vatPeriod: parseVatPeriod(t.retentionVatPeriod),
          safeguardingYears: Math.max(
            RETENTION_FLOORS.safeguarding,
            t.retentionSafeguardingYears ?? 0,
          ),
          auditYears: Math.max(RETENTION_FLOORS.audit, t.retentionAuditYears ?? 0),
        })),
      };
    }),
);
