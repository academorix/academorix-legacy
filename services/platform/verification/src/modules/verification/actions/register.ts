import {
  fromPublicId,
  newPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
  pgArrayLiteral,
} from "@academorix/db";
import {
  REVIEW_KEYS,
  submissionProblem,
  type RequirementStatus,
  type ReviewKey,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { error as logError, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files, support, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { requirePermission, tenantCaller, caller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { alertOnLastAttempt } from "../../../../../service-kit/account-erased-retry";
import { authAs } from "../../../../../service-kit/synthetic-auth";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { recordAudit, recordSystemAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { rootPathOf } from "../services/cases.service";
import { getOrm } from "../../../database/orm";
import {
  decideRequirement,
  isRequirementDecision,
  maskReference,
  needsAcademyReason,
  OPEN_FOR_UPLOAD,
  AWAITING_REVIEW,
  decisionAudit,
  trailBody,
  validReference,
  type RequirementDecision,
  type RequirementRequester,
  type RequirementState,
} from "../functions/requirement-domain.function";
import { reasonWithoutReference } from "../../cases/functions/operator-reason.function";
import {
  isOwedItem,
  isRegisterKind,
  isReviewKind,
  isSystemKind,
  keepsFullReference,
  migratedRowWins,
  planAdoption,
  registerRequesterOf,
  registerStatusOf,
  REGISTER_DEFAULT_REQUESTER,
  type LegacyItem,
  type RegisterKind,
} from "./register-domain";
import { syncBusinessRequirement } from "./register-kyb";

/*
 * The one requirements register (ACA-2586): the service side of `requirements`, which now holds what
 * three registers held (register-domain.ts). The tenancy service (the Requirements centre, the go-live
 * gate, the academy's submissions, the Ops review queue of ACA-2165) and the ACA-2444 routes
 * (requirements.ts) both go through the functions here, so a rule is written once.
 *
 * Internal endpoints (not exposed; tenancy and the register's own routes call them as the caller):
 *   GET  /internal/verification/register                       the academy's current rows
 *   POST /internal/verification/register/submit                an academy member sends a requirement
 *   GET  /internal/verification/register/:kind/documents/:fileId   a signed link to one document (5 min)
 *   POST /internal/ops/verification/register/queue             Ops: rows by status across academies
 *   POST /internal/ops/verification/register/item              Ops: one row, its trail, signed links
 *   POST /internal/ops/verification/register/decide            Ops: approve | ask_again | reject
 *   POST /internal/verification/register/adopt                 tenancy hands over its ACA-2165 items
 *   GET  /internal/ops/verification/register/ledger            counts for the before / after check
 *
 * Tenant, scope and user come from AuthData. A document is a private `requirement_document` file
 * (platform/files), filed under `file_owner_id` (a migrated row keeps the id its documents were filed
 * under), opened only through a signed link. An identity number is kept as its last four characters; a
 * licence number only as a masked reference with an audited reveal. The audit records ids, kinds, states
 * and counts: never a document, a number or a reviewer's free text.
 */

export const REQUIREMENT_DOCUMENT_PURPOSE = "requirement_document";
/** Most documents one requirement holds (also the table's CHECK). */
export const MAX_REGISTER_FILES = 5;

// --- rows ---------------------------------------------------------------------------------------------------

export interface RegisterDbRow {
  id: string;
  tenant_id: string;
  root_path: string;
  kind: string;
  requester: string;
  state: string;
  file_ids: string[] | null;
  reference: string | null;
  number_last4: string | null;
  text: string | null;
  sent_by: string | null;
  sent_at: Date | null;
  case_id: string | null;
  academy_reason: string | null;
  decided_by: string | null;
  decided_at: Date | null;
  escalated_at: Date | null;
  attempt: number;
  file_owner_id: string | null;
  created_at: Date;
  updated_at: Date;
  is_current: boolean;
}

/** The columns of `requirements` as `RegisterDbRow` reads them (uuids as text). */
export const REGISTER_COLUMNS = `id::text AS id, tenant_id::text AS tenant_id, root_path, kind, requester, state,
  file_ids::text[] AS file_ids, reference, number_last4, text, sent_by::text AS sent_by, sent_at,
  case_id::text AS case_id, academy_reason, decided_by::text AS decided_by, decided_at, escalated_at,
  attempt, file_owner_id, created_at, updated_at, is_current`;

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

/** What the academy and the other services read of one register row: ids, words, counts, last four. */
export interface RegisterItemWire {
  /** `vrq_…` */
  id: string;
  kind: RegisterKind;
  requester: RequirementRequester;
  state: RequirementState;
  /** The Requirements centre's word for the state (asked → todo, submitted / escalated → in_review). */
  status: RequirementStatus;
  /** The reviewer's words while the row is rejected or waits for a new upload; null otherwise. */
  reason: string | null;
  /** `fil_…` of the latest submission's documents. */
  fileIds: string[];
  /** Identity kinds: the last four characters of the number. */
  numberLast4: string | null;
  /** A licence number etc., masked (last 4). */
  referenceMasked: string | null;
  /** The SMS sender name or the signatory's name, as typed. */
  text: string | null;
  attempt: number;
  /** The verification case it belongs to (`business_verification`), when there is one. */
  caseId: string | null;
  createdAt: string;
  submittedAt: string | null;
  decidedAt: string | null;
}

function stateOf(v: string): RequirementState | null {
  switch (v) {
    case "asked":
    case "submitted":
    case "reupload_requested":
    case "approved":
    case "rejected":
    case "escalated":
      return v;
    default:
      return null;
  }
}

function requesterOf(v: string): RequirementRequester | null {
  switch (v) {
    case "stripe":
    case "telecom_regulator":
    case "safety":
    case "academorix":
      return v;
    default:
      return null;
  }
}

/** A row as the wire, or null for a row with a word the CHECKs do not allow (reported, never shown as something else). */
export function toRegisterItem(r: RegisterDbRow): RegisterItemWire | null {
  const state = stateOf(r.state);
  const requester = requesterOf(r.requester);
  if (!isRegisterKind(r.kind) || !state || !requester) {
    warn("verification: a requirement has an unknown word", { id: r.id });
    return null;
  }
  const status = registerStatusOf(state);
  return {
    id: toPublicId("requirement", r.id),
    kind: r.kind,
    requester,
    state,
    status,
    reason: status === "rejected" || status === "changes_requested" ? r.academy_reason : null,
    fileIds: (r.file_ids ?? []).map((u) => toPublicId("file", u)),
    numberLast4: r.number_last4,
    referenceMasked: maskReference(r.reference),
    text: r.text,
    attempt: Number(r.attempt),
    caseId: r.case_id ? toPublicId("verificationCase", r.case_id) : null,
    createdAt: new Date(r.created_at).toISOString(),
    submittedAt: iso(r.sent_at),
    decidedAt: iso(r.decided_at),
  };
}

/** The id platform/files knows a row's documents under. */
export const fileOwnerOf = (r: Pick<RegisterDbRow, "id" | "file_owner_id">): string =>
  r.file_owner_id ?? toPublicId("requirement", r.id);

/** A Postgres uuid[] literal of public file ids. */
export const fileUuids = (ids: readonly string[]): string =>
  pgArrayLiteral(ids.map((id) => fromPublicId("file", id)));

async function currentRow(
  em: EntityManager,
  tenantUuid: string,
  kind: RegisterKind,
  requester: RequirementRequester,
): Promise<RegisterDbRow | null> {
  const [row] = await em.execute<RegisterDbRow[]>(
    `SELECT ${REGISTER_COLUMNS} FROM requirements
      WHERE tenant_id = ?::uuid AND kind = ? AND requester = ? AND is_current`,
    [tenantUuid, kind, requester],
  );
  return row ?? null;
}

async function rowById(
  em: EntityManager,
  tenantUuid: string,
  id: string,
): Promise<RegisterDbRow | null> {
  const [row] = await em.execute<RegisterDbRow[]>(
    `SELECT ${REGISTER_COLUMNS} FROM requirements WHERE tenant_id = ?::uuid AND id = ?::uuid`,
    [tenantUuid, id],
  );
  return row ?? null;
}

// --- the academy's rows ---------------------------------------------------------------------------------------

/**
 * The academy's current rows (one per kind and requester), oldest first. The KYB row is brought up to
 * date from its case first (a write only when it differs), so what a gate reads is never older than the case.
 */
export async function registerItemsOf(
  a: AuthData & { tenantID: string },
): Promise<RegisterItemWire[]> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const rows = await withTenant(await getOrm(), a, async (em) => {
    await syncBusinessRequirement(em, a.tenantID);
    return em.execute<RegisterDbRow[]>(
      `SELECT ${REGISTER_COLUMNS} FROM requirements
        WHERE tenant_id = ?::uuid AND is_current ORDER BY created_at, id`,
      [tenantUuid],
    );
  });
  return rows.map(toRegisterItem).filter((r): r is RegisterItemWire => r !== null);
}

/** `GET /internal/verification/register` — the caller's academy's current rows. */
export const registerItems = api(
  { expose: false, auth: true, method: "GET", path: "/internal/verification/register" },
  async (): Promise<{ items: RegisterItemWire[] }> =>
    guard(async () => ({ items: await registerItemsOf(tenantCaller()) })),
);

// --- sending -------------------------------------------------------------------------------------------------

/**
 * What a send did, for the caller's audit record (the exposed route that took the request records it, so
 * the audit stays where the write is visible): the row, the state it was in, and how many documents it holds.
 */
export interface RegisterSubmitted {
  item: RegisterItemWire;
  /** The state the row was in before (null: a new row). */
  previousState: RequirementState | null;
  documents: number;
}

export interface RegisterSubmission {
  kind: RegisterKind;
  requester: RequirementRequester;
  fileIds: string[];
  numberLast4: string | null;
  text: string | null;
  reference: string | null;
  caseId: string | null;
  idempotencyKey: string;
}

const inReview = () =>
  coded.failedPrecondition(
    "verification_requirement_already_in_review",
    "this requirement is already waiting for review",
  );

const alreadyApproved = () =>
  coded.failedPrecondition(
    "verification_requirement_already_approved",
    "this requirement was already approved",
  );

/**
 * Send a requirement: the documents (the caller's own clean `requirement_document` uploads) join the
 * row, which moves to `submitted` and records the submission in its history. A row waiting for a
 * reviewer refuses; an approved one refuses when it is something the academy owes (a requirement of
 * ACA-2165) and otherwise opens a new current row (the earlier one stays as history). The caller's
 * authority is checked by the caller of this function.
 */
export async function submitToRegister(
  a: AuthData & { tenantID: string },
  rootPath: string,
  input: RegisterSubmission,
): Promise<RegisterSubmitted> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const { kind, requester } = input;
  const before = await withTenant(orm, a, (em) => currentRow(em, tenantUuid, kind, requester));
  if (before && AWAITING_REVIEW.includes(stateOfOrThrow(before.state))) throw inReview();
  if (before?.state === "approved" && isOwedItem(kind, requester)) throw alreadyApproved();
  const reuse = before && OPEN_FOR_UPLOAD.includes(stateOfOrThrow(before.state)) ? before : null;
  const id = reuse ? toPublicId("requirement", reuse.id) : newPublicId("requirement");
  const ownerId = reuse ? fileOwnerOf(reuse) : id;
  const held = (reuse?.file_ids ?? []).map((u) => toPublicId("file", u));
  const fresh = input.fileIds.filter((f) => !held.includes(f));
  // The documents join the row as the caller: only their own uploads, made for this purpose and not
  // still uploading or quarantined (platform/files refuses anything else).
  if (fresh.length)
    await files.attachFiles({
      fileIds: fresh,
      ownerId,
      readers: [],
      purposes: [REQUIREMENT_DOCUMENT_PURPOSE],
    });
  const now = new Date();
  const done = await withTenant(orm, a, async (em) => {
    // Two submissions at once (or a submission and a decision): one waits, then sees the other's result.
    await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [
      `register:${a.tenantID}:${kind}:${requester}`,
    ]);
    const cur = await currentRow(em, tenantUuid, kind, requester);
    if (cur?.id !== before?.id || cur?.state !== before?.state)
      throw coded.aborted(
        "verification_requirement_changed",
        "this requirement changed while you were sending it; reload and try again",
      );
    const uuid = fromPublicId("requirement", id);
    const attempt = (reuse?.attempt ?? 0) + 1;
    const first = input.fileIds[0] ?? null;
    if (reuse) {
      await em.execute(
        `UPDATE requirements
            SET state = 'submitted', file_ids = ?::uuid[], document_file_id = ?::uuid, number_last4 = ?,
                text = ?, reference = COALESCE(?, reference), case_id = COALESCE(?::uuid, case_id),
                sent_by = ?::uuid, sent_at = ?, academy_reason = NULL, decided_at = NULL,
                decided_by = NULL, escalated_at = NULL, attempt = ?, updated_at = ?
          WHERE id = ?::uuid AND tenant_id = ?::uuid`,
        [
          fileUuids(input.fileIds),
          first ? fromPublicId("file", first) : null,
          input.numberLast4,
          input.text,
          input.reference,
          input.caseId ? fromPublicId("verificationCase", input.caseId) : null,
          fromPublicId("user", a.userID),
          now,
          attempt,
          now,
          uuid,
          tenantUuid,
        ],
      );
    } else {
      if (cur)
        await em.execute(`UPDATE requirements SET is_current = false WHERE id = ?::uuid`, [cur.id]);
      await em.execute(
        `INSERT INTO requirements
           (id, tenant_id, root_path, kind, requester, state, document_file_id, reference, sent_by, sent_at,
            case_id, academy_reason, created_by, created_at, updated_at, decided_at, escalated_at,
            file_ids, number_last4, text, attempt, file_owner_id, is_current)
         VALUES (?::uuid, ?::uuid, ?, ?, ?, 'submitted', ?::uuid, ?, ?::uuid, ?, ?::uuid, NULL, ?::uuid,
                 ?, ?, NULL, NULL, ?::uuid[], ?, ?, ?, ?, true)`,
        [
          uuid,
          tenantUuid,
          rootPath,
          kind,
          requester,
          first ? fromPublicId("file", first) : null,
          input.reference,
          fromPublicId("user", a.userID),
          now,
          input.caseId ? fromPublicId("verificationCase", input.caseId) : null,
          fromPublicId("user", a.userID),
          now,
          now,
          fileUuids(input.fileIds),
          input.numberLast4,
          input.text,
          attempt,
          ownerId,
        ],
      );
    }
    await em.execute(
      `INSERT INTO requirement_decisions
         (id, tenant_id, requirement_id, actor_user_id, actor_kind, action, file_id, academy_reason,
          operator_reason, state_before, state_after, decided_at, attempt)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'academy', 'submit', ?::uuid, NULL, NULL, ?, 'submitted', ?, ?)`,
      [
        fromPublicId("requirementDecision", newPublicId("requirementDecision")),
        tenantUuid,
        uuid,
        fromPublicId("user", a.userID),
        first ? fromPublicId("file", first) : null,
        reuse ? reuse.state : null,
        now,
        attempt,
      ],
    );
    const row = await rowById(em, tenantUuid, uuid);
    return { row, attempt };
  });
  const wire = done.row ? toRegisterItem(done.row) : null;
  if (!wire) throw coded.notFound("verification_requirement_not_found", "requirement not found");

  // A resubmission may drop documents: they leave the bucket (best effort; an unlisted file is harmless).
  const dropped = held.filter((f) => !input.fileIds.includes(f));
  if (dropped.length)
    await files
      .removeOwnedFiles({ ownerId, purpose: REQUIREMENT_DOCUMENT_PURPOSE, fileIds: dropped })
      .catch((e: unknown) =>
        warn("verification: replaced requirement documents not removed", {
          requirement: id,
          error: e instanceof Error ? e.constructor.name : "error",
        }),
      );

  return {
    item: wire,
    previousState: reuse ? stateOfOrThrow(reuse.state) : null,
    documents: input.fileIds.length,
  };
}

function stateOfOrThrow(v: string): RequirementState {
  const s = stateOf(v);
  if (!s)
    throw coded.failedPrecondition(
      "verification_unknown_requirement_state",
      "unknown requirement state",
    );
  return s;
}

interface RegisterSubmitRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Any kind but `business_verification` (that row follows its case). */
  kind: string;
  /** Who asked; the kind's usual requester when left out. */
  requester?: string;
  /** `fil_…`: the caller's own `requirement_document` uploads, at most five. */
  fileIds?: string[];
  /** Identity kinds: the last four characters of the document's number; never the whole number. */
  numberLast4?: string;
  /** The SMS sender name, or the authorised signatory's name. */
  text?: string;
  /** A licence number etc., shown masked afterwards. */
  reference?: string;
  /** The verification case it belongs to (vcs_…), when there is one. */
  caseId?: string;
}

/**
 * `POST /internal/verification/register/submit` — an academy member sends a requirement (tenancy's
 * `/tenancy/requirements/:key/submit` is the front door; the caller's authority is checked there and again
 * here: `settings.tenant.edit` at the academy's root).
 */
export const registerSubmit = api(
  { expose: false, auth: true, method: "POST", path: "/internal/verification/register/submit" },
  async (req: RegisterSubmitRequest): Promise<RegisterSubmitted> =>
    guard(async () => {
      const a = tenantCaller();
      const rootPath = rootPathOf(a.grantedPaths);
      requirePermission(a, "settings.tenant.edit", rootPath);
      if (a.actingFor)
        throw coded.permissionDenied(
          "verification_requirement_not_in_support_session",
          "requirements can only be sent by the academy's own members, not in a support session",
        );
      if (!isRegisterKind(req.kind) || isSystemKind(req.kind))
        throw coded.invalidArgument("verification_unknown_requirement_kind", "unknown kind");
      const kind = req.kind;
      const requester = registerRequesterOf(kind, req.requester);
      // The SMS sender name is text only: it takes no documents (any sent are dropped), every other kind needs some.
      const wantsFiles = kind !== "sms_sender_name";
      const fileIds = wantsFiles ? [...new Set(req.fileIds ?? [])] : [];
      if (wantsFiles && (fileIds.length === 0 || fileIds.length > MAX_REGISTER_FILES))
        throw coded.invalidArgument(
          "verification_requirement_needs_documents",
          `send between 1 and ${MAX_REGISTER_FILES} documents`,
        );
      for (const f of fileIds)
        if (!tryFromPublicId("file", f))
          throw coded.invalidArgument("verification_not_file_id", "not a file id");
      const reference = req.reference == null ? null : validReference(req.reference);
      if (req.reference != null && (reference === null || !keepsFullReference(kind)))
        throw coded.invalidArgument(
          "verification_reference_is_malformed",
          "the reference must be 1–64 letters, digits, spaces, dots, dashes or slashes",
        );
      const numberLast4 = (req.numberLast4 ?? "").trim() || null;
      const text = (req.text ?? "").trim() || null;
      if (isReviewKind(kind)) {
        const problem = submissionProblem(kind, {
          fileIds: kind === "sms_sender_name" ? undefined : fileIds,
          numberLast4: numberLast4 ?? undefined,
          text: text ?? undefined,
        });
        if (problem)
          throw coded.invalidArgument("verification_requirement_submission_invalid", problem);
      }
      if (req.caseId != null && !tryFromPublicId("verificationCase", req.caseId))
        throw coded.invalidArgument(
          "verification_not_verification_case_id",
          "not a verification case id",
        );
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
          op: `register:submit:${kind}:${requester}`,
          key: req.idempotencyKey,
        },
        () =>
          submitToRegister(a, rootPath, {
            kind,
            requester,
            fileIds,
            numberLast4:
              kind === "owner_identity" || kind === "coach_identity" ? numberLast4 : null,
            text: kind === "signatory_authority" || kind === "sms_sender_name" ? text : null,
            reference,
            caseId: req.caseId ?? null,
            idempotencyKey: req.idempotencyKey,
          }),
      );
    }),
);

// --- documents -------------------------------------------------------------------------------------------------

/**
 * `GET /internal/verification/register/:kind/documents/:fileId` — a signed link (5 minutes) to a document
 * the academy sent, for the academy's own owners and admins (tenancy's `requirementDocumentUrl` is the
 * front door). The row must list the file; platform/files signs only a file the row owns. Each open is audited.
 */
export const registerDocumentUrl = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/verification/register/:kind/documents/:fileId",
    sensitive: true,
  },
  async (req: { kind: string; fileId: string }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const kind = req.kind;
      if (!isRegisterKind(kind) || isSystemKind(kind))
        throw coded.invalidArgument("verification_unknown_requirement_kind", "unknown kind");
      const fileUuid = tryFromPublicId("file", req.fileId);
      if (!fileUuid) throw coded.notFound("verification_document_not_found", "document not found");
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const row = await withTenant(await getOrm(), a, async (em) => {
        const [r] = await em.execute<RegisterDbRow[]>(
          `SELECT ${REGISTER_COLUMNS} FROM requirements
            WHERE tenant_id = ?::uuid AND kind = ? AND requester = ? AND is_current
              AND ?::uuid = ANY(file_ids)`,
          [tenantUuid, kind, REGISTER_DEFAULT_REQUESTER[kind], fileUuid],
        );
        return r ?? null;
      });
      if (!row) throw coded.notFound("verification_document_not_found", "document not found");
      const signed = await files.ownedFileUrl({
        fileId: req.fileId,
        ownerId: fileOwnerOf(row),
        purpose: REQUIREMENT_DOCUMENT_PURPOSE,
      });
      await recordAudit(a, a.tenantID, {
        action: "requirement.document_viewed",
        scopePath: row.root_path,
        target: { type: "requirement", id: toPublicId("requirement", row.id), label: kind },
      });
      return signed;
    }),
);

// --- decisions ---------------------------------------------------------------------------------------------------

/**
 * Apply a reviewer's decision to a row, in its own academy, under its lock. Returns what changed for the
 * audit record and the notices. The reviewer's words go into the history row (and the academy's reason onto
 * the row); a reviewer cannot decide what they sent themselves.
 */
export async function applyDecision(
  tenantId: string,
  id: string,
  actor: AuthData,
  action: RequirementDecision,
  reason: string,
  forAcademy: string | null,
): Promise<{
  from: RequirementState;
  to: RequirementState;
  rootPath: string;
  kind: RegisterKind;
  requester: RequirementRequester;
  attempt: number;
}> {
  const tenantUuid = fromPublicId("tenant", tenantId);
  const uuid = fromPublicId("requirement", id);
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    // Locked: two reviewers deciding at once cannot both apply.
    const [r] = await em.execute<RegisterDbRow[]>(
      `SELECT ${REGISTER_COLUMNS} FROM requirements
        WHERE id = ?::uuid AND tenant_id = ?::uuid FOR UPDATE`,
      [uuid, tenantUuid],
    );
    if (!r || !isRegisterKind(r.kind) || isSystemKind(r.kind))
      throw coded.notFound("verification_requirement_not_found", "requirement not found");
    if (r.sent_by === fromPublicId("user", actor.userID))
      throw coded.permissionDenied(
        "verification_reviewer_cannot_decide_own_requirement",
        "a reviewer cannot decide a requirement they sent",
      );
    const from = stateOfOrThrow(r.state);
    const to = decideRequirement(from, action);
    if (!to)
      throw coded.failedPrecondition(
        "verification_requirement_not_awaiting_review",
        "this requirement is not waiting for this decision",
      );
    const requester = requesterOf(r.requester);
    if (!requester)
      throw coded.failedPrecondition(
        "verification_unknown_requirement_state",
        "unknown requirement requester",
      );
    const now = new Date();
    await em.execute(
      `INSERT INTO requirement_decisions
         (id, tenant_id, requirement_id, actor_user_id, actor_kind, action, file_id, academy_reason,
          operator_reason, state_before, state_after, decided_at, attempt)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'reviewer', ?, ?::uuid, ?, ?, ?, ?, ?, ?)`,
      [
        fromPublicId("requirementDecision", newPublicId("requirementDecision")),
        tenantUuid,
        uuid,
        fromPublicId("user", actor.userID),
        action,
        (r.file_ids ?? [])[0] ?? null,
        forAcademy,
        reason,
        from,
        to,
        now,
        Number(r.attempt),
      ],
    );
    if (action === "escalate")
      await em.execute(
        `UPDATE requirements SET state = ?, escalated_at = ?, updated_at = ? WHERE id = ?::uuid`,
        [to, now, now, uuid],
      );
    else
      await em.execute(
        `UPDATE requirements
            SET state = ?, decided_at = ?, academy_reason = ?, decided_by = ?::uuid, updated_at = ?
          WHERE id = ?::uuid`,
        [to, now, forAcademy, fromPublicId("user", actor.userID), now, uuid],
      );
    return { from, to, rootPath: r.root_path, kind: r.kind, requester, attempt: Number(r.attempt) };
  });
}

/**
 * After a decision committed: the operator trail (the 2444 route only; the support service writes the 2165
 * one) and the word to tenancy that the register changed (the verified badge and the academy's notice).
 * Each is best effort: the decision stands. The academy's audit record (`decisionAudit`) is written by
 * the route that took the decision, so the audit stays where the write is visible.
 */
export async function afterDecision(
  actor: AuthData,
  tenantId: string,
  id: string,
  action: RequirementDecision,
  done: Awaited<ReturnType<typeof applyDecision>>,
  reason: string,
  opts: { trail: boolean },
): Promise<void> {
  if (opts.trail)
    await support
      .recordOperatorAction(
        {
          tenantId,
          action: `requirement.review_${action}`,
          body: trailBody({ id, kind: done.kind }, action, reason),
          key: "requirement.state",
          before: done.from,
          after: done.to,
        },
        { authData: actor },
      )
      .catch((e: unknown) =>
        logError("verification: requirement decision not in the operator trail", {
          requirement: id,
          operator: actor.userID,
          error: e instanceof Error ? e.name : "unknown",
        }),
      );
  if (isReviewKind(done.kind) && isOwedItem(done.kind, done.requester))
    await tenancy
      .requirementsChanged(
        { key: done.kind, decision: action, itemId: id, attempt: done.attempt },
        { authData: authAs({ tenantID: tenantId, name: "Requirements" }) },
      )
      .catch((e: unknown) =>
        logError("verification: tenancy not told that a requirement was decided", {
          requirement: id,
          error: e instanceof Error ? e.name : "unknown",
        }),
      );
}

// --- Ops: the ACA-2165 review queue ---------------------------------------------------------------------------

/** The operator the support service already gated (Operator Flag, second factor, roster); never a member acting for someone. */
function opsCaller(): AuthData {
  const a = caller();
  if (a.operator !== true || a.actingFor)
    throw coded.notFound("verification_requirement_not_found", "not found");
  return a;
}

async function withPrivileged<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return fn(em);
  });
}

export interface OpsRegisterRowWire {
  /** `vrq_…` */
  itemId: string;
  tenantId: string;
  key: ReviewKey;
  status: RequirementStatus;
  attempt: number;
  submittedAt: string | null;
  decidedAt: string | null;
}

export interface OpsRegisterTrailWire {
  action: "submitted" | "approve" | "ask_again" | "reject";
  attempt: number;
  actorUserId: string;
  reason: string | null;
  at: string;
}

export interface OpsRegisterDocumentWire {
  fileId: string;
  /** A signed link, 5 minutes; null while the file is not ready and in a decision's answer. */
  url: string | null;
  expiresAt: string | null;
}

export interface OpsRegisterDetailWire {
  row: OpsRegisterRowWire;
  numberLast4: string | null;
  text: string | null;
  /** The reason given at the last decision, while the row is rejected or waits for a new upload. */
  reason: string | null;
  documents: OpsRegisterDocumentWire[];
  trail: OpsRegisterTrailWire[];
}

export interface OpsRegisterQueueRequest {
  /** Default `in_review`; any status lists what was decided (newest decision first). */
  status?: string;
  key?: string;
  /** Only these academies (`ten_…`): tenancy turns a name search into ids. */
  tenantIds?: string[];
  cursor?: string;
  limit?: number;
}

const STATE_OF_STATUS: Readonly<Record<RequirementStatus, readonly RequirementState[]>> = {
  todo: ["asked"],
  in_review: ["submitted", "escalated"],
  changes_requested: ["reupload_requested"],
  rejected: ["rejected"],
  done: ["approved"],
};
const QUEUE_DEFAULT = 50;
const QUEUE_MAX = 100;
const DECISION_REASON_MIN = 3;
const DECISION_REASON_MAX = 500;
/** `<ISO time with microseconds>~<uuid>`: the keyset of the queue's order. */
const CURSOR = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z~[0-9a-f-]{36}$/;

const isStatus = (v: string): v is RequirementStatus => v in STATE_OF_STATUS;

function opsRow(r: RegisterDbRow): OpsRegisterRowWire | null {
  const state = stateOf(r.state);
  if (!state || !isReviewKind(r.kind)) return null;
  return {
    itemId: toPublicId("requirement", r.id),
    tenantId: toPublicId("tenant", r.tenant_id),
    key: r.kind,
    status: registerStatusOf(state),
    attempt: Number(r.attempt),
    submittedAt: iso(r.sent_at),
    decidedAt: iso(r.decided_at),
  };
}

/** The rows ACA-2165 listed by key: its review kinds at their usual requester. */
function owedClause(): { sql: string; params: string[] } {
  const params: string[] = [];
  const parts = REVIEW_KEYS.map((k) => {
    params.push(k, REGISTER_DEFAULT_REQUESTER[k]);
    return "(kind = ? AND requester = ?)";
  });
  return { sql: `(${parts.join(" OR ")})`, params };
}

export const opsRegisterQueue = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/verification/register/queue" },
  async (
    req: OpsRegisterQueueRequest,
  ): Promise<{ items: OpsRegisterRowWire[]; nextCursor: string | null }> =>
    guard(async () => {
      opsCaller();
      const status = req.status ?? "in_review";
      if (!isStatus(status))
        throw coded.invalidArgument("verification_unknown_requirement_state", "unknown status");
      if (req.key !== undefined && !isReviewKind(req.key))
        throw coded.invalidArgument("verification_unknown_requirement_kind", "unknown requirement");
      if (req.cursor !== undefined && !CURSOR.test(req.cursor))
        throw coded.invalidArgument("verification_invalid_cursor", "invalid cursor");
      const tenantUuids = (req.tenantIds ?? []).map((t) => tryFromPublicId("tenant", t));
      if (tenantUuids.some((t) => t === null))
        throw coded.invalidArgument("verification_not_tenant_id", "not an academy id");
      const limit = Math.min(Math.max(Math.trunc(req.limit ?? QUEUE_DEFAULT), 1), QUEUE_MAX);
      const waiting = status === "in_review";
      const sortAt = waiting ? "sent_at" : "COALESCE(decided_at, sent_at, updated_at)";
      const owed = owedClause();
      const states = STATE_OF_STATUS[status];
      const where = ["is_current", owed.sql, `state IN (${states.map(() => "?").join(",")})`];
      const params: unknown[] = [...owed.params, ...states];
      if (req.key) {
        where.push("kind = ?");
        params.push(req.key);
      }
      if (req.tenantIds) {
        where.push(`tenant_id = ANY(?::uuid[])`);
        params.push(`{${tenantUuids.join(",")}}`);
      }
      if (req.cursor) {
        const [at, id] = req.cursor.split("~");
        where.push(`(${sortAt}, id) ${waiting ? ">" : "<"} (?::timestamptz, ?::uuid)`);
        params.push(at, id);
      }
      const rows = await withPrivileged((em) =>
        em.execute<(RegisterDbRow & { sort_text: string })[]>(
          `SELECT ${REGISTER_COLUMNS},
                  to_char(${sortAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_text
             FROM requirements
            WHERE ${where.join(" AND ")}
            ORDER BY ${sortAt} ${waiting ? "ASC" : "DESC"}, id ${waiting ? "ASC" : "DESC"}
            LIMIT ?`,
          [...params, limit + 1],
        ),
      );
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page.map(opsRow).filter((r): r is OpsRegisterRowWire => r !== null),
        nextCursor: rows.length > limit && last ? `${last.sort_text}~${last.id}` : null,
      };
    }),
);

const ASKED_KEEP: Readonly<Record<string, OpsRegisterTrailWire["action"] | undefined>> = {
  submit: "submitted",
  approve: "approve",
  request_reupload: "ask_again",
  reject: "reject",
};

async function loadOpsDetail(
  uuid: string,
  sign: boolean,
): Promise<{ wire: OpsRegisterDetailWire; tenantId: string; rootPath: string; kind: ReviewKey }> {
  const found = await withPrivileged(async (em) => {
    const [row] = await em.execute<RegisterDbRow[]>(
      `SELECT ${REGISTER_COLUMNS} FROM requirements WHERE id = ?::uuid`,
      [uuid],
    );
    if (!row) return null;
    const trail = await em.execute<
      {
        action: string;
        attempt: number | null;
        actor_user_id: string;
        academy_reason: string | null;
        at: Date;
      }[]
    >(
      `SELECT action, attempt, actor_user_id::text AS actor_user_id, academy_reason, decided_at AS at
         FROM requirement_decisions WHERE requirement_id = ?::uuid ORDER BY decided_at, id`,
      [uuid],
    );
    return { row, trail };
  });
  if (!found) throw coded.notFound("verification_requirement_not_found", "requirement not found");
  const { row, trail } = found;
  const base = opsRow(row);
  if (!base || !isReviewKind(row.kind))
    throw coded.notFound("verification_requirement_not_found", "requirement not found");
  const tenantId = toPublicId("tenant", row.tenant_id);
  const owner = fileOwnerOf(row);
  const as = authAs({ tenantID: tenantId, name: "Requirements review" });
  const documents: OpsRegisterDocumentWire[] = [];
  for (const u of row.file_ids ?? []) {
    const fileId = toPublicId("file", u);
    try {
      if (!sign) throw new Error("not signed");
      const s = await files.ownedFileUrl(
        { fileId, ownerId: owner, purpose: REQUIREMENT_DOCUMENT_PURPOSE },
        { authData: as },
      );
      documents.push({ fileId, url: s.url, expiresAt: s.expiresAt });
    } catch {
      documents.push({ fileId, url: null, expiresAt: null });
    }
  }
  const view = toRegisterItem(row);
  const entries: OpsRegisterTrailWire[] = [];
  for (const t of trail) {
    const action = ASKED_KEEP[t.action];
    if (action)
      entries.push({
        action,
        attempt: Number(t.attempt ?? 0),
        actorUserId: toPublicId("user", t.actor_user_id),
        reason: t.academy_reason,
        at: new Date(t.at).toISOString(),
      });
  }
  return {
    tenantId,
    rootPath: row.root_path,
    kind: row.kind,
    wire: {
      row: base,
      numberLast4: row.number_last4,
      text: row.text,
      reason: view?.reason ?? null,
      documents,
      trail: entries,
    },
  };
}

function registerUuid(itemId: string): string {
  const uuid = tryFromPublicId("requirement", itemId);
  if (!uuid) throw coded.notFound("verification_requirement_not_found", "requirement not found");
  return uuid;
}

export const opsRegisterItem = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/verification/register/item" },
  async (req: { itemId: string }): Promise<OpsRegisterDetailWire> =>
    guard(async () => {
      const a = opsCaller();
      const d = await loadOpsDetail(registerUuid(req.itemId), true);
      // Logged access to an identity document or number, in the academy's own audit log: the reviewer,
      // the row and the kind; nothing of the content.
      await recordAudit(a, d.tenantId, {
        action: "requirement.review_viewed",
        scopePath: d.rootPath,
        target: { type: "requirement", id: d.wire.row.itemId, label: d.kind },
      });
      return d.wire;
    }),
);

interface OpsRegisterDecisionRequest {
  itemId: string;
  /** approve | ask_again | reject */
  decision: string;
  /** Required to ask again or reject (3 to 500 characters); the academy reads it. */
  reason?: string;
}

/** The reviewer's reason recorded with an approval (an approval needs none of the reviewer's words). */
const APPROVED_REASON = "approved in the Ops review";

const REQUEST_OF: Readonly<Record<string, RequirementDecision | undefined>> = {
  approve: "approve",
  ask_again: "request_reupload",
  reject: "reject",
};

export const opsRegisterDecide = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ops/verification/register/decide" },
  async (req: OpsRegisterDecisionRequest): Promise<OpsRegisterDetailWire> =>
    guard(async () => {
      const a = opsCaller();
      const action = REQUEST_OF[req.decision];
      if (!action || !isRequirementDecision(action))
        throw coded.invalidArgument(
          "verification_unknown_requirement_decision",
          "Choose approve, ask again or reject.",
        );
      const reason = needsAcademyReason(action) ? (req.reason ?? "").trim() : "";
      if (
        needsAcademyReason(action) &&
        (reason.length < DECISION_REASON_MIN || reason.length > DECISION_REASON_MAX)
      )
        throw coded.invalidArgument(
          "verification_academy_reason_must_be_3_500",
          `Say what the academy needs to change (${DECISION_REASON_MIN} to ${DECISION_REASON_MAX} characters): they read it.`,
        );
      const uuid = registerUuid(req.itemId);
      const target = await withPrivileged((em) =>
        em.execute<RegisterDbRow[]>(
          `SELECT ${REGISTER_COLUMNS} FROM requirements WHERE id = ?::uuid`,
          [uuid],
        ),
      );
      const row = target[0];
      if (!row || !isReviewKind(row.kind))
        throw coded.notFound("verification_requirement_not_found", "requirement not found");
      if (reason) reasonWithoutReference(reason, row.reference);
      const tenantId = toPublicId("tenant", row.tenant_id);
      const id = toPublicId("requirement", uuid);
      const forAcademy = needsAcademyReason(action) ? reason : null;
      const why = reason || APPROVED_REASON;
      const done = await applyDecision(tenantId, id, a, action, why, forAcademy);
      // The academy's audit record, written where the decision is taken (ids, states and the reviewer's reason).
      await recordAudit(a, tenantId, {
        ...decisionAudit(
          { id, kind: done.kind, rootPath: done.rootPath },
          action,
          done,
          forAcademy,
        ),
        reason: why,
      });
      await afterDecision(a, tenantId, id, action, done, why, { trail: false });
      // The answer carries no signed links (it may be stored for a replay): the item read signs them.
      return (await loadOpsDetail(uuid, false)).wire;
    }),
);

// --- the move from tenancy -----------------------------------------------------------------------------------------

export interface RegisterAdoptRequest {
  /** The academy's root scope path (the audit scope of what is written). */
  rootPath: string;
  items: LegacyItem[];
}

export interface RegisterAdoptResult {
  adopted: number;
  /** Already moved (a redelivery): nothing written. */
  existing: number;
  /** Nothing in them: the absence of a row, not a requirement. */
  skippedEmpty: number;
  /** An older row of the same identity lost to the migrated one; kept as history. */
  supersededRows: number;
}

/**
 * `POST /internal/verification/register/adopt` — tenancy's ACA-2165 items, one academy at a time, become
 * register rows with their history (idempotent: `legacy_id`). The documents stay filed under the item's
 * old id (`file_owner_id`). When the academy already has a current row of the same identity (a trade
 * licence ACA-2444 held too), the later of the two is current and the other stays as history: one row,
 * counted once.
 */
export const registerAdopt = api(
  { expose: false, auth: true, method: "POST", path: "/internal/verification/register/adopt" },
  async (req: RegisterAdoptRequest): Promise<RegisterAdoptResult> =>
    guard(async () => {
      const a = tenantCaller();
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const out: RegisterAdoptResult = {
        adopted: 0,
        existing: 0,
        skippedEmpty: 0,
        supersededRows: 0,
      };
      await withTenant(await getOrm(), a, async (em) => {
        for (const item of req.items) {
          const plan = planAdoption(item);
          if ("skip" in plan) {
            out.skippedEmpty++;
            continue;
          }
          if ("refuse" in plan)
            throw coded.invalidArgument(
              "verification_unknown_requirement_kind",
              "an item of the old register has a key the register does not know",
            );
          const row = plan.adopt;
          const [seen] = await em.execute<{ id: string }[]>(
            `SELECT id::text AS id FROM requirements WHERE legacy_source = 'tenancy_item' AND legacy_id = ?`,
            [row.legacyId],
          );
          if (seen) {
            out.existing++;
            continue;
          }
          await em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [
            `register:${a.tenantID}:${row.kind}:${row.requester}`,
          ]);
          const uuid = fromPublicId("requirement", newPublicId("requirement"));
          const first = row.fileIds[0] ?? null;
          const actor = row.sentBy ?? row.decidedBy ?? a.userID;
          await em.execute(
            `INSERT INTO requirements
               (id, tenant_id, root_path, kind, requester, state, document_file_id, sent_by, sent_at,
                academy_reason, created_by, created_at, updated_at, decided_at, file_ids, number_last4,
                text, attempt, decided_by, file_owner_id, is_current, legacy_source, legacy_id)
             VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, ?::uuid, ?::uuid, ?, ?, ?::uuid, ?, ?, ?, ?::uuid[], ?,
                     ?, ?, ?::uuid, ?, false, 'tenancy_item', ?)`,
            [
              uuid,
              tenantUuid,
              req.rootPath,
              row.kind,
              row.requester,
              row.state,
              first ? fromPublicId("file", first) : null,
              row.sentBy ? fromPublicId("user", row.sentBy) : null,
              row.sentAt,
              row.academyReason,
              fromPublicId("user", actor),
              row.sentAt ?? row.updatedAt,
              row.updatedAt,
              row.decidedAt,
              fileUuids(row.fileIds),
              row.numberLast4,
              row.text,
              row.attempt,
              row.decidedBy ? fromPublicId("user", row.decidedBy) : null,
              row.legacyId,
              row.legacyId,
            ],
          );
          for (const h of row.history)
            await em.execute(
              `INSERT INTO requirement_decisions
                 (id, tenant_id, requirement_id, actor_user_id, actor_kind, action, file_id, academy_reason,
                  operator_reason, state_before, state_after, decided_at, attempt, legacy_id)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
              [
                fromPublicId("requirementDecision", newPublicId("requirementDecision")),
                tenantUuid,
                uuid,
                fromPublicId("user", h.actorUserId),
                h.actorKind,
                h.action,
                h.academyReason,
                h.actorKind === "reviewer" ? h.academyReason : null,
                h.stateBefore,
                h.stateAfter,
                h.at,
                h.attempt,
                h.legacyId,
              ],
            );
          const other = await currentRow(em, tenantUuid, row.kind, row.requester);
          if (!other) {
            await em.execute(`UPDATE requirements SET is_current = true WHERE id = ?::uuid`, [
              uuid,
            ]);
          } else if (migratedRowWins(row.updatedAt, new Date(other.updated_at).toISOString())) {
            await em.execute(`UPDATE requirements SET is_current = false WHERE id = ?::uuid`, [
              other.id,
            ]);
            await em.execute(`UPDATE requirements SET is_current = true WHERE id = ?::uuid`, [
              uuid,
            ]);
            out.supersededRows++;
          } else out.supersededRows++;
          out.adopted++;
        }
      });
      return out;
    }),
);

// --- the before / after counts ----------------------------------------------------------------------------------

export interface RegisterLedgerWire {
  rows: number;
  current: number;
  /** Rows that came from the old tenancy register / from the KYB case / that were here already. */
  fromTenancy: number;
  fromKyb: number;
  native: number;
  /** Academy / kind / requester identities with more than one current row (must be none). */
  doubleCounted: number;
  /** Current rows by kind. */
  byKind: { kind: string; current: number }[];
}

/** `GET /internal/ops/verification/register/ledger` — the register's counts, for the before / after check. */
export const registerLedger = api(
  { expose: false, auth: true, method: "GET", path: "/internal/ops/verification/register/ledger" },
  async (): Promise<RegisterLedgerWire> =>
    guard(async () => {
      opsCaller();
      return withPrivileged(async (em) => {
        const [t] = await em.execute<
          { rows: number; current: number; tenancy: number; kyb: number; native: number }[]
        >(
          `SELECT count(*)::int AS rows,
                  count(*) FILTER (WHERE is_current)::int AS current,
                  count(*) FILTER (WHERE legacy_source = 'tenancy_item')::int AS tenancy,
                  count(*) FILTER (WHERE legacy_source = 'kyb')::int AS kyb,
                  count(*) FILTER (WHERE legacy_source IS NULL)::int AS native
             FROM requirements`,
        );
        const [d] = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM (
             SELECT 1 FROM requirements WHERE is_current
              GROUP BY tenant_id, kind, requester HAVING count(*) > 1) x`,
        );
        const kinds = await em.execute<{ kind: string; current: number }[]>(
          `SELECT kind, count(*)::int AS current FROM requirements WHERE is_current GROUP BY kind ORDER BY kind`,
        );
        return {
          rows: Number(t?.rows ?? 0),
          current: Number(t?.current ?? 0),
          fromTenancy: Number(t?.tenancy ?? 0),
          fromKyb: Number(t?.kyb ?? 0),
          native: Number(t?.native ?? 0),
          doubleCounted: Number(d?.n ?? 0),
          byKind: kinds.map((k) => ({ kind: k.kind, current: Number(k.current) })),
        };
      });
    }),
);

// --- erasure of a member's account ----------------------------------------------------------------------------------

/**
 * A member's account was erased (`identity.account-erased`): in every academy, the documents they sent are
 * deleted (through platform/files) and the number, text, reference and sender are cleared from the rows; a
 * row still waiting for review goes back to `asked` (the evidence is gone), an approved one stays approved.
 * Idempotent: nothing is left to change on a redelivery. Files go first, so a failure keeps the rows and
 * the redelivery retries. Counts only are audited, in each academy.
 */
export async function onRegisterAccountErased(msg: AccountErasedV1): Promise<{ rows: number }> {
  const out = { rows: 0 };
  if (msg.version !== 1) return out;
  const userUuid = tryFromPublicId("user", msg.userId);
  if (!userUuid) return out;
  const orm = await getOrm();
  const tenants = await withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM requirements WHERE sent_by = ?::uuid`,
      [userUuid],
    );
  });
  let failed = 0;
  for (const { tenant_id } of tenants) {
    const tenantId = toPublicId("tenant", tenant_id);
    try {
      const as = authAs({ tenantID: tenantId, name: "Requirements" });
      const mine = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<RegisterDbRow[]>(
          `SELECT ${REGISTER_COLUMNS} FROM requirements WHERE tenant_id = ?::uuid AND sent_by = ?::uuid`,
          [tenant_id, userUuid],
        ),
      );
      for (const row of mine) {
        const ids = (row.file_ids ?? []).map((u) => toPublicId("file", u));
        if (ids.length)
          await files.removeOwnedFiles(
            { ownerId: fileOwnerOf(row), purpose: REQUIREMENT_DOCUMENT_PURPOSE, fileIds: ids },
            { authData: as },
          );
      }
      const done = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const cleared = await em.execute<{ id: string; root_path: string }[]>(
          `UPDATE requirements
              SET file_ids = '{}', document_file_id = NULL, number_last4 = NULL, text = NULL,
                  reference = NULL, sent_by = NULL,
                  state = CASE WHEN state IN ('submitted','escalated') THEN 'asked' ELSE state END,
                  updated_at = now()
            WHERE tenant_id = ?::uuid AND sent_by = ?::uuid
            RETURNING id::text AS id, root_path`,
          [tenant_id, userUuid],
        );
        return { rows: cleared.length, path: cleared[0]?.root_path ?? "root" };
      });
      out.rows += done.rows;
      if (done.rows > 0)
        await recordSystemAudit(tenantId, "Requirements", {
          action: "requirement_member.erased",
          scopePath: done.path,
          target: { type: "user", id: msg.userId },
          changes: [{ field: "items", after: done.rows, class: "public" }],
          dedupeKey: `register-erased:${msg.userId}:${tenantId}`,
        });
    } catch (e) {
      failed++;
      logError("verification: requirement details of an erased account not cleared in an academy", {
        tenantId,
        error: e instanceof Error ? e.constructor.name : "error",
      });
    }
  }
  if (failed)
    throw new Error(
      `register rows of an erased account: ${failed} academies not cleared yet; retried by redelivery`,
    );
  return out;
}

export const _registerAccountErased = new Subscription(
  accountErased,
  "verification-register-account-erased",
  {
    handler: async (m) => {
      await alertOnLastAttempt("verification-register-account-erased", m.userId, () =>
        onRegisterAccountErased(m),
      );
    },
    // ACCOUNT_ERASED_RETRY (service-kit/account-erased-policy.ts): done well inside the 2-day erase margin.
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);
