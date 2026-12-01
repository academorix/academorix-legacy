import { toPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import {
  REVIEW_DECISIONS,
  decisionNeedsReason,
  isReviewKey,
  maskedLast4,
  requirementsKindOf,
  type RequirementStatus,
  type RequirementsKind,
  type ReviewDecision,
  type ReviewKey,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { verification } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { getOrm } from "../../../database/orm";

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
 * ACA-2586: the items are rows of the ONE requirements register (the verification service,
 * `register.ts`), which does the queue, the read, the decision, its audit record and the word back to this
 * service (`requirements-sync.ts`: the verified badge and the academy's notice). What is left here is what
 * only this service knows: the academy's name, its kind and whether it is verified. The wire is unchanged;
 * an item's id is now the register row's (`vrq_…`).
 */

/** The reviewer: an operator, never a member acting for someone (the Support Service has gated them already). */
function reviewer(): AuthData {
  const a = caller();
  if (a.operator !== true || a.actingFor)
    throw coded.notFound("tenancy_requirements_item_not_found", "not found");
  return a;
}

/** Reads of the academies' names and kinds across academies (the tenants table is the platform's own). */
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

const DECISION_REASON_MIN = 3;
const DECISION_REASON_MAX = 500;
/** Academies a name search can name at once (the queue's own page limit applies after). */
const SEARCH_ACADEMIES_MAX = 500;

interface AcademyDbRow {
  id: string;
  name: string;
  business_type: string;
  verified_at: Date | null;
}

/** The academies' names, kinds and verified flags, by public id. */
async function academiesOf(tenantIds: readonly string[]): Promise<Map<string, AcademyDbRow>> {
  const uuids = [...new Set(tenantIds)].flatMap((t) => tryFromPublicId("tenant", t) ?? []);
  if (uuids.length === 0) return new Map();
  const rows = await withPrivileged((em) =>
    em.execute<AcademyDbRow[]>(
      `SELECT id::text AS id, name, business_type, verified_at FROM tenants WHERE id = ANY(?::uuid[])`,
      [`{${uuids.join(",")}}`],
    ),
  );
  return new Map(rows.map((r) => [toPublicId("tenant", r.id), r] as const));
}

interface RegisterRowIn {
  itemId: string;
  tenantId: string;
  key: ReviewKey;
  status: RequirementStatus;
  attempt: number;
  submittedAt: string | null;
  decidedAt: string | null;
}

function rowWire(r: RegisterRowIn, academy: AcademyDbRow | undefined): OpsRequirementRowWire {
  return {
    itemId: r.itemId,
    tenantId: r.tenantId,
    academyName: academy?.name ?? "",
    kind: requirementsKindOf(academy?.business_type),
    key: r.key,
    status: r.status,
    attempt: r.attempt,
    submittedAt: r.submittedAt,
    decidedAt: r.decidedAt,
  };
}

// --- the queue -----------------------------------------------------------------------------------------------

export const opsRequirementsQueue = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/tenancy/requirements/queue" },
  async (
    req: OpsRequirementQueueRequest,
  ): Promise<{ items: OpsRequirementRowWire[]; nextCursor: string | null }> =>
    guard(async () => {
      reviewer();
      if (req.key !== undefined && !isReviewKey(req.key))
        throw coded.invalidArgument("tenancy_requirements_unknown_key", "unknown requirement");
      // A name search becomes the academies' ids: the register knows no names.
      const search = (req.search ?? "").trim().slice(0, 80);
      let tenantIds: string[] | undefined;
      if (search) {
        const found = await withPrivileged((em) =>
          em.execute<{ id: string }[]>(
            `SELECT id::text AS id FROM tenants WHERE name ILIKE ? ORDER BY name LIMIT ?`,
            [`%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, SEARCH_ACADEMIES_MAX],
          ),
        );
        if (found.length === 0) return { items: [], nextCursor: null };
        tenantIds = found.map((f) => toPublicId("tenant", f.id));
      }
      const page = await verification.opsRegisterQueue({
        ...(req.status ? { status: req.status } : {}),
        ...(req.key ? { key: req.key } : {}),
        ...(tenantIds ? { tenantIds } : {}),
        ...(req.cursor ? { cursor: req.cursor } : {}),
        ...(req.limit ? { limit: req.limit } : {}),
      });
      const academies = await academiesOf(page.items.map((i) => i.tenantId));
      return {
        items: page.items.map((i) => rowWire(i, academies.get(i.tenantId))),
        nextCursor: page.nextCursor,
      };
    }),
);

// --- one item ------------------------------------------------------------------------------------------------

async function detailWire(
  d: Awaited<ReturnType<typeof verification.opsRegisterItem>>,
): Promise<OpsRequirementDetailWire> {
  const academy = (await academiesOf([d.row.tenantId])).get(d.row.tenantId);
  const row = rowWire(d.row, academy);
  return {
    item: {
      ...row,
      maskedNumber: d.numberLast4 ? maskedLast4(d.numberLast4) : null,
      text: d.text,
      reason: d.reason,
    },
    academy: {
      id: d.row.tenantId,
      name: academy?.name ?? "",
      kind: row.kind,
      verified: academy?.verified_at != null,
    },
    documents: d.documents,
    trail: d.trail,
  };
}

export const opsRequirement = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/tenancy/requirements/item" },
  async (req: { itemId: string }): Promise<OpsRequirementDetailWire> =>
    guard(async () => {
      reviewer();
      // The register signs the document links and audits the read in the academy's own audit log (the
      // reviewer, the item and the key; nothing of the content).
      return detailWire(await verification.opsRegisterItem({ itemId: req.itemId }));
    }),
);

// --- a decision --------------------------------------------------------------------------------------------------

const isDecision = (d: string): d is ReviewDecision =>
  (REVIEW_DECISIONS as readonly string[]).includes(d);

export const opsDecideRequirement = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/tenancy/requirements/decide" },
  async (req: OpsRequirementDecisionRequest): Promise<OpsRequirementDetailWire> =>
    guard(async () => {
      reviewer();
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
      // The register decides under the row's lock, writes its history and the academy's audit record, and
      // tells this service (`requirementsChanged`) so the verified badge and the academy's notice follow.
      // The answer carries no signed links (it may be stored for a replay): the item read signs them.
      return detailWire(
        await verification.opsRegisterDecide({
          itemId: req.itemId,
          decision,
          ...(reason ? { reason } : {}),
        }),
      );
    }),
);
