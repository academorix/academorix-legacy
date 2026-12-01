import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { IncomingMessage } from "node:http";

import { isAuditAction } from "@academorix/audit";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";
import { identity } from "~encore/clients";

import { envConfig } from "#lib/env-config";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { verificationPolicy } from "../../cases/services/policy-read.service";
import {
  aggregateKyb,
  canTransition,
  isTerminal,
  kybRequiredRoles,
  MAX_ATTEMPTS,
  type CaseStatus,
  type IndividualVerificationProvider,
  type KybPerson,
  type PartyRole,
  type PartyState,
  type Reason,
} from "../functions/domain.function";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationEvidenceRow,
  VerificationPartyRow,
  WebhookEventRow,
  type VerificationCaseEntity,
} from "../../../database/entities/entities";
import { syncBusinessRequirementAfterCommit } from "./register-kyb";
import { caseDecided } from "../../cases/events/case-decided.event";
import { getOrm } from "../../../database/orm";
import { retentionWindowDays } from "../../cases/services/retention-window.service";
import { kycProvider } from "../../cases/drivers/provider-registry.driver";

/*
 * Provider webhook (backlog 17.4):
 *
 *   POST /verification/webhooks/didit   PUBLIC (Didit → us)
 *
 * Authenticated by the provider's signature over the raw body inside a replay window: an
 * unsigned, mis-signed or stale request answers 401 and changes nothing. A signed event is
 * processed once (ledger keyed by the provider's event) and idempotently (forward-only status).
 * The tenant comes from our own correlation id and is checked against the attempt's session id;
 * the ledger is global, everything else runs inside `withTenant`.
 *
 * Retention of provider-held evidence: a terminal result records an evidence *reference* with a
 * deletion deadline; `retention.ts` deletes it at the provider when the deadline passes. A terminal
 * result is also published as `verification.case-decided` v1 for the product services.
 */

interface WebhookResult {
  status: number;
  contentType: string;
  body: string;
}

const json = (status: number, body: unknown): WebhookResult => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : (c as Buffer);
    size += b.length;
    if (size > 200_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const lowerHeaders = (req: IncomingMessage): Record<string, string> =>
  Object.fromEntries(
    Object.entries(req.headers).map(([k, v]) => [
      k.toLowerCase(),
      Array.isArray(v) ? v[0]! : (v ?? ""),
    ]),
  );

/** Default retention of provider-held evidence; the real value is an open decision (17.1 / 17.2). */
export const EVIDENCE_RETENTION_DAYS =
  RETENTION_WINDOWS["retention.verification.evidenceDays"].default;

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

interface CaseChange {
  caseId: string;
  from: CaseStatus;
  to: CaseStatus;
  reason: Reason | null;
  rootPath: string;
  subjectUserId: string | null;
  purpose: string;
}

interface AddedParty {
  partyId: string;
  role: PartyRole;
  source: "registry" | "document";
  matched: boolean;
  rootPath: string;
}

/**
 * Store the people the provider named for the entity (registry / document sources, 17.4) as party
 * rows of the business case: only the role and the opaque `ref`. A person whose email matches an
 * academy member is linked to that member (a required one gets their own KYC case, the member
 * consents and starts it themselves); anyone else stays unmatched until an owner / admin links
 * them. Idempotent per (case, ref, role) and per (case, member, role), so a replayed or later
 * webhook adds nothing twice.
 */
async function syncKybPeople(
  em: Em,
  c: VerificationCaseEntity,
  people: readonly KybPerson[],
  members: ReadonlyMap<string, string>,
  now: Date,
  requiredRoles: readonly PartyRole[],
): Promise<AddedParty[]> {
  const added: AddedParty[] = [];
  for (const person of people) {
    const caseId = c.id as never;
    if (await em.count(VerificationPartyRow, { caseId, personRef: person.ref, role: person.role }))
      continue;
    const userId = person.email ? (members.get(person.email) ?? null) : null;
    if (
      userId &&
      (await em.count(VerificationPartyRow, {
        caseId,
        subjectUserId: userId as never,
        role: person.role,
      }))
    )
      continue;
    const required = requiredRoles.includes(person.role);
    let linkedCaseId: string | null = null;
    if (required && userId) {
      const open = await em.findOne(VerificationCaseRow, {
        subjectUserId: userId as never,
        purpose: "business_payouts",
        status: { $nin: ["verified", "rejected", "expired", "cancelled"] },
      });
      if (open) linkedCaseId = open.id as string;
      else {
        const own = em.create(VerificationCaseRow, {
          id: newPublicId("verificationCase") as never,
          tenantId: c.tenantId as never,
          subjectKind: "individual",
          subjectUserId: userId as never,
          purpose: "business_payouts",
          country: null,
          rootPath: c.rootPath,
          policyVersion: c.policyVersion,
          status: "not_started",
          reason: null,
          requestedBy: c.requestedBy as never,
          createdAt: now,
          updatedAt: now,
          verifiedAt: null,
          expiresAt: null,
          attemptAllowance: MAX_ATTEMPTS,
          escalatedAt: null,
        });
        linkedCaseId = own.id as string;
      }
    }
    const row = em.create(VerificationPartyRow, {
      id: newPublicId("verificationParty") as never,
      tenantId: c.tenantId as never,
      caseId,
      role: person.role,
      subjectUserId: userId as never,
      personRef: person.ref,
      required,
      linkedCaseId: linkedCaseId as never,
      source: person.source,
      createdBy: c.requestedBy as never,
      createdAt: now,
    });
    added.push({
      partyId: row.id as string,
      role: person.role,
      source: person.source,
      matched: !!userId,
      rootPath: c.rootPath,
    });
  }
  await em.flush();
  return added;
}

/** Each party of a business case with its linked person's case status. */
async function partyStates(em: Em, caseId: string): Promise<PartyState[]> {
  const parties = await em.find(VerificationPartyRow, { caseId: caseId as never });
  const ids = parties.map((p) => p.linkedCaseId as string | null).filter((x): x is string => !!x);
  const cases = ids.length
    ? await em.find(VerificationCaseRow, { id: { $in: ids as never[] } })
    : [];
  const status = new Map(cases.map((x) => [x.id as string, x.status as CaseStatus]));
  return parties.map((p) => ({
    required: p.required,
    status: status.get(p.linkedCaseId as string) ?? null,
  }));
}

/** Forward-only move of a case to `t`; a same-status result may still update the safe reason. */
function move(
  c: VerificationCaseEntity,
  t: { status: CaseStatus; reason: Reason | null },
  now: Date,
  at: Date,
): CaseChange | null {
  const from = c.status as CaseStatus;
  if (!canTransition(from, t.status)) {
    if (t.status === from && !isTerminal(from) && c.reason !== t.reason) {
      c.reason = t.reason;
      c.updatedAt = now;
    }
    return null;
  }
  c.status = t.status;
  c.reason = t.reason;
  c.updatedAt = now;
  if (t.status === "verified") c.verifiedAt = at;
  return {
    caseId: c.id as string,
    from,
    to: t.status,
    reason: t.reason,
    rootPath: c.rootPath,
    subjectUserId: (c.subjectUserId as string | null) ?? null,
    purpose: c.purpose,
  };
}

/**
 * A linked person's case reached a terminal status (webhook or reviewer): re-aggregate every
 * business case waiting on them whose entity result is already in (its last terminal attempt).
 */
export async function reaggregateParents(
  em: Em,
  childCaseId: string,
  now: Date,
  at: Date,
): Promise<CaseChange[]> {
  const out: CaseChange[] = [];
  const links = await em.find(VerificationPartyRow, { linkedCaseId: childCaseId as never });
  for (const parentId of new Set(links.map((l) => l.caseId as string))) {
    const parent = await em.findOne(VerificationCaseRow, { id: parentId as never });
    const last = await em.findOne(
      VerificationAttemptRow,
      { caseId: parentId as never, result: { $ne: null } },
      { orderBy: { attemptNo: "desc" } },
    );
    if (!parent || !last) continue;
    const t = aggregateKyb(
      last.result as CaseStatus,
      (last.reason as Reason | null) ?? null,
      await partyStates(em, parentId),
    );
    const m = move(parent, t, now, at);
    if (m) out.push(m);
  }
  await em.flush();
  return out;
}

/** Audit each status change (system actor) and publish `verification-case-decided` for terminal ones. */
export async function publishChanges(
  tenantId: string,
  changes: readonly CaseChange[],
  occurredAt: Date,
  dedupeKey: (caseId: string) => string,
): Promise<void> {
  for (const ch of changes) {
    // Every reachable status is in the audit catalogue (domain.test.ts); an unknown action would
    // make the audit subscriber retry forever, so it is skipped rather than published.
    const action = `verification_case.${ch.to}`;
    if (isAuditAction(action))
      await recordSystemAudit(tenantId, "Verification provider", {
        action,
        scopePath: ch.rootPath,
        target: { type: "verification_case", id: ch.caseId },
        changes: [
          { field: "status", before: ch.from, after: ch.to, class: "public" },
          ...(ch.reason ? [{ field: "reason", after: ch.reason, class: "public" }] : []),
        ],
        dedupeKey: dedupeKey(ch.caseId),
      });
    if (isTerminal(ch.to))
      await caseDecided.publish({
        version: 1,
        tenantId,
        caseId: ch.caseId,
        subjectUserId: ch.subjectUserId,
        purpose: ch.purpose,
        status: ch.to,
        reason: ch.reason,
        occurredAt: occurredAt.toISOString(),
      });
  }
  // The academy's business check is a row of the requirements register (ACA-2586): after a change to a
  // `business_payouts` case (the business case, or one of its people) the row is mirrored again.
  if (changes.some((ch) => ch.purpose === "business_payouts"))
    await syncBusinessRequirementAfterCommit(tenantId);
}

export async function handleVerificationWebhook(
  provider: IndividualVerificationProvider,
  headers: Record<string, string>,
  rawBody: string,
  now = new Date(),
): Promise<WebhookResult> {
  const ev = provider.verifyWebhook(headers, rawBody, now);
  if (!ev) return json(401, { error: "unauthorized" });

  const orm = await getOrm();
  const seen = await withGlobal(orm, (em) =>
    em.count(WebhookEventRow, { provider: provider.key, eventKey: ev.eventKey }),
  );
  if (seen > 0) return json(200, { ok: true, duplicate: true });

  const [tenantId, caseId] = (ev.correlation ?? "").split(":");
  try {
    fromPublicId("tenant", tenantId ?? "");
    fromPublicId("verificationCase", caseId ?? "");
  } catch {
    return json(200, { ok: true, ignored: true });
  }

  // The people a KYB result names; matched to academy members by email (never stored).
  // Off in staging and production until the owner turns it on (`envConfig().kybPartySources`).
  const people = envConfig().kybPartySources ? (provider.businessPeople?.(rawBody) ?? []) : [];
  const emails = people.map((p) => p.email).filter((e): e is string => !!e);
  const members = new Map<string, string>();
  if (emails.length)
    for (const m of (await identity.matchMembersByEmail({ tenantId: tenantId!, emails })).matches)
      members.set(m.email, m.userId);
  let added: AddedParty[] = [];
  // Which named people need their own check: the academy's live policy (ACA-704).
  const requiredRoles = people.length ? kybRequiredRoles(await verificationPolicy(tenantId!)) : [];

  const evidenceDays = await retentionWindowDays("retention.verification.evidenceDays");
  const changes = await withTenant(orm, { tenantID: tenantId! }, async (em) => {
    const attempt = await em.findOne(VerificationAttemptRow, {
      providerSessionId: ev.sessionId,
      provider: provider.key,
    });
    // The session must belong to the case the correlation names: a forged pairing changes nothing.
    if (!attempt || (attempt.caseId as string) !== caseId) return [];
    const c = await em.findOne(VerificationCaseRow, { id: caseId as never });
    if (!c) return [];
    const org = c.subjectKind === "organization";
    // The provider's first terminal result for this session: it now holds evidence to delete later.
    if (isTerminal(ev.status) && attempt.result === null)
      em.create(VerificationEvidenceRow, {
        id: newPublicId("verificationEvidence") as never,
        tenantId: tenantId as never,
        caseId: c.id as never,
        provider: provider.key,
        providerRef: ev.sessionId,
        evidenceType: org ? "registry" : "id_document",
        collectedAt: ev.occurredAt,
        deleteAfter: new Date(now.getTime() + evidenceDays * 86_400_000),
        deletedAt: null,
      });
    if (isTerminal(ev.status)) {
      attempt.result = ev.status;
      attempt.reason = ev.reason;
      attempt.completedAt = ev.occurredAt;
    }
    if (org && people.length)
      added = await syncKybPeople(em, c, people, members, now, requiredRoles);
    // A business case also waits for its required people (aggregateKyb).
    const target = org
      ? aggregateKyb(ev.status, ev.reason, await partyStates(em, caseId!))
      : { status: ev.status, reason: ev.reason };
    const out: CaseChange[] = [];
    const moved = move(c, target, now, ev.occurredAt);
    if (moved) out.push(moved);
    await em.flush();

    if (!org && moved && isTerminal(moved.to))
      out.push(...(await reaggregateParents(em, caseId!, now, ev.occurredAt)));
    return out;
  });

  const base = `verification:${provider.key}:${ev.eventKey}`;
  for (const p of added)
    await recordSystemAudit(tenantId!, "Verification provider", {
      action: "verification_case.party_added",
      scopePath: p.rootPath,
      target: { type: "verification_case", id: caseId! },
      changes: [
        { field: "role", after: p.role, class: "public" },
        { field: "source", after: p.source, class: "public" },
        { field: "matched_member", after: String(p.matched), class: "public" },
      ],
      dedupeKey: `${base}:party:${p.partyId}`,
    });
  await publishChanges(tenantId!, changes, ev.occurredAt, (id) =>
    id === caseId ? base : `${base}:${id}`,
  );

  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO verification_webhook_events (provider, event_key, received_at)
       VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
      [provider.key, ev.eventKey, now.toISOString()],
    ),
  );
  return json(200, { ok: true });
}

/** `POST /verification/webhooks/didit` — PUBLIC (Didit → us): signature-verified; 401 otherwise. */
export const diditWebhook = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/verification/webhooks/didit",
  },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      result = await handleVerificationWebhook(
        kycProvider(),
        lowerHeaders(req),
        await readBody(req),
      );
    } catch (e) {
      error("verification webhook failed", { error: e instanceof Error ? e.message : "unknown" });
      result = json(500, { error: "temporarily unavailable" });
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", result.contentType);
    resp.end(result.body);
  },
);
