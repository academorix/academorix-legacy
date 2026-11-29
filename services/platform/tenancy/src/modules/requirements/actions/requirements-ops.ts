import {
  fromPublicId,
  newPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import {
  DECISION_STATUS,
  REQUIREMENT_KEYS,
  REVIEW_DECISIONS,
  canDecide,
  decisionNeedsReason,
  isReviewKey,
  maskedLast4,
  requirementRows,
  requirementsKindOf,
  isVerified,
  type RequirementItemState,
  type RequirementStatus,
  type RequirementsKind,
  type ReviewDecision,
  type ReviewKey,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { caller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { publishAccountNotice } from "../../tenancy/services/account-notices";
import { recordAudit } from "../../tenancy/functions/audit-publish";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  ITEM_COLUMNS,
  REQUIREMENT_DOCUMENT_PURPOSE,
  rootPathOf,
  type ItemDbRow,
} from "../services/requirements-store";

/*
 * Self-service requirements, Academorix's side (ACA-2165): the Ops review queue. Internal: the Support
 * Service checks the Operator Flag, a second factor and the roster capability `verification_review`
 * (a decision also needs a fresh second factor) before it calls these; anyone else never reaches them
 * and the endpoints answer `not_found` to a caller who is not an operator all the same. Not exposed.
 *
 *   POST /internal/ops/tenancy/requirements/queue    items by status (default: waiting for review),
 *                                                    oldest first, across academies
 *   POST /internal/ops/tenancy/requirements/item     one item: academy, masked number, text, trail and
 *                                                    signed document links (5 minutes); the read is audited
 *   POST /internal/ops/tenancy/requirements/decide   approve | ask_again | reject, with a reason unless
 *                                                    approving; only an item waiting for review
 *
 * A decision runs in the item's own academy under its lock: the status, the trail row (the reviewer's
 * free-text reason lives there and is shown to the academy, never in the audit log) and `tenants.verified_at`
 * (set once every verification item its kind needs is approved, cleared when one stops being) commit
 * together. The academy's owners and admins are then told (in-app and email: the item's name from a fixed
 * key, never the reason). The audit records ids, keys and status words only.
 */

/** The reviewer: an operator, never a member acting for someone (the Support Service has gated them already). */
function reviewer(): AuthData {
  const a = caller();
  if (a.operator !== true || a.actingFor)
    throw coded.notFound("tenancy_requirements_item_not_found", "not found");
  return a;
}

/** Cross-academy reads for the queue and the item lookup only (the migration's bypass clause). */
async function withPrivileged<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return fn(em);
  });
}

// --- wire ----------------------------------------------------------------------------------------------------

export interface OpsRequirementRowWire {
  itemId: string;
  tenantId: string;
  academyName: string;
  kind: RequirementsKind;
  key: ReviewKey;
  status: RequirementStatus;
  /** Submissions so far. */
  attempt: number;
  submittedAt: string | null;
  decidedAt: string | null;
}

export interface OpsRequirementTrailWire {
  action: "submitted" | ReviewDecision;
  attempt: number;
  /** The academy member who submitted, or the reviewer. */
  actorUserId: string;
  /** The reviewer's words, shown to the academy. */
  reason: string | null;
  at: string;
}

export interface OpsRequirementDocumentWire {
  fileId: string;
  /** A signed link, 5 minutes; null while the file is not ready (still being checked) and in a decision's answer. */
  url: string | null;
  expiresAt: string | null;
}

export interface OpsRequirementDetailWire {
  item: OpsRequirementRowWire & {
    /** An identity number as the reviewer sees it: dots and the last four. */
    maskedNumber: string | null;
    /** The SMS sender name or the signatory's name, as typed. */
    text: string | null;
    /** The reason given at the last decision. */
    reason: string | null;
  };
  academy: { id: string; name: string; kind: RequirementsKind; verified: boolean };
  documents: OpsRequirementDocumentWire[];
  trail: OpsRequirementTrailWire[];
}

export interface OpsRequirementQueueRequest {
  /** Default `in_review`; any status lists what was decided (newest decision first). */
  status?: string;
  key?: string;
  /** Part of the academy's name. */
  search?: string;
  cursor?: string;
  limit?: number;
}

export interface OpsRequirementDecisionRequest {
  itemId: string;
  decision: string;
  /** Required to ask again or reject (3 to 500 characters); ignored when approving. */
  reason?: string;
}

const STATUSES: readonly RequirementStatus[] = [
  "todo",
  "in_review",
  "changes_requested",
  "rejected",
  "done",
];
const DECISION_REASON_MIN = 3;
const DECISION_REASON_MAX = 500;
const QUEUE_DEFAULT = 50;
const QUEUE_MAX = 100;
/** `<ISO time with microseconds>~<uuid>`: the keyset of the queue's order. */
const CURSOR = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z~[0-9a-f-]{36}$/;

function itemUuid(itemId: string): string {
  const uuid = tryFromPublicId("requirementItem", itemId);
  if (!uuid) throw coded.notFound("tenancy_requirements_item_not_found", "item not found");
  return uuid;
}

// --- the queue -----------------------------------------------------------------------------------------------

interface QueueDbRow {
  id: string;
  tenant_id: string;
  key: string;
  status: string;
  attempt: number;
  submitted_at: Date | null;
  decided_at: Date | null;
  academy_name: string;
  business_type: string;
  sort_text: string;
}

interface DetailDbRow extends QueueDbRow {
  number_last4: string | null;
  text: string | null;
  decision_reason: string | null;
  file_ids: string[] | null;
  verified_at: Date | null;
}

const rowWire = (r: QueueDbRow): OpsRequirementRowWire => ({
  itemId: toPublicId("requirementItem", r.id),
  tenantId: toPublicId("tenant", r.tenant_id),
  academyName: r.academy_name,
  kind: requirementsKindOf(r.business_type),
  key: r.key as ReviewKey,
  status: r.status as RequirementStatus,
  attempt: Number(r.attempt),
  submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
  decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
});

export const opsRequirementsQueue = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/tenancy/requirements/queue" },
  async (
    req: OpsRequirementQueueRequest,
  ): Promise<{ items: OpsRequirementRowWire[]; nextCursor: string | null }> =>
    guard(async () => {
      reviewer();
      const status = (req.status ?? "in_review") as RequirementStatus;
      if (!STATUSES.includes(status))
        throw coded.invalidArgument("tenancy_requirements_unknown_key", "unknown status");
      if (req.key !== undefined && !isReviewKey(req.key))
        throw coded.invalidArgument("tenancy_requirements_unknown_key", "unknown requirement");
      if (req.cursor !== undefined && !CURSOR.test(req.cursor))
        throw coded.invalidArgument("invalid_cursor", "invalid cursor");
      const limit = Math.min(Math.max(Math.trunc(req.limit ?? QUEUE_DEFAULT), 1), QUEUE_MAX);
      // Waiting items: oldest first (the order to answer in). A decided status: newest decision first.
      const waiting = status === "in_review";
      const sortAt = waiting ? "i.submitted_at" : "COALESCE(i.decided_at, i.submitted_at)";
      const where = ["i.status = ?"];
      const params: unknown[] = [status];
      if (req.key) {
        where.push("i.key = ?");
        params.push(req.key);
      }
      const search = (req.search ?? "").trim().slice(0, 80);
      if (search) {
        where.push("t.name ILIKE ?");
        params.push(`%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      }
      if (req.cursor) {
        const [at, id] = req.cursor.split("~") as [string, string];
        where.push(`(${sortAt}, i.id) ${waiting ? ">" : "<"} (?::timestamptz, ?::uuid)`);
        params.push(at, id);
      }
      const rows = await withPrivileged((em) =>
        em.execute<QueueDbRow[]>(
          `SELECT i.id::text AS id, i.tenant_id::text AS tenant_id, i.key, i.status, i.attempt,
                  i.submitted_at, i.decided_at, t.name AS academy_name, t.business_type,
                  to_char(${sortAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_text
             FROM requirement_items i JOIN tenants t ON t.id = i.tenant_id
            WHERE ${where.join(" AND ")}
            ORDER BY ${sortAt} ${waiting ? "ASC" : "DESC"}, i.id ${waiting ? "ASC" : "DESC"}
            LIMIT ?`,
          [...params, limit + 1],
        ),
      );
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page.map(rowWire),
        nextCursor: rows.length > limit && last ? `${last.sort_text}~${last.id}` : null,
      };
    }),
);

// --- one item ------------------------------------------------------------------------------------------------

/**
 * One item with its trail. `sign` adds the 5-minute document links (the item read); a decision's answer
 * carries none (`url` null), so nothing signed is ever stored with an idempotent outcome.
 */
async function loadDetail(
  itemUuidValue: string,
  sign: boolean,
): Promise<{ wire: OpsRequirementDetailWire; tenantId: string; fileIds: string[] }> {
  const found = await withPrivileged(async (em) => {
    const [row] = await em.execute<DetailDbRow[]>(
      `SELECT i.id::text AS id, i.tenant_id::text AS tenant_id, i.key, i.status, i.attempt,
              i.submitted_at, i.decided_at, t.name AS academy_name, t.business_type,
              i.number_last4, i.text, i.decision_reason, i.file_ids::text[] AS file_ids,
              t.verified_at, '' AS sort_text
         FROM requirement_items i JOIN tenants t ON t.id = i.tenant_id
        WHERE i.id = ?::uuid`,
      [itemUuidValue],
    );
    if (!row) return null;
    const trail = await em.execute<
      { action: string; attempt: number; actor_user_id: string; reason: string | null; at: Date }[]
    >(
      `SELECT action, attempt, actor_user_id::text AS actor_user_id, reason, at
         FROM requirement_reviews WHERE item_id = ?::uuid ORDER BY at, id`,
      [itemUuidValue],
    );
    return { row, trail };
  });
  if (!found) throw coded.notFound("tenancy_requirements_item_not_found", "item not found");
  const { row, trail } = found;
  const tenantId = toPublicId("tenant", row.tenant_id);
  const itemId = toPublicId("requirementItem", row.id);
  const fileIds = (row.file_ids ?? []).map((u) => toPublicId("file", u));
  // Signed as the academy that owns the files (platform/files keeps them under their tenant).
  const as = authAs({ tenantID: tenantId, name: "Requirements review" });
  const documents: OpsRequirementDocumentWire[] = [];
  for (const fileId of fileIds)
    try {
      if (!sign) throw new Error("not signed");
      const s = await files.ownedFileUrl(
        { fileId, ownerId: itemId, purpose: REQUIREMENT_DOCUMENT_PURPOSE },
        { authData: as },
      );
      documents.push({ fileId, url: s.url, expiresAt: s.expiresAt });
    } catch {
      documents.push({ fileId, url: null, expiresAt: null });
    }
  const open = row.status === "changes_requested" || row.status === "rejected";
  return {
    tenantId,
    fileIds,
    wire: {
      item: {
        ...rowWire(row),
        maskedNumber: row.number_last4 ? maskedLast4(row.number_last4) : null,
        text: row.text,
        reason: open ? row.decision_reason : null,
      },
      academy: {
        id: tenantId,
        name: row.academy_name,
        kind: requirementsKindOf(row.business_type),
        verified: row.verified_at != null,
      },
      documents,
      trail: trail.map((t) => ({
        action: t.action as OpsRequirementTrailWire["action"],
        attempt: Number(t.attempt),
        actorUserId: toPublicId("user", t.actor_user_id),
        reason: t.reason,
        at: new Date(t.at).toISOString(),
      })),
    },
  };
}

export const opsRequirement = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/tenancy/requirements/item" },
  async (req: { itemId: string }): Promise<OpsRequirementDetailWire> =>
    guard(async () => {
      const a = reviewer();
      const d = await loadDetail(itemUuid(req.itemId), true);
      // Logged access to an identity document or number (like the identity review's case read), in
      // the academy's own audit log: the reviewer, the item and the key; nothing of the content.
      const path = await withTenant(await getOrm(), { tenantID: d.tenantId }, rootPathOf);
      await recordAudit(a, d.tenantId, {
        action: "requirement.review_viewed",
        scopePath: path,
        target: { type: "requirement", id: d.wire.item.itemId, label: d.wire.item.key },
      });
      return d.wire;
    }),
);

// --- a decision --------------------------------------------------------------------------------------------------

const isDecision = (d: string): d is ReviewDecision =>
  (REVIEW_DECISIONS as readonly string[]).includes(d);

export const opsDecideRequirement = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/tenancy/requirements/decide" },
  async (req: OpsRequirementDecisionRequest): Promise<OpsRequirementDetailWire> =>
    guard(async () => {
      const a = reviewer();
      if (!isDecision(req.decision))
        throw coded.invalidArgument(
          "tenancy_requirements_unknown_decision",
          "Choose approve, ask again or reject.",
        );
      const decision = req.decision;
      const reason = decisionNeedsReason(decision) ? (req.reason ?? "").trim() : "";
      if (
        decisionNeedsReason(decision) &&
        (reason.length < DECISION_REASON_MIN || reason.length > DECISION_REASON_MAX)
      )
        throw coded.invalidArgument(
          "tenancy_requirements_reason_needed",
          `Say what the academy needs to change (${DECISION_REASON_MIN} to ${DECISION_REASON_MAX} characters): they read it.`,
        );
      const uuid = itemUuid(req.itemId);
      const owner = await withPrivileged((em) =>
        em.execute<{ tenant_id: string }[]>(
          `SELECT tenant_id::text AS tenant_id FROM requirement_items WHERE id = ?::uuid`,
          [uuid],
        ),
      );
      if (!owner[0]) throw coded.notFound("tenancy_requirements_item_not_found", "item not found");
      const tenantId = toPublicId("tenant", owner[0].tenant_id);
      const tenantUuid = owner[0].tenant_id;

      const done = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
        // Locked: two reviewers deciding at once cannot both apply.
        const [row] = await em.execute<ItemDbRow[]>(
          `SELECT ${ITEM_COLUMNS} FROM requirement_items
            WHERE id = ?::uuid AND tenant_id = ?::uuid FOR UPDATE`,
          [uuid, tenantUuid],
        );
        if (!row) throw coded.notFound("tenancy_requirements_item_not_found", "item not found");
        if (!canDecide(row.status as RequirementStatus))
          throw coded.failedPrecondition(
            "tenancy_requirements_not_in_review",
            "This item is not waiting for review (someone may have decided it already). Reload the queue.",
          );
        if (row.submitted_by === fromPublicId("user", a.userID))
          throw coded.permissionDenied(
            "tenancy_requirements_own_submission",
            "You can't decide something you submitted yourself.",
          );
        const status = DECISION_STATUS[decision];
        await em.execute(
          `UPDATE requirement_items
              SET status = ?, decided_by = ?::uuid, decided_at = now(), decision_reason = ?, updated_at = now()
            WHERE id = ?::uuid AND tenant_id = ?::uuid`,
          [status, fromPublicId("user", a.userID), reason || null, uuid, tenantUuid],
        );
        await em.execute(
          `INSERT INTO requirement_reviews (id, tenant_id, item_id, attempt, action, actor_user_id, reason)
           VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?::uuid, ?)`,
          [
            fromPublicId("requirementReview", newPublicId("requirementReview")),
            tenantUuid,
            uuid,
            Number(row.attempt),
            decision,
            fromPublicId("user", a.userID),
            reason || null,
          ],
        );
        // "Verified academy": every verification item the academy's kind needs is approved.
        const tenant = await em.findOneOrFail(TenantRow, { id: tenantId as never });
        const all = await em.execute<{ key: string; status: string }[]>(
          `SELECT key, status FROM requirement_items WHERE tenant_id = ?::uuid`,
          [tenantUuid],
        );
        const states: RequirementItemState[] = all
          .filter((i) => (REQUIREMENT_KEYS as readonly string[]).includes(i.key))
          .map((i) => ({ key: i.key as ReviewKey, status: i.status as RequirementStatus }));
        const verifiedNow = isVerified(
          requirementRows(
            requirementsKindOf(tenant.businessType),
            { cardPayments: tenant.flags?.onlinePayments !== false, foundingOffer: false },
            states,
          ),
        );
        const wasVerified = tenant.verifiedAt != null;
        await em.execute(
          `UPDATE tenants SET verified_at = CASE WHEN ? THEN COALESCE(verified_at, now()) ELSE NULL END
            WHERE id = ?::uuid`,
          [verifiedNow, tenantUuid],
        );
        return {
          from: row.status,
          to: status,
          attempt: Number(row.attempt),
          key: row.key as ReviewKey,
          wasVerified,
          verifiedNow,
          path: await rootPathOf(em),
        };
      });

      const itemId = toPublicId("requirementItem", uuid);
      // The reviewer's words are in the trail row; the audit carries the decision and status words only.
      await recordAudit(a, tenantId, {
        action: "requirement.decided",
        scopePath: done.path,
        target: { type: "requirement", id: itemId, label: done.key },
        changes: [
          { field: "status", before: done.from, after: done.to, class: "public" },
          { field: "decision", after: decision, class: "public" },
          { field: "attempt", after: done.attempt, class: "public" },
          { field: "verified", before: done.wasVerified, after: done.verifiedNow, class: "public" },
        ],
      });
      // The academy's owners and admins are told what was decided (the item's name, never the reason);
      // best effort: the decision has committed, and a notice that fails is logged, never thrown.
      await publishAccountNotice(tenantId, {
        dedupeKey: `requirement:${itemId}:${done.attempt}:${decision}`,
        audience: "admins",
        kind: decision === "approve" ? "requirement_approved" : "requirement_changes",
        requirement: done.key,
      }).catch((e: unknown) =>
        warn("tenancy: requirement notice not published", {
          error: e instanceof Error ? e.constructor.name : "error",
        }),
      );
      // The answer carries no signed links (it may be stored for a replay): the item read signs them.
      return (await loadDetail(uuid, false)).wire;
    }),
);
