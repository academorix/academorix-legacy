import { newPublicId } from "@academorix/db";
import type { StoredForm } from "@academorix/forms/stored";
import { APIError } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { coded, withCode } from "../../lib/errors";
import type { ActionContext, ActionResult, Em } from "../../lib/kit/action";
import {
  fieldCount,
  FORM_KEY,
  FORM_SUBMIT_TARGETS,
  nextVersion,
  prepareDocument,
  RESERVED_FORM_KEYS,
  type FormKind,
  type FormSubmitTarget,
} from "./domain";
import { FormAssignmentRow, FormDefinitionRow, type FormDefinitionEntity } from "./entities";
import type {
  AssignRequest,
  FormAssignmentWire,
  FormDocumentWire,
  FormSummaryWire,
  FormVersionWire,
  GetPublishedRequest,
  PublishRequest,
  SaveDraftRequest,
} from "./wire";

/*
 * Academy-authored forms (row 12.37, ADR 0027). Tenant and editor come from AuthData only:
 *
 *   GET  /forms                    every form key: latest published version, open draft (view)
 *   GET  /forms/:key/draft         the open draft (view)
 *   PUT  /forms/:key/draft         save the draft; it takes the next version (edit, Idempotency-Key)
 *   PUT  /forms/:key/publish       publish the open draft (edit, Idempotency-Key)
 *   DELETE /forms/:key/draft       discard the open draft (edit, Idempotency-Key)
 *   PUT  /forms/targets/:target    which published form a target uses, or none (edit, Idempotency-Key)
 *   GET  /forms/:key               a published version for the renderer — any member; never a draft
 *
 * Checklists (IN-10) live in the same table with `kind = 'checklist'` behind their own routes
 * (./checklists.ts); every query here reads `kind = 'form'` only.
 *
 * Internal (the target's owner, e.g. people for registrations): `formForTarget` (the assigned
 * form's latest published version) and `checkSubmission` (validate answers against a version),
 * written by hand in ./internal.
 *
 * view = `settings.tenant.view`, edit = `settings.tenant.edit`, both at the academy root. Any
 * miss, including another academy's form, is not_found.
 *
 * The seven exposed endpoints are declared in service.declaration.ts and wrapped in the generated
 * api.ts (session, permission, input checks, replay, transaction, audit). What is here are the
 * handlers: plain functions that run inside the transaction and, for a write, say what to audit.
 * `academyRoot` is the permission scope: the check is made at the academy ROOT, never "anywhere
 * the caller holds it", so a branch-level holder of `settings.tenant.edit` is refused.
 */

export const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

/** The scope of every permission of this service: the academy root of the caller's grants. */
export function academyRoot(a: AuthData): string {
  const root = rootPathOf(a.grantedPaths);
  if (!root) throw coded.permissionDenied("forms_missing_permission", "missing permission");
  return root;
}

export function checkKey(key: string): void {
  if (!FORM_KEY.test(key) || RESERVED_FORM_KEYS.includes(key))
    throw coded.invalidArgument("forms_not_form_key", "not a form key");
}

/**
 * A key is held by one kind of document (a form or a checklist, IN-10): saving a draft of one kind
 * under a key the other kind holds is refused before anything is written.
 */
export async function refuseOtherKind(em: Em, key: string, kind: FormKind): Promise<void> {
  const other = await em.findOne(FormDefinitionRow, { formKey: key, kind: { $ne: kind } });
  if (other)
    throw coded.failedPrecondition(
      "forms_key_held_by_another_kind",
      "Another kind of form holds this key. Choose another key.",
    );
}

export function checkTarget(target: string): asserts target is FormSubmitTarget {
  if (!(FORM_SUBMIT_TARGETS as readonly string[]).includes(target))
    throw coded.invalidArgument("forms_not_form_target", "not a form target");
}

/** Input check of the endpoints that take a form key: the key, before a connection is used. */
export function prepareKey(req: { key: string }): string {
  checkKey(req.key);
  return req.key;
}

/** Input check of `assignForm`: the target, then the form key unless it is null. */
export function prepareAssign(req: AssignRequest): FormSubmitTarget {
  checkTarget(req.target);
  if (req.formKey !== null) checkKey(req.formKey);
  return req.target;
}

export const versionWire = (r: FormDefinitionEntity): FormVersionWire => ({
  id: r.id as string,
  key: r.formKey,
  version: r.version,
  status: r.status,
  document: r.document as FormDocumentWire,
  updatedAt: r.updatedAt.toISOString(),
  publishedAt: r.publishedAt?.toISOString() ?? null,
});

async function rowsOf(em: Em, key: string): Promise<FormDefinitionEntity[]> {
  return em.find(
    FormDefinitionRow,
    { formKey: key, kind: "form" },
    { orderBy: { version: "desc" } },
  );
}

async function draftOf(em: Em, key: string): Promise<FormDefinitionEntity> {
  const d = await em.findOne(FormDefinitionRow, { formKey: key, kind: "form", status: "draft" });
  if (!d) throw coded.notFound("forms_form_draft_not_found", "form draft not found");
  return d;
}

export function invalid(issues: { path: string; message: string }[]): never {
  throw withCode(
    APIError.invalidArgument(issues[0]?.message ?? "invalid form").withDetails({
      issues: issues.map((i) => `${i.path}: ${i.message}`),
    }),
    "forms_invalid_argument",
  );
}

// --- list -----------------------------------------------------------------------------------------

/** Body of `listForms`: every form key with its latest published version and open draft. */
export async function listFormsHandler({
  em,
}: ActionContext): Promise<{ items: FormSummaryWire[]; assignments: FormAssignmentWire[] }> {
  const assignments = (await em.find(FormAssignmentRow, {}, { orderBy: { target: "asc" } })).map(
    (r) => ({ target: r.target, formKey: r.formKey }),
  );
  const rows = await em.find(
    FormDefinitionRow,
    { kind: "form" },
    { orderBy: { formKey: "asc", version: "desc" } },
  );
  const byKey = new Map<string, FormDefinitionEntity[]>();
  for (const r of rows) byKey.set(r.formKey, [...(byKey.get(r.formKey) ?? []), r]);
  return {
    items: [...byKey.entries()].map(([key, versions]) => {
      const draft = versions.find((v) => v.status === "draft");
      const published = versions.find((v) => v.status === "published");
      const latest = draft ?? published!;
      return {
        key,
        title: latest.document.title,
        submitTarget: latest.submitTarget ?? "",
        publishedVersion: published?.version ?? null,
        publishedAt: published?.publishedAt?.toISOString() ?? null,
        draftVersion: draft?.version ?? null,
        draftUpdatedAt: draft?.updatedAt.toISOString() ?? null,
      };
    }),
    assignments,
  };
}

// --- draft ----------------------------------------------------------------------------------------

/** Body of `getDraft`: the open draft of the key. */
export async function getDraftHandler(
  { em }: ActionContext,
  _req: { key: string },
  key: string,
): Promise<FormVersionWire> {
  return versionWire(await draftOf(em, key));
}

/** Body of `saveDraft`: the document is checked, then it becomes the draft at the next version. */
export async function saveDraftHandler(
  { a, em }: ActionContext,
  req: SaveDraftRequest,
  key: string,
): Promise<ActionResult<FormVersionWire>> {
  await refuseOtherKind(em, key, "form");
  const now = new Date();
  const rows = await rowsOf(em, key);
  const version = nextVersion(rows.filter((r) => r.status === "published").map((r) => r.version));
  const prepared = prepareDocument(req.document, key, version);
  if (!prepared.ok) invalid(prepared.issues);
  const doc: StoredForm = prepared.document;
  let draft = rows.find((r) => r.status === "draft");
  if (draft) {
    draft.document = doc;
    draft.version = version;
    draft.submitTarget = doc.submit.target;
    draft.updatedAt = now;
  } else {
    draft = em.create(FormDefinitionRow, {
      id: newPublicId("formDefinition") as never,
      tenantId: a.tenantID as never,
      formKey: key,
      kind: "form",
      version,
      status: "draft",
      document: doc,
      submitTarget: doc.submit.target,
      contentHash: null,
      createdBy: a.userID as never,
      createdAt: now,
      updatedAt: now,
      publishedBy: null,
      publishedAt: null,
    });
  }
  await em.flush();
  const out = versionWire(draft);
  return {
    out,
    audit: {
      scopePath: rootPathOf(a.grantedPaths)!,
      target: { type: "form_definition", id: out.id },
      changes: [
        { field: "key", after: out.key, class: "public" },
        { field: "version", after: out.version, class: "public" },
        { field: "fields", after: fieldCount(out.document as StoredForm), class: "public" },
      ],
    },
  };
}

// --- publish --------------------------------------------------------------------------------------

/** Body of `publishForm`: the open draft is re-checked and frozen as a published version. */
export async function publishFormHandler(
  { a, em }: ActionContext,
  _req: PublishRequest,
  key: string,
): Promise<ActionResult<FormVersionWire>> {
  const now = new Date();
  const draft = await draftOf(em, key);
  // Re-check: the document format or the target list may have changed since the save.
  const prepared = prepareDocument(draft.document, key, draft.version);
  if (!prepared.ok) invalid(prepared.issues);
  draft.status = "published";
  draft.document = prepared.document;
  draft.publishedBy = a.userID as never;
  draft.publishedAt = now;
  draft.updatedAt = now;
  await em.flush();
  const out = versionWire(draft);
  return {
    out,
    audit: {
      scopePath: rootPathOf(a.grantedPaths)!,
      target: { type: "form_definition", id: out.id },
      changes: [
        { field: "key", after: out.key, class: "public" },
        { field: "version", after: out.version, class: "public" },
      ],
    },
  };
}

// --- render ---------------------------------------------------------------------------------------

/** Body of `getPublishedForm`: a published version (the latest unless one is asked), never a draft. */
export async function getPublishedFormHandler(
  { em }: ActionContext,
  req: GetPublishedRequest,
  key: string,
): Promise<FormVersionWire> {
  const r = await em.findOne(
    FormDefinitionRow,
    {
      formKey: key,
      kind: "form",
      status: "published",
      ...(req.version !== undefined ? { version: req.version } : {}),
    },
    { orderBy: { version: "desc" } },
  );
  if (!r) throw coded.notFound("forms_form_not_found", "form not found");
  return versionWire(r);
}

// --- discard --------------------------------------------------------------------------------------

/** Body of `discardDraft`: the open draft is removed; published versions stay. */
export async function discardDraftHandler(
  { a, em }: ActionContext,
  _req: PublishRequest,
  key: string,
): Promise<ActionResult<{ key: string; version: number }>> {
  const draft = await draftOf(em, key);
  const gone = { id: draft.id as string, key: draft.formKey, version: draft.version };
  em.remove(draft);
  await em.flush();
  return {
    out: { key: gone.key, version: gone.version },
    audit: {
      scopePath: rootPathOf(a.grantedPaths)!,
      target: { type: "form_definition", id: gone.id },
      changes: [
        { field: "key", before: gone.key, class: "public" },
        { field: "version", before: gone.version, class: "public" },
      ],
    },
  };
}

// --- assignments ----------------------------------------------------------------------------------

/**
 * Body of `assignForm`. The audit is ALWAYS returned, also when nothing changed (an unassign of a
 * target that has no form): that line exists today and must not be dropped.
 */
export async function assignFormHandler(
  { a, em }: ActionContext,
  req: AssignRequest,
  target: FormSubmitTarget,
): Promise<ActionResult<{ target: string; formKey: string | null }>> {
  const cur = await em.findOne(FormAssignmentRow, { target });
  const before = cur?.formKey ?? null;
  if (req.formKey === null) {
    if (cur) {
      em.remove(cur);
      await em.flush();
    }
  } else {
    const published = await em.findOne(
      FormDefinitionRow,
      { formKey: req.formKey, kind: "form", status: "published" },
      { orderBy: { version: "desc" } },
    );
    // idem-sweep: checked. Authorised in front of the helper (api.ts); the not-found is the
    // published form's existence.
    if (!published) throw coded.notFound("forms_form_not_found", "form not found");
    if (published.submitTarget !== target)
      throw coded.invalidArgument(
        "forms_this_form_answers_go_somewhere_else",
        "This form's answers go somewhere else.",
      );
    const now = new Date();
    if (cur) {
      cur.formKey = req.formKey;
      cur.updatedBy = a.userID as never;
      cur.updatedAt = now;
    } else
      em.create(FormAssignmentRow, {
        tenantId: a.tenantID as never,
        target,
        formKey: req.formKey,
        updatedBy: a.userID as never,
        updatedAt: now,
      });
    await em.flush();
  }
  return {
    out: { target, formKey: req.formKey },
    audit: {
      scopePath: rootPathOf(a.grantedPaths)!,
      target: { type: "form_definition", id: target },
      changes: [{ field: "formKey", before, after: req.formKey, class: "public" }],
    },
  };
}
