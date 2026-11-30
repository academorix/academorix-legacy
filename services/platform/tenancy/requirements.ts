import {
  fromPublicId,
  newPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import {
  acceptanceAuthorityOf,
  canSubmit,
  isAgreementKind,
  isLegalLocale,
  isReviewKey,
  isSha256,
  submissionProblem,
  supersededVersion,
  type ReviewKey,
} from "@academorix/domain";
import { api, APIError, ErrCode, type Header } from "encore.dev/api";
import { error as logError, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { consoleRoleOf } from "../../lib/audit";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { authAs } from "../../lib/synthetic-auth";
import { alertOnLastAttempt } from "../../lib/account-erased-retry";
import { accountErased, type AccountErasedV1 } from "../identity/events";
import { recordAudit, recordSystemAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { getOrm } from "./orm";
import {
  ensureItem,
  fileUuids,
  ITEM_COLUMNS,
  loadRequirementsInput,
  MAX_REQUIREMENT_FILES,
  REQUIREMENT_DOCUMENT_PURPOSE,
  rootPathOf,
  toItemRecord,
  type ItemDbRow,
} from "./requirements-store";
import {
  buildRequirements,
  checkAcceptance,
  requirementRowsOf,
  signerNameProblem,
  type RequirementsViewer,
  type RequirementsWire,
} from "./requirements-view";

/*
 * Self-service requirements, the academy's side (ACA-2165). Everything an academy owes Academorix
 * before it goes live, in one list: in-app acceptance of the Terms, the DPA, the privacy notice
 * and (with a founding offer) the founding agreement; documents a person at Academorix reviews
 * (trade licence, owner or coach identity, a signatory's authority letter, the SMS sender name);
 * and facts read from other services (payouts, background checks, the safeguarding lead).
 * The rules are `@academorix/domain` requirements.ts and requirements-view.ts; this file is wiring.
 *
 *   GET  /tenancy/requirements                          `settings.tenant.view`: the whole page
 *   POST /tenancy/agreements/accept                     `settings.tenant.edit`: record an acceptance
 *   POST /tenancy/requirements/:key/submit              `settings.tenant.edit`: send an item for review
 *   GET  /tenancy/requirements/:key/documents/:fileId   `settings.tenant.view`: a signed link to one document
 *
 * Tenant, scope and user come from AuthData. An acceptance records the version, the signer, the time
 * and the SHA-256 of the exact document the signer was shown; it is append-only, and a second accept
 * of the same version is a replay. Documents are private `requirement_document` file slots owned by
 * the item and read only through a signed link (5 minutes). An identity number is never stored past
 * its last four characters. The audit records ids, keys, versions, hashes and status words: never a
 * document, a number, a name, or the reviewer's free-text reason. Operators work the other side in
 * requirements-ops.ts.
 */

const rootOf = (a: { grantedPaths: string[] }) => a.grantedPaths[0]?.split(".")[0] ?? null;

/**
 * What the caller may do on the page (ACA-2585): accept only as an owner or admin of the academy
 * (`settings.tenant.edit` at its root) in their own session. The same checks `acceptAgreement` runs;
 * the console shows Accept only on this answer and never works it out itself.
 */
export function requirementsViewerOf(a: AuthData): RequirementsViewer {
  return { canAccept: !a.actingFor && can(a, "settings.tenant.edit", rootOf(a)) };
}

/** A support session (an operator acting as the member) never signs or uploads for them. */
function refuseSupportSession(a: AuthData): void {
  if (a.actingFor)
    throw coded.permissionDenied(
      "tenancy_requirements_not_in_support_session",
      "Agreements and requirement documents can only be handled by the academy's own members, not in a support session.",
    );
}

function unknownKey(): never {
  throw coded.invalidArgument(
    "tenancy_requirements_unknown_key",
    "That isn't one of the requirements you can send for review.",
  );
}

function notNeeded(): never {
  throw coded.invalidArgument(
    "tenancy_requirements_not_needed",
    "Your academy doesn't need this requirement.",
  );
}

// --- the page ----------------------------------------------------------------------------------------

/** `GET /tenancy/requirements` — the list, the agreements, the go-live gate and the coach verification. */
export const getRequirements = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/requirements" },
  async (): Promise<RequirementsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      return buildRequirements(await loadRequirementsInput(a), requirementsViewerOf(a));
    }),
);

// --- agreements ---------------------------------------------------------------------------------------

interface AcceptAgreementRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** terms | dpa | founding_agreement | privacy_notice */
  kind: string;
  /** The version the signer was shown. */
  version: string;
  /** The language of the text the signer was shown (en | ar). */
  locale: string;
  /** The SHA-256 of that text, as the page displayed it. */
  documentSha256: string;
  /** The signer's full name, typed. */
  signerName: string;
}

/**
 * `POST /tenancy/agreements/accept` — record an in-app acceptance. The server looks the document up
 * itself (`checkAcceptance`): a version that is no longer current, or a hash that differs from the
 * text the signer saw, is `tenancy_requirements_document_changed` (reload and read it again), and a
 * founding agreement nobody published is `tenancy_requirements_agreement_unavailable`. Accepting the
 * version already accepted is a replay and records nothing. Owners and admins only.
 *
 * T16 (Legal Framework v2.2): the record also keeps the method (`click_through`), the authority the
 * member accepted with (`signatory_letter` while the academy's signatory authority letter is approved,
 * else `console_role` beside their role word) and, for a re-acceptance after the version in force
 * changed, the version it replaced. All three are decided here, never sent by the client.
 */
export const acceptAgreement = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/agreements/accept" },
  async (req: AcceptAgreementRequest): Promise<RequirementsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      refuseSupportSession(a);
      if (!isAgreementKind(req.kind))
        throw coded.invalidArgument(
          "tenancy_requirements_unknown_key",
          "That isn't an agreement you can accept.",
        );
      const kind = req.kind;
      if (typeof req.signerName !== "string" || signerNameProblem(req.signerName))
        throw coded.invalidArgument(
          "tenancy_requirements_signer_name",
          "Type your full name (2 to 120 characters) to accept.",
        );
      if (!isLegalLocale(req.locale) || !isSha256(req.documentSha256))
        throw coded.aborted(
          "tenancy_requirements_document_changed",
          "This document changed since you opened it. Reload the page and read it again before accepting.",
        );
      const signerName = req.signerName.trim();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `acceptAgreement:${kind}`,
          key: req.idempotencyKey,
        },
        async () => {
          const input = await loadRequirementsInput(a);
          // Only an agreement this academy owes (no founding agreement without an offer).
          if (!requirementRowsOf(input).some((r) => r.key === kind)) notNeeded();
          const check = checkAcceptance(
            { kind, version: req.version, locale: req.locale, documentSha256: req.documentSha256 },
            input.founding,
          );
          if (!check.ok) {
            if (check.refusal === "tenancy_requirements_agreement_unavailable")
              throw coded.failedPrecondition(
                "tenancy_requirements_agreement_unavailable",
                "This agreement isn't available to sign yet. Academorix will publish it soon; nothing is needed from you now.",
              );
            throw coded.aborted(
              "tenancy_requirements_document_changed",
              "This document changed since you opened it. Reload the page and read it again before accepting.",
            );
          }
          const id = newPublicId("agreementAcceptance");
          const authority = acceptanceAuthorityOf(
            input.items.some((i) => i.key === "signatory_authority" && i.status === "done"),
          );
          const supersedes = supersededVersion(kind, check.version, input.acceptances);
          const orm = await getOrm();
          const inserted = await withTenant(orm, a, async (em) => {
            const rows = await em.execute<{ id: string }[]>(
              `INSERT INTO agreement_acceptances
                 (id, tenant_id, kind, version, locale, document_sha256, signer_user_id, signer_name, signer_role,
                  order_form, method, authority, supersedes_version)
               VALUES (?::uuid, ?::uuid, ?, ?, ?, ?, ?::uuid, ?, ?, ?, 'click_through', ?, ?)
               ON CONFLICT (tenant_id, kind, version) DO NOTHING
               RETURNING id::text AS id`,
              [
                fromPublicId("agreementAcceptance", id),
                fromPublicId("tenant", a.tenantID),
                kind,
                check.version,
                check.locale,
                check.sha256,
                fromPublicId("user", a.userID),
                signerName,
                consoleRoleOf(a) ?? "staff",
                kind === "founding_agreement",
                authority,
                supersedes,
              ],
            );
            return rows.length > 0;
          });
          if (inserted)
            await recordAudit(a, a.tenantID, {
              action: "agreement.accepted",
              scopePath: rootOf(a) ?? "root",
              target: { type: "agreement", id, label: kind },
              // The signer's typed name is personal data and stays in the record, not the audit log.
              changes: [
                { field: "kind", after: kind, class: "public" },
                { field: "version", after: check.version, class: "public" },
                { field: "locale", after: check.locale, class: "public" },
                { field: "document_sha256", after: check.sha256, class: "public" },
                { field: "order_form", after: kind === "founding_agreement", class: "public" },
                { field: "method", after: "click_through", class: "public" },
                { field: "authority", after: authority, class: "public" },
                { field: "supersedes_version", after: supersedes, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return buildRequirements(await loadRequirementsInput(a), requirementsViewerOf(a));
        },
      );
    }),
);

// --- review items -----------------------------------------------------------------------------------------

interface SubmitRequirementRequest {
  /** trade_licence | owner_identity | coach_identity | signatory_authority | sms_sender_name */
  key: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The documents: the caller's own clean `requirement_document` uploads (`fil_…`), at most five. */
  fileIds?: string[];
  /** Identity items: the last four characters of the document's number; never the whole number. */
  numberLast4?: string;
  /** The SMS sender name, or the authorised signatory's name. */
  text?: string;
}

const PROBLEM_ERRORS: Record<string, () => never> = {
  requirements_file_needed: () => {
    throw coded.invalidArgument(
      "tenancy_requirements_file_needed",
      "Upload the document before sending it for review.",
    );
  },
  requirements_number_last4: () => {
    throw coded.invalidArgument(
      "tenancy_requirements_number_last4",
      "Enter the last four characters of the document's number (letters and digits only).",
    );
  },
  requirements_signatory_name: () => {
    throw coded.invalidArgument(
      "tenancy_requirements_signatory_name",
      "Enter the full name of the person who signs for the academy.",
    );
  },
  requirements_sender_name: () => {
    throw coded.invalidArgument(
      "tenancy_requirements_sender_name",
      "The sender name must be 3 to 11 letters and digits, start with a letter and have no symbols.",
    );
  },
};

/** The submitted payload with only what the key uses kept (a licence takes files and nothing else). */
function payloadFor(
  key: ReviewKey,
  req: SubmitRequirementRequest,
): { fileIds: string[]; numberLast4: string | null; text: string | null } {
  const ids = [...new Set(req.fileIds ?? [])];
  const wantsFiles = key !== "sms_sender_name";
  const wantsNumber = key === "owner_identity" || key === "coach_identity";
  const wantsText = key === "signatory_authority" || key === "sms_sender_name";
  return {
    fileIds: wantsFiles ? ids : [],
    numberLast4: wantsNumber ? (req.numberLast4 ?? "").trim() || null : null,
    text: wantsText ? (req.text ?? "").trim() || null : null,
  };
}

const choose = (): never => {
  throw coded.invalidArgument(
    "tenancy_requirements_choose_uploaded_documents",
    "Choose documents you uploaded here for this requirement, then try again.",
  );
};

/**
 * `POST /tenancy/requirements/:key/submit` — send an item for review (or send it again after Academorix
 * asked for changes or rejected it). The documents must be the caller's own clean `requirement_document`
 * uploads: they are attached to the item (one item for good) and the ones a resubmission drops are
 * deleted. The item moves to `in_review` and the trail records the submission. Owners and admins only.
 */
export const submitRequirement = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/requirements/:key/submit" },
  async (req: SubmitRequirementRequest): Promise<RequirementsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      refuseSupportSession(a);
      if (!isReviewKey(req.key)) unknownKey();
      const key = req.key as ReviewKey;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `submitRequirement:${key}`,
          key: req.idempotencyKey,
        },
        async () => {
          const input = await loadRequirementsInput(a);
          if (!requirementRowsOf(input).some((r) => r.key === key)) notNeeded();
          const wanted = payloadFor(key, req);
          const problem = submissionProblem(key, {
            fileIds: wanted.fileIds,
            numberLast4: wanted.numberLast4 ?? undefined,
            text: wanted.text ?? undefined,
          });
          if (problem) (PROBLEM_ERRORS[problem] ?? choose)();
          if (wanted.fileIds.length > MAX_REQUIREMENT_FILES)
            throw coded.invalidArgument(
              "tenancy_requirements_choose_uploaded_documents",
              `Send at most ${MAX_REQUIREMENT_FILES} documents for one requirement.`,
            );
          for (const id of wanted.fileIds) if (!tryFromPublicId("file", id)) choose();
          const before = input.items.find((i) => i.key === key);
          const status = before?.status ?? "todo";
          if (!canSubmit(status)) refuseResubmit(status);

          const orm = await getOrm();
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const itemUuid = await withTenant(orm, a, (em) => ensureItem(em, tenantUuid, key));
          const itemId = toPublicId("requirementItem", itemUuid);

          // The documents: this caller's own, clean, uploaded for this purpose; new ones attach to the item.
          const held = new Set(before?.fileIds ?? []);
          if (wanted.fileIds.length) {
            const { files: info } = await files.fileInfo({ fileIds: wanted.fileIds });
            if (info.length !== wanted.fileIds.length) choose();
            for (const f of info) {
              if (f.purpose !== REQUIREMENT_DOCUMENT_PURPOSE) choose();
              if (!held.has(f.id) && f.uploadedBy !== a.userID) choose();
              if (f.status === "infected" || f.status === "unscannable") choose();
              if (f.status !== "clean")
                throw coded.failedPrecondition(
                  "tenancy_requirements_file_still_checking",
                  "A document is still being checked for viruses. Try again in a moment.",
                );
            }
            const fresh = wanted.fileIds.filter((id) => !held.has(id));
            if (fresh.length)
              try {
                await files.attachFiles({
                  fileIds: fresh,
                  ownerId: itemId,
                  readers: [],
                  purposes: [REQUIREMENT_DOCUMENT_PURPOSE],
                });
              } catch (e) {
                // A file already attached to another record is indistinguishable from a missing one.
                if (e instanceof APIError && e.code === ErrCode.NotFound) choose();
                throw e;
              }
          }

          const done = await withTenant(orm, a, async (em) => {
            // Locked, so two submissions (or a submission and a decision) cannot interleave.
            const [cur] = await em.execute<{ status: string; attempt: number }[]>(
              `SELECT status, attempt FROM requirement_items
                WHERE id = ?::uuid AND tenant_id = ?::uuid FOR UPDATE`,
              [itemUuid, tenantUuid],
            );
            if (!cur) throw coded.notFound("tenancy_requirements_item_not_found", "item not found");
            if (!canSubmit(cur.status as never)) refuseResubmit(cur.status);
            const attempt = Number(cur.attempt) + 1;
            await em.execute(
              `UPDATE requirement_items
                  SET status = 'in_review', file_ids = ?::uuid[], number_last4 = ?, text = ?,
                      submitted_by = ?::uuid, submitted_at = now(), decided_by = NULL, decided_at = NULL,
                      decision_reason = NULL, attempt = ?, updated_at = now()
                WHERE id = ?::uuid AND tenant_id = ?::uuid`,
              [
                fileUuids(wanted.fileIds),
                wanted.numberLast4,
                wanted.text,
                fromPublicId("user", a.userID),
                attempt,
                itemUuid,
                tenantUuid,
              ],
            );
            await em.execute(
              `INSERT INTO requirement_reviews (id, tenant_id, item_id, attempt, action, actor_user_id)
               VALUES (?::uuid, ?::uuid, ?::uuid, ?, 'submitted', ?::uuid)`,
              [
                fromPublicId("requirementReview", newPublicId("requirementReview")),
                tenantUuid,
                itemUuid,
                attempt,
                fromPublicId("user", a.userID),
              ],
            );
            return { from: cur.status, attempt, path: await rootPathOf(em) };
          });

          // A resubmission may drop documents: they leave the bucket (best effort; an unlisted file is harmless).
          const dropped = [...held].filter((id) => !wanted.fileIds.includes(id));
          if (dropped.length)
            await files
              .removeOwnedFiles({
                ownerId: itemId,
                purpose: REQUIREMENT_DOCUMENT_PURPOSE,
                fileIds: dropped,
              })
              .catch((e: unknown) =>
                warn("tenancy: replaced requirement documents not removed", {
                  item: itemId,
                  error: e instanceof Error ? e.constructor.name : "error",
                }),
              );

          await recordAudit(a, a.tenantID, {
            action: "requirement.submitted",
            scopePath: done.path,
            target: { type: "requirement", id: itemId, label: key },
            changes: [
              { field: "status", before: done.from, after: "in_review", class: "public" },
              { field: "attempt", after: done.attempt, class: "public" },
              { field: "documents", after: wanted.fileIds.length, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return buildRequirements(await loadRequirementsInput(a), requirementsViewerOf(a));
        },
      );
    }),
);

function refuseResubmit(status: string): never {
  if (status === "in_review")
    throw coded.failedPrecondition(
      "tenancy_requirements_already_in_review",
      "This requirement is with Academorix for review. You'll be told when it is decided.",
    );
  throw coded.failedPrecondition(
    "tenancy_requirements_already_approved",
    "This requirement was already approved. Nothing more is needed.",
  );
}

// --- documents -------------------------------------------------------------------------------------------

/**
 * `GET /tenancy/requirements/:key/documents/:fileId` — a signed link (5 minutes) to a document the
 * academy submitted, for its owners and admins. The item must list the file; platform/files signs only
 * a file this item owns under the `requirement_document` purpose. Each open is audited (ids only).
 */
export const requirementDocumentUrl = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/tenancy/requirements/:key/documents/:fileId",
  },
  async (req: { key: string; fileId: string }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.view", null);
      refuseSupportSession(a);
      if (!isReviewKey(req.key)) unknownKey();
      if (!tryFromPublicId("file", req.fileId))
        throw coded.notFound("tenancy_requirements_document_not_found", "document not found");
      const orm = await getOrm();
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const found = await withTenant(orm, a, async (em) => {
        const [row] = await em.execute<ItemDbRow[]>(
          `SELECT ${ITEM_COLUMNS} FROM requirement_items
            WHERE tenant_id = ?::uuid AND key = ? AND ?::uuid = ANY(file_ids)`,
          [tenantUuid, req.key, fromPublicId("file", req.fileId)],
        );
        return row ? { item: toItemRecord(row), path: await rootPathOf(em) } : null;
      });
      if (!found)
        throw coded.notFound("tenancy_requirements_document_not_found", "document not found");
      const signed = await files.ownedFileUrl({
        fileId: req.fileId,
        ownerId: found.item.itemId,
        purpose: REQUIREMENT_DOCUMENT_PURPOSE,
      });
      await recordAudit(a, a.tenantID, {
        action: "requirement.document_viewed",
        scopePath: found.path,
        target: { type: "requirement", id: found.item.itemId, label: req.key },
      });
      return signed;
    }),
);

// --- erasure ----------------------------------------------------------------------------------------------

/**
 * A member's account was erased (`identity.account-erased`): in every academy, the documents they
 * submitted are deleted (through platform/files) and the number, text and submitter are cleared from the
 * items; an item still waiting for review goes back to `todo` (the evidence is gone), an approved one
 * stays approved. Acceptances they signed are kept for the contract's retention period with only the
 * typed name replaced by `erased` (the table's trigger allows nothing else). Idempotent: nothing is left
 * to change on a redelivery. Files go first, so a failure keeps the rows and the redelivery retries.
 * Counts only are audited, in each academy.
 */
export async function onRequirementsAccountErased(
  msg: AccountErasedV1,
): Promise<{ items: number; acceptances: number }> {
  const out = { items: 0, acceptances: 0 };
  if (msg.version !== 1) return out;
  const userUuid = tryFromPublicId("user", msg.userId);
  if (!userUuid) return out;
  const orm = await getOrm();
  const tenants = await withGlobal(orm, async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM requirement_items WHERE submitted_by = ?::uuid
       UNION SELECT tenant_id::text FROM agreement_acceptances
              WHERE signer_user_id = ?::uuid AND signer_name <> 'erased'`,
      [userUuid, userUuid],
    );
  });
  let failed = 0;
  for (const { tenant_id } of tenants) {
    const tenantId = toPublicId("tenant", tenant_id);
    try {
      const as = authAs({ tenantID: tenantId, name: "Requirements" });
      const items = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<ItemDbRow[]>(
          `SELECT ${ITEM_COLUMNS} FROM requirement_items
            WHERE tenant_id = ?::uuid AND submitted_by = ?::uuid`,
          [tenant_id, userUuid],
        ),
      );
      for (const row of items) {
        const rec = toItemRecord(row);
        if (rec.fileIds.length)
          await files.removeOwnedFiles(
            {
              ownerId: rec.itemId,
              purpose: REQUIREMENT_DOCUMENT_PURPOSE,
              fileIds: rec.fileIds,
            },
            { authData: as },
          );
      }
      const done = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        await em.execute("select set_config('app.account_erasure', 'on', true)");
        const cleared = await em.execute<{ id: string }[]>(
          `UPDATE requirement_items
              SET file_ids = '{}', number_last4 = NULL, text = NULL, submitted_by = NULL,
                  status = CASE WHEN status = 'in_review' THEN 'todo' ELSE status END,
                  updated_at = now()
            WHERE tenant_id = ?::uuid AND submitted_by = ?::uuid
            RETURNING id::text AS id`,
          [tenant_id, userUuid],
        );
        const signed = await em.execute<{ id: string }[]>(
          `UPDATE agreement_acceptances SET signer_name = 'erased'
            WHERE tenant_id = ?::uuid AND signer_user_id = ?::uuid AND signer_name <> 'erased'
            RETURNING id::text AS id`,
          [tenant_id, userUuid],
        );
        return { items: cleared.length, acceptances: signed.length, path: await rootPathOf(em) };
      });
      out.items += done.items;
      out.acceptances += done.acceptances;
      if (done.items + done.acceptances > 0)
        await recordSystemAudit(tenantId, "Requirements", {
          action: "requirement_member.erased",
          scopePath: done.path,
          target: { type: "user", id: msg.userId },
          changes: [
            { field: "items", after: done.items, class: "public" },
            { field: "acceptances", after: done.acceptances, class: "public" },
          ],
          dedupeKey: `requirement-erased:${msg.userId}:${tenantId}`,
        });
    } catch (e) {
      failed++;
      logError("tenancy: requirement details of an erased account not cleared in an academy", {
        tenantId,
        error: e instanceof Error ? e.constructor.name : "error",
      });
    }
  }
  if (failed)
    throw new Error(
      `requirements of an erased account: ${failed} academies not cleared yet; retried by redelivery`,
    );
  return out;
}

export const _requirementsAccountErased = new Subscription(
  accountErased,
  "tenancy-requirements-account-erased",
  {
    handler: async (m) => {
      await alertOnLastAttempt("tenancy-requirements-account-erased", m.userId, () =>
        onRequirementsAccountErased(m),
      );
    },
    // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);
