import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { requirementRequestedIntents } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { files, iam, notifications, support, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireOperatorStepUp } from "#lib/operator-authority";
import { authAs } from "#lib/synthetic-auth";
import { rootPathOf, seesAll } from "../services/cases.service";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  RequirementDecisionRow,
  RequirementRow,
  type RequirementEntity,
} from "../../../database/entities/entities";
import {
  operatorReason,
  reasonWithoutReference,
} from "../../cases/functions/operator-reason.function";
import { getOrm } from "../../../database/orm";
import {
  academyReason,
  academyStatus,
  academyView,
  askAudit,
  askRecipients,
  AWAITING_REVIEW,
  decisionAudit,
  DECIDED_ACTIONS,
  DEFAULT_REQUESTER,
  DOCUMENT_LINK_TTL_S,
  isRequirementDecision,
  isRequirementKind,
  isRequirementRequester,
  maskReference,
  needsAcademyReason,
  OPEN_STATES,
  openingAudit,
  REQUIREMENT_KINDS,
  revealAudit,
  startOfUtcDay,
  submittedAudit,
  trailBody,
  validReference,
  type AcademyRequirementStatus,
  type RequirementDecision,
  type RequirementKind,
  type RequirementRequester,
  type RequirementState,
} from "../functions/requirement-domain.function";
import { isDocumentKind, isOwedItem, registerRequesterOf } from "./register-domain";
import { afterDecision, applyDecision, submitToRegister, type RegisterItemWire } from "./register";
import { requireReviewOperator, withPrivileged } from "./review.action";

/*
 * The academy requirement register (ACA-2444, board OpsRequirements) — one front door to the one
 * register (ACA-2586, register.ts). These routes keep their wire: the four document kinds, and the rows
 * that are current. A row ACA-2165 listed by key (a trade licence asked by Academorix) is the same row
 * as the Requirements centre's item: it is decided here or in the Ops review queue, never twice, and
 * the centre lists it once, as an item. Sending and deciding are the shared functions in register.ts.
 *
 * Academy side (owner / admin; tenant from AuthData):
 *   GET  /verification/requirements          the academy's requirements and what it sees of each
 *                                            (status, the reason on a rejection or a request to
 *                                            send again, the masked reference)
 *   POST /verification/requirements          send a document (a `requirement_document` upload of
 *                                            the caller's own) for a kind and requester; it joins
 *                                            the open requirement that asked for it again, or opens one
 *
 * Ops side (the same gate as review.ts: Operator Flag, a second factor on this sign-in and the
 * roster capability `verification_review`, else `not_found`):
 *   GET  /verification/review/requirements               waiting for a person, all academies, oldest
 *                                                        first (`escalated`: the senior queue)
 *   GET  /verification/review/requirements/:id           the item, its history and "What the
 *                                                        academy sees" (the read is audited)
 *   POST /verification/review/requirements/:id/open      a signed document link for 5 minutes
 *                                                        (private bucket, `no-store`): step-up
 *                                                        and a typed reason without the
 *                                                        reference; recorded in the academy's
 *                                                        audit log (`record.viewed`: who, the
 *                                                        requirement, its kind, the reason) and
 *                                                        the operator trail, never a file name
 *                                                        or its contents
 *   GET  /verification/review/requirement-openings       "Your openings today" (since 00:00 UTC,
 *                                                        read from the operator trail)
 *   POST /verification/review/requirements/:id/reveal    the full reference, once: step-up and a
 *                                                        typed reason that does not carry the
 *                                                        reference; audited (who, when, why —
 *                                                        never the value)
 *   POST /verification/review/requirements/:id/decision  approve | request_reupload | reject |
 *                                                        escalate: step-up and a typed reason (no
 *                                                        reference in it either); a
 *                                                        rejection or a new-upload request carries
 *                                                        the reason the academy sees (no reference
 *                                                        in it either)
 *   GET  /verification/review/requirement-decisions      the "Decided" view: reviewer decisions
 *                                                        across academies, newest first, ids and
 *                                                        kinds only, with the total
 *   POST /verification/review/academies/:id/requirement-asks
 *                                                        ask an academy for a document (a kind and
 *                                                        requester): step-up and a typed reason;
 *                                                        audited (who, when, why, the kind) and in
 *                                                        the trail; the requirement opens as
 *                                                        `asked`; the academy's owners and admins
 *                                                        get a notice naming the kind only
 *
 * Never a document's bytes or a public URL (the file stays in the private bucket and is signed per
 * opening); a reference is masked to its last 4 everywhere but the reveal, and never reaches an
 * audit record, the trail, a log, analytics or a notification.
 */

const NO_TENANT_FILTER = { filters: { tenant: false } } as const;

function requirementId(id: string): string {
  try {
    fromPublicId("requirement", id);
  } catch {
    throw coded.invalidArgument("verification_not_requirement_id", "not a requirement id");
  }
  return id;
}

const notFound = () =>
  coded.notFound("verification_requirement_not_found", "requirement not found");

function ownerOrAdmin(): AuthData & { tenantID: string } {
  const a = tenantCaller();
  if (!seesAll(a))
    throw coded.permissionDenied(
      "verification_only_owner_or_admin_can_send_requirements",
      "only an owner or admin can see or send the academy's requirements",
    );
  return a;
}

// --- Wire -----------------------------------------------------------------------------------------

/** What the academy sees of one requirement. */
export interface AcademyRequirementWire {
  id: string;
  kind: RequirementKind;
  requester: RequirementRequester;
  /** in_review covers waiting and escalated: escalation is internal. */
  status: AcademyRequirementStatus;
  /** The reviewer's reason for the academy, on `rejected` / `reupload_requested` only. */
  reason: string | null;
  /** Last 4 characters only. */
  referenceMasked: string | null;
  hasDocument: boolean;
  sentAt: string | null;
  decidedAt: string | null;
  createdAt: string;
}

const academyWire = (r: RequirementEntity): AcademyRequirementWire => {
  const view = academyView({
    state: r.state as RequirementState,
    academyReason: r.academyReason ?? null,
  });
  return {
    id: r.id as string,
    kind: r.kind as RequirementKind,
    requester: r.requester as RequirementRequester,
    status: view.status,
    reason: view.reason,
    referenceMasked: maskReference(r.reference),
    hasDocument: r.documentFileId != null,
    sentAt: r.sentAt?.toISOString() ?? null,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
};

/** One row of the Ops queue: ids, kinds, states and times. */
export interface RequirementQueueItem {
  id: string;
  tenantId: string;
  kind: RequirementKind;
  requester: RequirementRequester;
  state: RequirementState;
  /** Last 4 characters only; the full value needs a reveal. */
  referenceMasked: string | null;
  hasDocument: boolean;
  /** The verification case it belongs to, when there is one. */
  caseId: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
  escalated: boolean;
}

const queueItem = (r: RequirementEntity): RequirementQueueItem => ({
  id: r.id as string,
  tenantId: r.tenantId as string,
  kind: r.kind as RequirementKind,
  requester: r.requester as RequirementRequester,
  state: r.state as RequirementState,
  referenceMasked: maskReference(r.reference),
  hasDocument: r.documentFileId != null,
  caseId: (r.caseId as string | null) ?? null,
  sentAt: r.sentAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  escalated: r.escalatedAt != null,
});

export interface RequirementHistoryEntry {
  id: string;
  actorUserId: string;
  actorKind: "reviewer" | "academy";
  /** `ask`: a reviewer asked the academy for it; `submit`: the academy sent a document. */
  action: "ask" | "submit" | RequirementDecision;
  /** Shown to the academy (reject / send again). */
  academyReason: string | null;
  /** The reviewer's typed reason: reviewers only. */
  operatorReason: string | null;
  stateBefore: RequirementState | null;
  stateAfter: RequirementState;
  decidedAt: string;
}

export interface RequirementReviewWire extends RequirementQueueItem {
  /** "What the academy sees": its status and reason, exactly as the academy read answers. */
  academySees: { status: AcademyRequirementStatus; reason: string | null };
  /** Oldest first: every submission and decision. */
  history: RequirementHistoryEntry[];
}

async function loadReview(em: EntityManager, id: string): Promise<RequirementReviewWire> {
  const r = await em.findOne(RequirementRow, { id: id as never }, NO_TENANT_FILTER);
  if (!r || !isDocumentKind(r.kind)) throw notFound();
  const history = await em.find(
    RequirementDecisionRow,
    { requirementId: r.id as never },
    { ...NO_TENANT_FILTER, orderBy: { id: "asc" } },
  );
  return {
    ...queueItem(r),
    academySees: academyView({
      state: r.state as RequirementState,
      academyReason: r.academyReason ?? null,
    }),
    history: history.map((h) => ({
      id: h.id as string,
      actorUserId: h.actorUserId as string,
      actorKind: h.actorKind as "reviewer" | "academy",
      action: h.action as RequirementHistoryEntry["action"],
      academyReason: h.academyReason ?? null,
      operatorReason: h.operatorReason ?? null,
      stateBefore: (h.stateBefore as RequirementState | null) ?? null,
      stateAfter: h.stateAfter as RequirementState,
      decidedAt: h.decidedAt.toISOString(),
    })),
  };
}

// --- Academy side ---------------------------------------------------------------------------------

export const listRequirements = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/verification/requirements" },
  async (): Promise<{ items: AcademyRequirementWire[] }> =>
    guard(async () => {
      const a = ownerOrAdmin();
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(
          RequirementRow,
          { isCurrent: true, kind: { $in: [...REQUIREMENT_KINDS] } },
          { orderBy: { id: "desc" }, limit: 200 },
        ),
      );
      return { items: rows.map(academyWire) };
    }),
);

interface SubmitRequirementRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  kind: string;
  /** Who asked for it; the kind's usual requester when left out. */
  requester?: string;
  /** The caller's own upload (fil_…) made for `requirement_document`. */
  fileId: string;
  /** A reference on the document (licence number …), shown masked afterwards. */
  reference?: string;
  /** The verification case it belongs to (vcs_… of this academy), when there is one. */
  caseId?: string;
}

export const submitRequirement = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/verification/requirements" },
  async (req: SubmitRequirementRequest): Promise<AcademyRequirementWire> =>
    guard(async () => {
      const a = ownerOrAdmin();
      // Sending the academy's documents is an academy-settings write: the owner / admin rule
      // above, and the academy-wide settings permission at the academy's root (ACA-2451).
      requirePermission(a, "settings.tenant.edit", rootPathOf(a.grantedPaths));
      if (!isRequirementKind(req.kind))
        throw coded.invalidArgument("verification_unknown_requirement_kind", "unknown kind");
      const kind = req.kind;
      const requester = req.requester ?? DEFAULT_REQUESTER[kind];
      if (!isRequirementRequester(requester))
        throw coded.invalidArgument(
          "verification_unknown_requirement_requester",
          "unknown requester",
        );
      try {
        fromPublicId("file", req.fileId);
      } catch {
        throw coded.invalidArgument("verification_not_file_id", "not a file id");
      }
      const reference = req.reference == null ? null : validReference(req.reference);
      if (req.reference != null && reference === null)
        throw coded.invalidArgument(
          "verification_reference_is_malformed",
          "the reference must be 1–64 letters, digits, spaces, dots, dashes or slashes",
        );
      if (req.caseId != null) {
        try {
          fromPublicId("verificationCase", req.caseId);
        } catch {
          throw coded.invalidArgument(
            "verification_not_verification_case_id",
            "not a verification case id",
          );
        }
      }
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition(
          "verification_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `requirement:submit:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          if (req.caseId != null) {
            const caseId = req.caseId;
            const known = await withTenant(await getOrm(), a, (em) =>
              em.execute<{ n: number }[]>(
                "SELECT count(*)::int AS n FROM verification_cases WHERE id = ?::uuid",
                [fromPublicId("verificationCase", caseId)],
              ),
            );
            if (!known[0]?.n)
              throw coded.notFound("verification_case_not_found", "verification case not found");
          }
          // One front door for sending, shared with the Requirements centre (register.ts): the
          // requirement waits for a reviewer, or opens (again) for the document.
          const sent = await submitToRegister(a, rootPath, {
            kind,
            requester: registerRequesterOf(kind, requester),
            fileIds: [req.fileId],
            numberLast4: null,
            text: null,
            reference,
            caseId: req.caseId ?? null,
            idempotencyKey: req.idempotencyKey,
          });
          const submitted = submittedAudit(
            { id: sent.item.id, kind, rootPath },
            {
              previousState: sent.previousState,
              attempt: sent.item.attempt,
              fileIds: [req.fileId],
              referenceSet: reference !== null,
            },
          );
          await recordAudit(a, a.tenantID, {
            action: "requirement.submitted",
            scopePath: submitted.scopePath,
            target: submitted.target,
            changes: submitted.changes,
            idempotencyKey: req.idempotencyKey,
          });
          return academyWireOf(sent.item);
        },
      );
    }),
);

/** What the academy sees of a register row of one of the four document kinds. */
function academyWireOf(r: RegisterItemWire): AcademyRequirementWire {
  if (!isDocumentKind(r.kind))
    throw coded.notFound("verification_requirement_not_found", "requirement not found");
  return {
    id: r.id,
    kind: r.kind,
    requester: r.requester,
    status: academyStatus(r.state),
    reason: r.reason,
    referenceMasked: r.referenceMasked,
    hasDocument: r.fileIds.length > 0,
    sentAt: r.submittedAt,
    decidedAt: r.decidedAt,
    createdAt: r.createdAt,
  };
}

// --- Ops side -------------------------------------------------------------------------------------

interface RequirementQueueRequest {
  cursor?: string;
  limit?: number;
  /** Only escalated requirements (the senior reviewers' queue). */
  escalated?: boolean;
}

export const requirementQueue = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/verification/review/requirements",
  },
  async (
    req: RequirementQueueRequest,
  ): Promise<{ items: RequirementQueueItem[]; nextCursor: string | null }> =>
    guard(async () => {
      await requireReviewOperator();
      const limit = Math.min(Math.max(req.limit ?? 50, 1), 100);
      if (req.cursor) requirementId(req.cursor);
      return withPrivileged(async (em) => {
        // UUIDv7 ids sort by creation: id order is "oldest first".
        const rows = await em.find(
          RequirementRow,
          {
            isCurrent: true,
            kind: { $in: [...REQUIREMENT_KINDS] },
            state: req.escalated ? "escalated" : { $in: [...AWAITING_REVIEW] },
            ...(req.cursor ? { id: { $gt: req.cursor as never } } : {}),
          },
          { ...NO_TENANT_FILTER, orderBy: { id: "asc" }, limit: limit + 1 },
        );
        const page = rows.slice(0, limit);
        return {
          items: page.map(queueItem),
          nextCursor: rows.length > limit ? (page[page.length - 1]!.id as string) : null,
        };
      });
    }),
);

export const requirementReview = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/verification/review/requirements/:id",
    sensitive: true,
  },
  async (req: { id: string }): Promise<RequirementReviewWire> =>
    guard(async () => {
      const a = await requireReviewOperator();
      const id = requirementId(req.id);
      const [wire, rootPath] = await withPrivileged(async (em) => {
        const w = await loadReview(em, id);
        const r = await em.findOneOrFail(RequirementRow, { id: id as never }, NO_TENANT_FILTER);
        return [w, r.rootPath] as const;
      });
      await recordAudit(a, wire.tenantId, {
        action: "requirement.review_viewed",
        scopePath: rootPath,
        target: { type: "requirement", id, label: wire.kind },
      });
      return wire;
    }),
);

/** The operator trail action of a document opening ("Your openings today" counts these). */
export const OPENING_ACTION = "requirement.document_opened";

/**
 * The opening's answer carries a signed link (a credential for 5 minutes): no browser, proxy or
 * phone URL cache keeps it (CTO 28 Nov).
 */
export const DOCUMENT_LINK_CACHE_CONTROL = "private, no-cache, no-store, max-age=0";

/** `POST /verification/review/requirements/:id/open`: the link, when it stops, today's count. */
interface OpenedDocument {
  url: string;
  expiresAt: string;
  openingsToday: number;
  /** `Cache-Control` on the answer (`DOCUMENT_LINK_CACHE_CONTROL`), never a body field. */
  cacheControl: Header<"Cache-Control">;
}

async function openingsToday(a: AuthData, now = new Date()) {
  const since = startOfUtcDay(now).toISOString();
  const { count } = await support.operatorActionCount(
    { action: OPENING_ACTION, since },
    { authData: a },
  );
  return { count, since };
}

export const openRequirementDocument = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/verification/review/requirements/:id/open",
    sensitive: true,
  },
  async (req: {
    id: string;
    /**
     * Every write carries one; an opening is never replayed from the idempotency store (that would
     * keep a signed link there): each call is a new opening, signed and recorded.
     */
    idempotencyKey: Header<"Idempotency-Key">;
    /**
     * Why (the live operator reason rule, 10–500 by default); kept in the audit record and the
     * operator trail. A reason that carries the reference is refused
     * (`verification_reason_contains_reference`), as on the reveal.
     */
    reason: string;
  }): Promise<OpenedDocument> =>
    guard(async () => {
      const a = await requireReviewOperator();
      // Opening the whole private document (a criminal-record certificate, a proof of address) is
      // at least as sensitive as revealing its reference: a second factor proved in the last few
      // minutes, asked after the capability and before anything is read or signed (CTO 28 Nov).
      requireOperatorStepUp(a);
      const id = requirementId(req.id);
      const reason = await operatorReason(req.reason);
      const r = await withPrivileged((em) =>
        em.findOne(RequirementRow, { id: id as never }, NO_TENANT_FILTER),
      );
      if (!r || !isDocumentKind(r.kind)) throw notFound();
      if (!r.documentFileId)
        throw coded.failedPrecondition(
          "verification_requirement_has_no_document",
          "this requirement has no document",
        );
      // The reason goes into the audit record and the trail, which never hold the reference: a
      // reason that carries it is refused before anything is signed or recorded (CTO 28 Nov).
      reasonWithoutReference(reason, r.reference);
      const tenantId = r.tenantId as string;
      const fileId = r.documentFileId as string;
      // Signed per opening by files, as the academy that holds the file (its private bucket):
      // the requirement must own the file and the file must be clean.
      const signed = await files.ownedFileUrl(
        { fileId, ownerId: r.fileOwnerId ?? id, purpose: "requirement_document" },
        { authData: authAs({ tenantID: tenantId, name: "Verification" }) },
      );
      const facts = {
        id,
        kind: r.kind as RequirementKind,
        requester: r.requester as RequirementRequester,
        rootPath: r.rootPath,
      };
      // Recorded before the link is handed over: no opening goes unrecorded. The academy's audit
      // log (`record.viewed`: who, the requirement, its kind and the reason; never the URL, a file
      // name or the contents) and the operator trail.
      await recordAudit(a, tenantId, openingAudit(facts, fileId, reason));
      await support.recordOperatorAction(
        { tenantId, action: OPENING_ACTION, body: trailBody(facts, "opened", reason) },
        { authData: a },
      );
      const ttlEnd = Date.now() + DOCUMENT_LINK_TTL_S * 1000;
      const expiresAt = new Date(Math.min(Date.parse(signed.expiresAt) || ttlEnd, ttlEnd));
      const { count } = await openingsToday(a);
      return {
        url: signed.url,
        expiresAt: expiresAt.toISOString(),
        openingsToday: count,
        cacheControl: DOCUMENT_LINK_CACHE_CONTROL,
      };
    }),
);

export const requirementOpenings = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/verification/review/requirement-openings",
  },
  async (): Promise<{ count: number; since: string }> =>
    guard(async () => openingsToday(await requireReviewOperator())),
);

export const revealRequirementReference = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/verification/review/requirements/:id/reveal",
    sensitive: true,
  },
  async (req: {
    id: string;
    /**
     * Every write carries one; a reveal is never replayed from the idempotency store (that would
     * keep the value there): each call is a new reveal, audited.
     */
    idempotencyKey: Header<"Idempotency-Key">;
    /**
     * Why (the live operator reason rule, 10–500 by default); kept in the audit record. A reason
     * that carries the reference is refused (`verification_reason_contains_reference`).
     */
    reason: string;
  }): Promise<{ reference: string }> =>
    guard(async () => {
      const a = await requireReviewOperator();
      // Showing a masked value is a sensitive read: a second factor proved in the last few
      // minutes, asked after the capability and before anything is read.
      requireOperatorStepUp(a);
      const id = requirementId(req.id);
      const reason = await operatorReason(req.reason);
      const r = await withPrivileged((em) =>
        em.findOne(RequirementRow, { id: id as never }, NO_TENANT_FILTER),
      );
      if (!r || !isDocumentKind(r.kind)) throw notFound();
      if (!r.reference)
        throw coded.failedPrecondition(
          "verification_requirement_has_no_reference",
          "this requirement has no reference",
        );
      // The reason is kept in the audit record and the trail, which never hold the value: a reason
      // that carries the reference is refused before anything is written or returned.
      reasonWithoutReference(reason, r.reference);
      const tenantId = r.tenantId as string;
      const facts = {
        id,
        kind: r.kind as RequirementKind,
        requester: r.requester as RequirementRequester,
        rootPath: r.rootPath,
      };
      // Audited before the value leaves: who, when and why — never the value.
      await recordAudit(a, tenantId, revealAudit(facts, reason));
      await support.recordOperatorAction(
        {
          tenantId,
          action: "requirement.reference_revealed",
          body: trailBody(facts, "revealed", reason),
        },
        { authData: a },
      );
      return { reference: r.reference };
    }),
);

interface RequirementDecisionRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  action: string;
  /** The reviewer's typed reason (live operator rule): the audit record and the trail. */
  reason: string;
  /**
   * What the academy reads, 10–500 characters: required to reject or ask for a new upload. Like
   * `reason`, refused when it carries the reference (`verification_reason_contains_reference`).
   */
  academyReason?: string;
}

export const decideRequirementReview = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/verification/review/requirements/:id/decision",
  },
  async (req: RequirementDecisionRequest): Promise<RequirementReviewWire> =>
    guard(async () => {
      const a = await requireReviewOperator();
      requireOperatorStepUp(a);
      const id = requirementId(req.id);
      if (!isRequirementDecision(req.action))
        throw coded.invalidArgument(
          "verification_unknown_requirement_decision",
          "unknown requirement decision",
        );
      const action = req.action;
      const reason = await operatorReason(req.reason);
      const forAcademy = needsAcademyReason(action) ? academyReason(req.academyReason) : null;
      if (needsAcademyReason(action) && forAcademy === null)
        throw coded.invalidArgument(
          "verification_academy_reason_must_be_10_500",
          "the reason the academy sees must be 10–500 characters",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `requirement:decide:${id}:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const target = await withPrivileged((em) =>
            em.findOne(RequirementRow, { id: id as never }, NO_TENANT_FILTER),
          );
          if (!target || !isDocumentKind(target.kind)) throw notFound();
          // The reviewer's reason goes into the decision row, the audit record and the trail, and
          // the academy's reason into the row and the audit record: either is refused before any
          // of them when it carries the requirement's reference.
          reasonWithoutReference(reason, target.reference);
          if (forAcademy !== null) reasonWithoutReference(forAcademy, target.reference);
          const tenantId = target.tenantId as string;
          // Locked, decided, recorded and announced by the shared core (register.ts): the decision, its
          // audit record, the operator trail, and the word to tenancy so the verified badge follows.
          const done = await applyDecision(tenantId, id, a, action, reason, forAcademy);
          await recordAudit(a, tenantId, {
            ...decisionAudit(
              { id, kind: done.kind, rootPath: done.rootPath },
              action,
              done,
              forAcademy,
            ),
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          await afterDecision(a, tenantId, id, action, done, reason, { trail: true });
          return withPrivileged((em) => loadReview(em, id));
        },
      );
    }),
);

interface AskRequirementRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The academy asked (ten_…), in the path. Ops works across academies; the review gate decides. */
  id: string;
  kind: string;
  /** Who needs it; the kind's usual requester when left out. */
  requester?: string;
  /** Why (the live operator reason rule, 10–500 by default); kept in the audit record. */
  reason: string;
}

/**
 * Tell the academy's owners and admins that a document was asked for: the kind only. Best effort:
 * the requirement and its audit record stand whatever happens here; a failure is logged with ids.
 */
async function noticeAsked(tenantId: string, rootPath: string, id: string, kind: RequirementKind) {
  const as = authAs({ tenantID: tenantId, name: "Verification" });
  try {
    const { holders } = await iam.pathHolders({ scopePath: rootPath }, { authData: as });
    const intents = requirementRequestedIntents({
      requirementId: id,
      kind,
      recipientUserIds: askRecipients(holders),
      at: new Date().toISOString(),
    });
    if (intents.length === 0) return;
    await notifications.emitIntents(
      {
        intents: intents.map((i) => ({
          category: i.category,
          kind: i.kind,
          dedupeKey: i.dedupeKey,
          recipientUserId: i.recipientUserId,
          athleteId: null,
          title: i.title,
          body: i.body,
          createdAt: i.createdAt,
          data: i.data as unknown as Record<string, string | number | boolean | null>,
        })),
      },
      { authData: as },
    );
  } catch (e) {
    logError("verification: requirement ask notice not handed off", {
      requirement: id,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

export const askRequirement = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/verification/review/academies/:id/requirement-asks",
  },
  async (req: AskRequirementRequest): Promise<RequirementReviewWire> =>
    guard(async () => {
      const a = await requireReviewOperator();
      // Asking is a write on another academy's register: a second factor proved in the last few
      // minutes, after the capability and before anything is read.
      requireOperatorStepUp(a);
      try {
        fromPublicId("tenant", req.id);
      } catch {
        throw coded.invalidArgument("verification_not_tenant_id", "not an academy id");
      }
      const tenantId = req.id;
      if (!isRequirementKind(req.kind))
        throw coded.invalidArgument("verification_unknown_requirement_kind", "unknown kind");
      const kind = req.kind;
      const requester = req.requester ?? DEFAULT_REQUESTER[kind];
      if (!isRequirementRequester(requester))
        throw coded.invalidArgument(
          "verification_unknown_requirement_requester",
          "unknown requester",
        );
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `requirement:ask:${tenantId}:${kind}:${requester}:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          // The academy's root (its audit scope); an unknown academy answers not_found.
          const root = await tenancy.rootScope({
            authData: authAs({ tenantID: tenantId, name: "Verification" }),
          });
          const id = newPublicId("requirement");
          await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
            // Two reviewers asking at once for the same kind and requester: one waits, then sees
            // the other's open requirement.
            await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [
              `requirement-ask:${tenantId}:${kind}:${requester}`,
            ]);
            const cur = await em.findOne(RequirementRow, { kind, requester, isCurrent: true });
            if (cur && OPEN_STATES.some((s) => s === cur.state))
              throw coded.failedPrecondition(
                "verification_requirement_already_open",
                "this academy already has this requirement open",
              );
            // What the academy owes by key (ACA-2165) is not reopened by asking again once approved: the
            // gate would close under an academy that passed.
            if (cur && isOwedItem(kind, registerRequesterOf(kind, requester)))
              throw coded.failedPrecondition(
                "verification_requirement_already_approved",
                "this requirement was already approved",
              );
            // An earlier, decided row of the same identity stays as history; the new one is current.
            if (cur) {
              cur.isCurrent = false;
              await em.flush();
            }
            const now = new Date();
            em.create(RequirementRow, {
              id: id as never,
              tenantId: tenantId as never,
              rootPath: root.path,
              kind,
              requester,
              state: "asked",
              documentFileId: null,
              reference: null,
              sentBy: null,
              sentAt: null,
              caseId: null,
              academyReason: null,
              createdBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
              decidedAt: null,
              escalatedAt: null,
              isCurrent: true,
              decidedBy: null,
              fileOwnerId: null,
            });
            // The requirement first: its history entry references it (see submitRequirement).
            await em.flush();
            em.create(RequirementDecisionRow, {
              id: newPublicId("requirementDecision") as never,
              tenantId: tenantId as never,
              requirementId: id as never,
              actorUserId: a.userID as never,
              actorKind: "reviewer",
              action: "ask",
              fileId: null,
              academyReason: null,
              operatorReason: reason,
              stateBefore: null,
              stateAfter: "asked",
              decidedAt: now,
            });
            await em.flush();
          });
          const facts = { id, kind, requester, rootPath: root.path };
          await recordAudit(a, tenantId, {
            ...askAudit(facts, reason),
            idempotencyKey: req.idempotencyKey,
          });
          // Committed with its audit record: a trail or notice failure is logged, never thrown
          // back (the reviewer must not ask twice).
          await support
            .recordOperatorAction(
              {
                tenantId,
                action: "requirement.asked",
                body: trailBody(facts, "asked", reason),
                key: "requirement.state",
                before: null,
                after: "asked",
              },
              { authData: a },
            )
            .catch((e: unknown) =>
              logError("verification: requirement ask not in the operator trail", {
                requirement: id,
                operator: a.userID,
                error: e instanceof Error ? e.name : "unknown",
              }),
            );
          await noticeAsked(tenantId, root.path, id, kind);
          return withPrivileged((em) => loadReview(em, id));
        },
      );
    }),
);

/** One reviewer decision in the "Decided" view: ids, kinds and times only (no document). */
export interface DecidedRequirementItem {
  decisionId: string;
  requirementId: string;
  tenantId: string;
  kind: RequirementKind;
  requester: RequirementRequester;
  action: "approve" | "request_reupload" | "reject";
  actorUserId: string;
  decidedAt: string;
}

export const decidedRequirements = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/verification/review/requirement-decisions",
  },
  async (req: {
    cursor?: string;
    limit?: number;
  }): Promise<{ items: DecidedRequirementItem[]; nextCursor: string | null; total: number }> =>
    guard(async () => {
      await requireReviewOperator();
      const limit = Math.min(Math.max(req.limit ?? 50, 1), 100);
      if (req.cursor) {
        try {
          fromPublicId("requirementDecision", req.cursor);
        } catch {
          throw coded.invalidArgument("verification_not_requirement_id", "not a requirement id");
        }
      }
      return withPrivileged(async (em) => {
        // The four document kinds this board shows; a reviewer decision on any of them, across
        // academies, newest first (the history rows stay with the row they were made on).
        const kinds = REQUIREMENT_KINDS.map(() => "?").join(",");
        const actions = DECIDED_ACTIONS.map(() => "?").join(",");
        const params: unknown[] = [...DECIDED_ACTIONS, ...REQUIREMENT_KINDS];
        const rows = await em.execute<
          {
            decision_id: string;
            requirement_id: string;
            tenant_id: string;
            kind: string;
            requester: string;
            action: string;
            actor_user_id: string;
            decided_at: Date;
          }[]
        >(
          `SELECT d.id::text AS decision_id, d.requirement_id::text AS requirement_id,
                  d.tenant_id::text AS tenant_id, r.kind, r.requester, d.action,
                  d.actor_user_id::text AS actor_user_id, d.decided_at
             FROM requirement_decisions d JOIN requirements r ON r.id = d.requirement_id
            WHERE d.action IN (${actions}) AND r.kind IN (${kinds})
              ${req.cursor ? "AND d.id < ?::uuid" : ""}
            ORDER BY d.id DESC LIMIT ?`,
          [
            ...params,
            ...(req.cursor ? [fromPublicId("requirementDecision", req.cursor)] : []),
            limit + 1,
          ],
        );
        const [count] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n
             FROM requirement_decisions d JOIN requirements r ON r.id = d.requirement_id
            WHERE d.action IN (${actions}) AND r.kind IN (${kinds})`,
          params,
        );
        const page = rows.slice(0, limit);
        const last = page[page.length - 1];
        return {
          items: page.flatMap((d) =>
            isDocumentKind(d.kind) && isRequirementRequester(d.requester) && isDecided(d.action)
              ? [
                  {
                    decisionId: toPublicId("requirementDecision", d.decision_id),
                    requirementId: toPublicId("requirement", d.requirement_id),
                    tenantId: toPublicId("tenant", d.tenant_id),
                    kind: d.kind,
                    requester: d.requester,
                    action: d.action,
                    actorUserId: toPublicId("user", d.actor_user_id),
                    decidedAt: new Date(d.decided_at).toISOString(),
                  },
                ]
              : [],
          ),
          nextCursor:
            rows.length > limit && last
              ? toPublicId("requirementDecision", last.decision_id)
              : null,
          total: Number(count?.n ?? 0),
        };
      });
    }),
);

const isDecided = (a: string): a is DecidedRequirementItem["action"] =>
  a === "approve" || a === "request_reupload" || a === "reject";
