import { newPublicId } from "@academorix/db";

import { coded } from "../../lib/errors";
import type { ActionContext, ActionResult, AuditDraft, Em } from "../../lib/kit/action";
import {
  checklistContentHash,
  checklistItemCount,
  prepareChecklist,
  type StoredChecklist,
} from "./checklist";
import { invalid, refuseOtherKind, rootPathOf } from "./definitions";
import { nextVersion } from "./domain";
import { FormDefinitionRow, type FormDefinitionEntity } from "./entities";
import type {
  ChecklistDocumentWire,
  ChecklistSummaryWire,
  ChecklistVersionWire,
  GetPublishedRequest,
  PublishRequest,
  SaveChecklistDraftRequest,
} from "./wire";

/*
 * The checklist kind of the forms engine (IN-10, ./checklist.ts): the same table, the same draft and
 * publish rules and the same permissions as a form, behind their own routes so a form screen never
 * sees a checklist and a checklist never reaches a submission target.
 *
 *   GET    /forms/checklists                 every checklist key: latest published, open draft (view)
 *   GET    /forms/checklists/:key/draft      the open draft (view)
 *   PUT    /forms/checklists/:key/draft      save the draft at the next version (edit, Idempotency-Key)
 *   PUT    /forms/checklists/:key/publish    publish the open draft; its content hash is fixed (edit, Idempotency-Key)
 *   DELETE /forms/checklists/:key/draft      discard the open draft (edit, Idempotency-Key)
 *   GET    /forms/checklists/:key?version=   a published version with its content hash, any member; never a draft
 *
 * A key is held by one kind: a checklist cannot take a form's key or the other way round
 * (`forms_key_held_by_another_kind`). The audit lines are the forms' own actions with the kind and the
 * item count, never the content.
 */

const KIND = "checklist" as const;

export const checklistVersionWire = (r: FormDefinitionEntity): ChecklistVersionWire => ({
  id: r.id as string,
  key: r.formKey,
  version: r.version,
  status: r.status,
  document: r.document as ChecklistDocumentWire,
  contentHash: r.contentHash ?? null,
  updatedAt: r.updatedAt.toISOString(),
  publishedAt: r.publishedAt?.toISOString() ?? null,
});

async function checklistRowsOf(em: Em, key: string): Promise<FormDefinitionEntity[]> {
  return em.find(FormDefinitionRow, { formKey: key, kind: KIND }, { orderBy: { version: "desc" } });
}

async function checklistDraftOf(em: Em, key: string): Promise<FormDefinitionEntity> {
  const d = await em.findOne(FormDefinitionRow, { formKey: key, kind: KIND, status: "draft" });
  if (!d) throw coded.notFound("forms_form_draft_not_found", "form draft not found");
  return d;
}

const auditOf = (
  a: ActionContext["a"],
  id: string,
  changes: AuditDraft["changes"],
): AuditDraft => ({
  scopePath: rootPathOf(a.grantedPaths)!,
  target: { type: "form_definition", id },
  changes: [{ field: "kind", after: KIND, class: "public" }, ...(changes ?? [])],
});

/** Body of `listChecklists`: every checklist key with its latest published version and open draft. */
export async function listChecklistsHandler({
  em,
}: ActionContext): Promise<{ items: ChecklistSummaryWire[] }> {
  const rows = await em.find(
    FormDefinitionRow,
    { kind: KIND },
    { orderBy: { formKey: "asc", version: "desc" } },
  );
  const byKey = new Map<string, FormDefinitionEntity[]>();
  for (const r of rows) byKey.set(r.formKey, [...(byKey.get(r.formKey) ?? []), r]);
  return {
    items: [...byKey.entries()].map(([key, versions]) => {
      const draft = versions.find((v) => v.status === "draft");
      const published = versions.find((v) => v.status === "published");
      const latest = (draft ?? published!).document as StoredChecklist;
      return {
        key,
        title: latest.title,
        source: latest.source,
        items: checklistItemCount(latest),
        publishedVersion: published?.version ?? null,
        publishedAt: published?.publishedAt?.toISOString() ?? null,
        contentHash: published?.contentHash ?? null,
        draftVersion: draft?.version ?? null,
        draftUpdatedAt: draft?.updatedAt.toISOString() ?? null,
      };
    }),
  };
}

/** Body of `getChecklistDraft`: the open draft of the key. */
export async function getChecklistDraftHandler(
  { em }: ActionContext,
  _req: { key: string },
  key: string,
): Promise<ChecklistVersionWire> {
  return checklistVersionWire(await checklistDraftOf(em, key));
}

/** Body of `saveChecklistDraft`: the checklist is checked, then it becomes the draft at the next version. */
export async function saveChecklistDraftHandler(
  { a, em }: ActionContext,
  req: SaveChecklistDraftRequest,
  key: string,
): Promise<ActionResult<ChecklistVersionWire>> {
  await refuseOtherKind(em, key, KIND);
  const now = new Date();
  const rows = await checklistRowsOf(em, key);
  const version = nextVersion(rows.filter((r) => r.status === "published").map((r) => r.version));
  const prepared = prepareChecklist(req.document, key, version);
  if (!prepared.ok) invalid(prepared.issues);
  const doc = prepared.document;
  let draft = rows.find((r) => r.status === "draft");
  if (draft) {
    draft.document = doc;
    draft.version = version;
    draft.updatedAt = now;
  } else {
    draft = em.create(FormDefinitionRow, {
      id: newPublicId("formDefinition") as never,
      tenantId: a.tenantID as never,
      formKey: key,
      kind: KIND,
      version,
      status: "draft",
      document: doc,
      submitTarget: null,
      contentHash: null,
      createdBy: a.userID as never,
      createdAt: now,
      updatedAt: now,
      publishedBy: null,
      publishedAt: null,
    });
  }
  await em.flush();
  const out = checklistVersionWire(draft);
  return {
    out,
    audit: auditOf(a, out.id, [
      { field: "key", after: out.key, class: "public" },
      { field: "version", after: out.version, class: "public" },
      { field: "items", after: checklistItemCount(doc), class: "public" },
    ]),
  };
}

/** Body of `publishChecklist`: the draft is re-checked, frozen and given its content hash. */
export async function publishChecklistHandler(
  { a, em }: ActionContext,
  _req: PublishRequest,
  key: string,
): Promise<ActionResult<ChecklistVersionWire>> {
  const now = new Date();
  const draft = await checklistDraftOf(em, key);
  // Re-check: the format may have changed since the save.
  const prepared = prepareChecklist(draft.document, key, draft.version);
  if (!prepared.ok) invalid(prepared.issues);
  draft.status = "published";
  draft.document = prepared.document;
  draft.contentHash = checklistContentHash(prepared.document);
  draft.publishedBy = a.userID as never;
  draft.publishedAt = now;
  draft.updatedAt = now;
  await em.flush();
  const out = checklistVersionWire(draft);
  return {
    out,
    audit: auditOf(a, out.id, [
      { field: "key", after: out.key, class: "public" },
      { field: "version", after: out.version, class: "public" },
      { field: "contentHash", after: out.contentHash, class: "public" },
    ]),
  };
}

/** Body of `getChecklist`: a published version (the latest unless one is asked), never a draft. */
export async function getChecklistHandler(
  { em }: ActionContext,
  req: GetPublishedRequest,
  key: string,
): Promise<ChecklistVersionWire> {
  const r = await em.findOne(
    FormDefinitionRow,
    {
      formKey: key,
      kind: KIND,
      status: "published",
      ...(req.version !== undefined ? { version: req.version } : {}),
    },
    { orderBy: { version: "desc" } },
  );
  if (!r) throw coded.notFound("forms_form_not_found", "form not found");
  return checklistVersionWire(r);
}

/** Body of `discardChecklistDraft`: the open draft is removed; published versions stay. */
export async function discardChecklistDraftHandler(
  { a, em }: ActionContext,
  _req: PublishRequest,
  key: string,
): Promise<ActionResult<{ key: string; version: number }>> {
  const draft = await checklistDraftOf(em, key);
  const gone = { id: draft.id as string, key: draft.formKey, version: draft.version };
  em.remove(draft);
  await em.flush();
  return {
    out: { key: gone.key, version: gone.version },
    audit: auditOf(a, gone.id, [
      { field: "key", before: gone.key, class: "public" },
      { field: "version", before: gone.version, class: "public" },
    ]),
  };
}
