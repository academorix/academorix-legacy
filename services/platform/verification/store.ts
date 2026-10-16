import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuthData } from "../../lib/auth-data";
import { recordAudit, recordSystemAudit } from "./audit-publish";
import {
  aggregateBusiness,
  canTransition,
  expiryOf,
  isCaseStatus,
  isTerminal,
  nextStatus,
  safeReasons,
  type CaseStatus,
  type PartyUpdate,
  type ProviderUpdate,
  type Purpose,
  type Reason,
} from "./domain";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationPartyRow,
  type VerificationAttemptEntity,
  type VerificationCaseEntity,
} from "./entities";
import type { VerificationEventName } from "./events";
import { flushSoon, stage } from "./outbox";
import { getOrm } from "./orm";
import { policyAt } from "./policy";

/*
 * The case state machine and everything that changes it (backlog 17.4). One path for every
 * writer — the subject's endpoints, the signed webhook, reconciliation and the jobs:
 *
 *   moveCase        one allowed transition: status + reasons + expiry, evidence deadline on a
 *                   terminal status, audit + domain event staged in the same transaction
 *   applyUpdate     a normalized provider update for one session: ordering guard, attempt result,
 *                   minimized facts, KYB key people + linked-person cases, aggregation
 *
 * Routes (`verification_session_routes`, global) map a provider session to tenant / case /
 * attempt: the provider calls before any tenant is known, and the child KYC sessions it creates
 * for a business's key people carry no correlation of ours.
 */

export type Em = EntityManager;

export type Actor = { kind: "user"; a: AuthData } | { kind: "system"; name: string };

const PROVIDER_SYSTEM = "Verification provider";
export const systemActor = (name = PROVIDER_SYSTEM): Actor => ({ kind: "system", name });

const EVENT_FOR: Partial<Record<CaseStatus, VerificationEventName>> = {
  session_created: "verification.session-created",
  verified: "verification.verified",
  rejected: "verification.rejected",
  needs_review: "verification.pending-review",
  expired: "verification.expired",
  cancelled: "verification.cancelled",
};

/** Stage audit (by the actor) for a case. */
export async function auditCase(
  em: Em,
  c: VerificationCaseEntity,
  actor: Actor,
  input: Omit<Parameters<typeof recordAudit>[3], "scopePath" | "target">,
): Promise<void> {
  const full = {
    ...input,
    scopePath: c.rootPath,
    target: { type: "verification_case", id: c.id as string },
  };
  if (actor.kind === "user") await recordAudit(em, actor.a, c.tenantId as string, full);
  else await recordSystemAudit(em, c.tenantId as string, actor.name, full);
}

/** Stage the `verification-changed` v1 event for a case's current state. */
export async function emitCase(
  em: Em,
  c: VerificationCaseEntity,
  name: VerificationEventName,
  previousStatus: string | null,
  now: Date,
): Promise<void> {
  await stage(em, c.tenantId as string, {
    topic: "verification-changed",
    message: {
      version: 1,
      dedupeKey: `${c.id as string}:${name}:${now.toISOString()}`,
      name,
      tenantId: c.tenantId as string,
      caseId: c.id as string,
      parentCaseId: (c.parentCaseId as string | null) ?? null,
      subjectKind: c.subjectKind as "individual" | "organization",
      subjectUserId: (c.subjectUserId as string | null) ?? null,
      purpose: c.purpose,
      status: c.status,
      previousStatus,
      reasons: safeReasons(c.reasons),
      policyVersion: c.policyVersion,
      verifiedAt: c.verifiedAt?.toISOString() ?? null,
      expiresAt: c.expiresAt?.toISOString() ?? null,
      occurredAt: now.toISOString(),
    },
  });
}

/**
 * Give every provider session of the case an evidence reference with a deletion deadline (the
 * earlier one wins). Erasure is sticky. Already-deleted evidence is left alone.
 */
export async function scheduleEvidence(
  em: Em,
  c: VerificationCaseEntity,
  deleteAfter: Date,
  erasure: boolean,
  now: Date,
): Promise<void> {
  const attempts = await em.find(VerificationAttemptRow, { caseId: c.id as never });
  for (const t of attempts)
    await em.execute(
      `INSERT INTO verification_evidence
         (id, tenant_id, case_id, provider, provider_ref, evidence_type, collected_at, delete_after,
          deleted_at, privacy_erasure, delete_attempts, last_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, NULL)
       ON CONFLICT (tenant_id, provider, provider_ref) DO UPDATE
         SET delete_after = LEAST(verification_evidence.delete_after, EXCLUDED.delete_after),
             privacy_erasure = verification_evidence.privacy_erasure OR EXCLUDED.privacy_erasure
         WHERE verification_evidence.deleted_at IS NULL`,
      [
        fromPublicId("verificationEvidence", newPublicId("verificationEvidence")),
        fromPublicId("tenant", c.tenantId as string),
        fromPublicId("verificationCase", c.id as string),
        t.provider,
        t.providerSessionId,
        t.kind === "business" ? "business_session" : "identity_session",
        (t.completedAt ?? now).toISOString(),
        deleteAfter.toISOString(),
        erasure,
      ],
    );
}

/**
 * One transition (refused silently when the table does not allow it — callers that must refuse
 * a person check `canTransition` first). Returns whether the case moved.
 */
export async function moveCase(
  em: Em,
  c: VerificationCaseEntity,
  to: CaseStatus,
  reasons: readonly Reason[],
  now: Date,
  actor: Actor,
  opts: {
    action?: "verification_case.status_changed" | "verification_case.cancelled";
    idempotencyKey?: string;
  } = {},
): Promise<boolean> {
  const from = c.status as CaseStatus;
  if (!canTransition(from, to)) return false;
  const policy = policyAt(c.purpose as Purpose, c.policyVersion);
  c.status = to;
  c.reasons = [...reasons];
  c.updatedAt = now;
  if (to === "verified") {
    c.verifiedAt = now;
    c.expiresAt = expiryOf(now, policy.validDays, c.facts?.documentExpiry);
  }
  if (isTerminal(to)) {
    c.closedAt = now;
    const deadline = c.deletionRequestedAt
      ? now
      : new Date(now.getTime() + policy.evidenceRetentionDays * 86_400_000);
    await scheduleEvidence(
      em,
      c,
      deadline,
      !!c.deletionRequestedAt && c.subjectKind === "individual",
      now,
    );
  } else c.closedAt = null;
  await auditCase(em, c, actor, {
    action: opts.action ?? "verification_case.status_changed",
    changes: [
      { field: "status", before: from, after: to, class: "public" },
      ...(safeReasons(reasons).length
        ? [{ field: "reasons", after: safeReasons(reasons).join(","), class: "public" as const }]
        : []),
    ],
    idempotencyKey: opts.idempotencyKey ?? null,
    dedupeKey: `verification:${c.id as string}:${from}>${to}:${now.toISOString()}`,
  });
  await emitCase(em, c, EVENT_FOR[to] ?? "verification.status-changed", from, now);
  return true;
}

/* ---- routes --------------------------------------------------------------------------------- */

export interface Route {
  provider: string;
  sessionId: string;
  tenantId: string;
  caseId: string;
  attemptId: string;
}

export async function addRoute(em: Em, r: Route): Promise<void> {
  await em.execute(
    `INSERT INTO verification_session_routes
       (provider, provider_session_id, tenant_id, case_id, attempt_id, created_at)
     VALUES (?, ?, ?, ?, ?, now()) ON CONFLICT DO NOTHING`,
    [
      r.provider,
      r.sessionId,
      fromPublicId("tenant", r.tenantId),
      fromPublicId("verificationCase", r.caseId),
      fromPublicId("verificationAttempt", r.attemptId),
    ],
  );
}

type RouteRow = { tenant_id: string; case_id: string; attempt_id: string };

const toRoute = (provider: string, sessionId: string, r: RouteRow): Route => ({
  provider,
  sessionId,
  tenantId: toPublicId("tenant", r.tenant_id),
  caseId: toPublicId("verificationCase", r.case_id),
  attemptId: toPublicId("verificationAttempt", r.attempt_id),
});

const ROUTE_SQL = `SELECT tenant_id::text AS tenant_id, case_id::text AS case_id, attempt_id::text AS attempt_id
  FROM verification_session_routes WHERE provider = ? AND provider_session_id = ?`;

/** The route of a provider session, before any tenant is known (global table). */
export async function findRoute(provider: string, sessionId: string): Promise<Route | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<RouteRow[]>(ROUTE_SQL, [provider, sessionId]),
  );
  return rows[0] ? toRoute(provider, sessionId, rows[0]) : null;
}

async function routeIn(em: Em, provider: string, sessionId: string): Promise<Route | null> {
  const rows = await em.execute<RouteRow[]>(ROUTE_SQL, [provider, sessionId]);
  return rows[0] ? toRoute(provider, sessionId, rows[0]) : null;
}

/* ---- provider updates ----------------------------------------------------------------------- */

async function latestAttempt(em: Em, caseId: string): Promise<VerificationAttemptEntity | null> {
  return em.findOne(
    VerificationAttemptRow,
    { caseId: caseId as never },
    { orderBy: { attemptNo: "desc" } },
  );
}

/** A KYB parent's status from its own provider status + its key people's checks. */
async function aggregateParent(em: Em, parent: VerificationCaseEntity) {
  const attempt = await latestAttempt(em, parent.id as string);
  if (!attempt?.result || !isCaseStatus(attempt.result)) return null;
  const parties = await em.find(VerificationPartyRow, { caseId: parent.id as never });
  const childIds = parties.map((p) => p.childCaseId).filter((x): x is NonNullable<typeof x> => !!x);
  const children = childIds.length
    ? await em.find(VerificationCaseRow, { id: { $in: childIds as never[] } })
    : [];
  const statusOf = new Map(children.map((k) => [k.id as string, k.status as CaseStatus]));
  return aggregateBusiness({
    providerStatus: attempt.result,
    providerReasons: attempt.reasons as Reason[],
    facts: parent.facts ?? {},
    parties: parties.map((p) => ({
      requiresVerification: p.requiresVerification,
      skipped: p.skipped,
      childDeleted: false,
      status:
        (p.childCaseId ? statusOf.get(p.childCaseId as string) : null) ??
        (p.status && isCaseStatus(p.status) ? p.status : null),
    })),
  });
}

async function settleParent(em: Em, parent: VerificationCaseEntity, now: Date, actor: Actor) {
  const agg = await aggregateParent(em, parent);
  if (!agg) return;
  const next = nextStatus(parent.status as CaseStatus, agg.status);
  if (next)
    await moveCase(
      em,
      parent,
      next,
      next === agg.status ? agg.reasons : [...agg.reasons, "manual_review_required"],
      now,
      actor,
    );
  else if (parent.status === agg.status) parent.reasons = agg.reasons;
}

/** Upsert the business's key people; open a linked-person case for each provider child session. */
async function syncParties(
  em: Em,
  parent: VerificationCaseEntity,
  provider: string,
  parties: readonly PartyUpdate[],
  now: Date,
  actor: Actor,
): Promise<void> {
  const existing = await em.find(VerificationPartyRow, { caseId: parent.id as never });
  const byId = new Map(existing.map((p) => [p.providerPartyId, p]));
  const seen = new Set<string>();
  let changed = false;
  for (const u of parties) {
    seen.add(u.providerPartyId);
    let row = byId.get(u.providerPartyId);
    if (!row) {
      row = em.create(VerificationPartyRow, {
        id: newPublicId("verificationParty") as never,
        tenantId: parent.tenantId,
        caseId: parent.id,
        provider,
        providerPartyId: u.providerPartyId,
        entityType: u.entityType,
        roles: u.roles,
        ownershipBp: u.ownershipBp,
        source: u.source,
        requiresVerification: u.requiresVerification,
        skipped: u.skipped,
        childCaseId: null,
        status: null,
        updatedAt: now,
      });
      changed = true;
    } else {
      const before = JSON.stringify([
        row.roles,
        row.ownershipBp,
        row.source,
        row.requiresVerification,
        row.skipped,
      ]);
      Object.assign(row, {
        entityType: u.entityType,
        roles: u.roles,
        ownershipBp: u.ownershipBp,
        source: u.source,
        requiresVerification: u.requiresVerification,
        skipped: u.skipped,
      });
      if (
        before !==
        JSON.stringify([
          row.roles,
          row.ownershipBp,
          row.source,
          row.requiresVerification,
          row.skipped,
        ])
      )
        changed = true;
    }

    // The linked-person case: one per provider child session, found again through its route.
    if (u.childSessionId && !row.childCaseId) {
      const route = await routeIn(em, provider, u.childSessionId);
      if (route && route.tenantId === (parent.tenantId as string))
        row.childCaseId = route.caseId as never;
      else if (!route) {
        const childId = newPublicId("verificationCase");
        const attemptId = newPublicId("verificationAttempt");
        const child = em.create(VerificationCaseRow, {
          id: childId as never,
          tenantId: parent.tenantId,
          subjectKind: u.entityType === "company" ? "organization" : "individual",
          subjectUserId: null,
          purpose: parent.purpose,
          country: null,
          rootPath: parent.rootPath,
          policyVersion: parent.policyVersion,
          policyHash: parent.policyHash,
          status: "session_created",
          reasons: [],
          facts: {},
          parentCaseId: parent.id,
          requestedBy: parent.requestedBy,
          createdAt: now,
          updatedAt: now,
          verifiedAt: null,
          expiresAt: null,
          closedAt: null,
          deletionRequestedAt: null,
        });
        em.create(VerificationAttemptRow, {
          id: attemptId as never,
          tenantId: parent.tenantId,
          caseId: childId as never,
          attemptNo: 1,
          kind: u.entityType === "company" ? "business" : "individual",
          provider,
          providerSessionId: u.childSessionId,
          result: null,
          reasons: [],
          createdAt: now,
          completedAt: null,
          lastEventAt: null,
          lastPolledAt: null,
        });
        await em.flush();
        await addRoute(em, {
          provider,
          sessionId: u.childSessionId,
          tenantId: parent.tenantId as string,
          caseId: childId,
          attemptId,
        });
        row.childCaseId = childId as never;
        await auditCase(em, child, actor, {
          action: "verification_case.opened",
          changes: [
            { field: "purpose", after: child.purpose, class: "public" },
            { field: "parent_case", after: parent.id as string, class: "public" },
            { field: "party_roles", after: u.roles.join(","), class: "public" },
          ],
          dedupeKey: `verification:${childId}:opened`,
        });
        await emitCase(em, child, "verification.party-updated", null, now);
      }
      changed = true;
    }

    // The provider's view of the person's check (covers a lost child webhook).
    if (u.childDeleted) {
      // Deleted at the provider: it can never settle and never counts as a pass (review).
      const child = row.childCaseId
        ? await em.findOne(VerificationCaseRow, { id: row.childCaseId as never })
        : null;
      if (child && !isTerminal(child.status as CaseStatus))
        await moveCase(em, child, "cancelled", [], now, actor, { action: "verification_case.cancelled" });
      row.status = "cancelled";
    } else if (row.childCaseId && u.childStatus) {
      const child = await em.findOne(VerificationCaseRow, { id: row.childCaseId as never });
      if (child) {
        const next = nextStatus(child.status as CaseStatus, u.childStatus);
        if (next) await moveCase(em, child, next, [], now, actor);
        row.status = child.status;
      }
    } else if (u.childStatus) row.status = u.childStatus;
    row.updatedAt = now;
  }
  // The provider's submitted list is the final one: drop people it no longer lists.
  for (const p of existing)
    if (!seen.has(p.providerPartyId)) {
      em.remove(p);
      changed = true;
    }
  await em.flush();
  if (changed)
    await auditCase(em, parent, actor, {
      action: "verification_case.parties_updated",
      changes: [
        { field: "parties", after: parties.length, class: "public" },
        {
          field: "parties_requiring_check",
          after: parties.filter((p) => p.requiresVerification && !p.skipped).length,
          class: "public",
        },
      ],
      dedupeKey: `verification:${parent.id as string}:parties:${now.toISOString()}`,
    });
}

export type ApplyOutcome = "applied" | "stale" | "unrouted";

/**
 * Apply one normalized provider update to the session's attempt and case (and, for a key person,
 * the KYB parent). Idempotent and order-safe: an update older than the newest applied one changes
 * nothing; a decision on an earlier attempt never moves the case; an unknown transition is ignored.
 */
export async function applyUpdate(
  route: Route,
  u: ProviderUpdate,
  now: Date,
  actor: Actor = systemActor(),
): Promise<ApplyOutcome> {
  const outcome = await withTenant(await getOrm(), { tenantID: route.tenantId }, async (em) => {
    const attempt = await em.findOne(VerificationAttemptRow, { id: route.attemptId as never });
    if (!attempt || (attempt.caseId as string) !== route.caseId) return "unrouted" as const;
    if (attempt.lastEventAt && u.occurredAt.getTime() < attempt.lastEventAt.getTime())
      return "stale" as const;
    attempt.lastEventAt = u.occurredAt;
    attempt.result = u.status;
    attempt.reasons = u.reasons;
    if (isTerminal(u.status)) attempt.completedAt = attempt.completedAt ?? u.occurredAt;

    const c = await em.findOneOrFail(VerificationCaseRow, { id: route.caseId as never });
    if (u.facts && Object.keys(u.facts).length) c.facts = { ...(c.facts ?? {}), ...u.facts };

    const latest = await latestAttempt(em, c.id as string);
    if (latest && latest.attemptNo > attempt.attemptNo) {
      // A decision on a superseded attempt: kept on the attempt, never moves the case.
      await em.flush();
      return "applied" as const;
    }

    if (attempt.kind === "business") {
      if (u.parties) await syncParties(em, c, attempt.provider, u.parties, now, actor);
      await settleParent(em, c, now, actor);
    } else {
      let target = u.status;
      let reasons: Reason[] = [...u.reasons];
      // A minor never passes a document check (guardian-led flows only): a person decides.
      if (target === "verified" && c.facts?.isAdult === false) {
        target = "needs_review";
        reasons = [...reasons, "minor_subject"];
      }
      const next = nextStatus(c.status as CaseStatus, target);
      if (next)
        await moveCase(
          em,
          c,
          next,
          next === target ? reasons : [...reasons, "manual_review_required"],
          now,
          actor,
        );
      else if (c.status === target) c.reasons = reasons;
    }

    if (c.parentCaseId) {
      const parent = await em.findOne(VerificationCaseRow, { id: c.parentCaseId as never });
      if (parent) {
        const party = await em.findOne(VerificationPartyRow, { childCaseId: c.id as never });
        if (party) {
          party.status = c.status;
          party.updatedAt = now;
        }
        await settleParent(em, parent, now, actor);
      }
    }
    await em.flush();
    return "applied" as const;
  });
  if (outcome === "applied") await flushSoon(route.tenantId);
  return outcome;
}
