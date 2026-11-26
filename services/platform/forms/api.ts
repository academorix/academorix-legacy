import { newPublicId, withTenant } from "@academorix/db";
import type { StoredForm } from "@academorix/forms/stored";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard, withCode } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  checkAnswers,
  fieldCount,
  FORM_KEY,
  FORM_SUBMIT_TARGETS,
  nextVersion,
  prepareDocument,
  type FormSubmitTarget,
} from "./domain";
import { FormAssignmentRow, FormDefinitionRow, type FormDefinitionEntity } from "./entities";
import { getOrm } from "./orm";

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
 * Internal (the target's owner, e.g. people for registrations): `formForTarget` (the assigned
 * form's latest published version) and `checkSubmission` (validate answers against a version).
 *
 * view = `settings.tenant.view`, edit = `settings.tenant.edit`, both at the academy root. Any
 * miss, including another academy's form, is not_found.
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** `{ en: "Name", ar: "الاسم" }`. */
type LocalizedText = Record<string, string>;

export interface FormFieldWire {
  key: string;
  /** text | textarea | email | phone | number | date | select | multiselect | switch */
  kind: string;
  label: LocalizedText;
  description?: LocalizedText;
  placeholder?: LocalizedText;
  required?: boolean;
  options?: { id: string; label: LocalizedText }[];
  validation?: { minLength?: number; maxLength?: number; min?: number; max?: number };
  visibleWhen?: {
    field: string;
    /** equals | notEquals | in | filled | empty */
    op: string;
    /** A string, number or boolean, or a list of them for `in`; checked by storedFormSchema. */
    value?: unknown;
  };
}

/** The `@academorix/forms` StoredForm document on the wire. */
export interface FormDocumentWire {
  format: number;
  key: string;
  version: number;
  title: LocalizedText;
  sections: {
    id: string;
    title: LocalizedText;
    description?: LocalizedText;
    fields: FormFieldWire[];
  }[];
  /** people.registration | enrollment.application */
  submit: { target: string };
}

export interface FormVersionWire {
  id: string;
  key: string;
  version: number;
  /** draft | published */
  status: string;
  document: FormDocumentWire;
  updatedAt: string;
  publishedAt: string | null;
}

export interface FormSummaryWire {
  key: string;
  title: LocalizedText;
  submitTarget: string;
  publishedVersion: number | null;
  publishedAt: string | null;
  draftVersion: number | null;
  draftUpdatedAt: string | null;
}

export interface FormAssignmentWire {
  /** people.registration | enrollment.application */
  target: string;
  formKey: string;
}

const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

function authorize(manage: boolean): AuthData & { tenantID: string } {
  const a = tenantCaller();
  const root = rootPathOf(a.grantedPaths);
  if (!root) throw coded.permissionDenied("forms_missing_permission", "missing permission");
  requirePermission(a, manage ? "settings.tenant.edit" : "settings.tenant.view", root);
  return a;
}

function checkKey(key: string): void {
  if (!FORM_KEY.test(key)) throw coded.invalidArgument("forms_not_form_key", "not a form key");
}

const versionWire = (r: FormDefinitionEntity): FormVersionWire => ({
  id: r.id as string,
  key: r.formKey,
  version: r.version,
  status: r.status,
  document: r.document as FormDocumentWire,
  updatedAt: r.updatedAt.toISOString(),
  publishedAt: r.publishedAt?.toISOString() ?? null,
});

async function rowsOf(em: Em, key: string): Promise<FormDefinitionEntity[]> {
  return em.find(FormDefinitionRow, { formKey: key }, { orderBy: { version: "desc" } });
}

async function draftOf(em: Em, key: string): Promise<FormDefinitionEntity> {
  const d = await em.findOne(FormDefinitionRow, { formKey: key, status: "draft" });
  if (!d) throw coded.notFound("forms_form_draft_not_found", "form draft not found");
  return d;
}

function invalid(issues: { path: string; message: string }[]): never {
  throw withCode(
    APIError.invalidArgument(issues[0]?.message ?? "invalid form").withDetails({
      issues: issues.map((i) => `${i.path}: ${i.message}`),
    }),
    "forms_invalid_argument",
  );
}

// --- list -----------------------------------------------------------------------------------------

export const listForms = api(
  { expose: true, auth: true, method: "GET", path: "/forms" },
  async (): Promise<{ items: FormSummaryWire[]; assignments: FormAssignmentWire[] }> =>
    guard(async () => {
      const a = authorize(false);
      return withTenant(await getOrm(), a, async (em) => {
        const assignments = (
          await em.find(FormAssignmentRow, {}, { orderBy: { target: "asc" } })
        ).map((r) => ({ target: r.target, formKey: r.formKey }));
        const rows = await em.find(
          FormDefinitionRow,
          {},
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
              submitTarget: latest.submitTarget,
              publishedVersion: published?.version ?? null,
              publishedAt: published?.publishedAt?.toISOString() ?? null,
              draftVersion: draft?.version ?? null,
              draftUpdatedAt: draft?.updatedAt.toISOString() ?? null,
            };
          }),
          assignments,
        };
      });
    }),
);

// --- draft ----------------------------------------------------------------------------------------

export const getDraft = api(
  { expose: true, auth: true, method: "GET", path: "/forms/:key/draft" },
  async ({ key }: { key: string }): Promise<FormVersionWire> =>
    guard(async () => {
      const a = authorize(false);
      checkKey(key);
      return withTenant(await getOrm(), a, async (em) => versionWire(await draftOf(em, key)));
    }),
);

interface SaveDraftRequest {
  key: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The whole document; `key` and `version` are set by the server. */
  document: FormDocumentWire;
}

export const saveDraft = api(
  { expose: true, auth: true, method: "PUT", path: "/forms/:key/draft" },
  async (req: SaveDraftRequest): Promise<FormVersionWire> =>
    guard(async () => {
      const a = authorize(true);
      checkKey(req.key);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `saveDraft:${req.key}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const rows = await rowsOf(em, req.key);
            const version = nextVersion(
              rows.filter((r) => r.status === "published").map((r) => r.version),
            );
            const prepared = prepareDocument(req.document, req.key, version);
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
                formKey: req.key,
                version,
                status: "draft",
                document: doc,
                submitTarget: doc.submit.target,
                createdBy: a.userID as never,
                createdAt: now,
                updatedAt: now,
                publishedBy: null,
                publishedAt: null,
              });
            }
            await em.flush();
            return versionWire(draft);
          });
          await recordAudit(a, a.tenantID, {
            action: "form_definition.draft_saved",
            scopePath: rootPathOf(a.grantedPaths)!,
            target: { type: "form_definition", id: out.id },
            changes: [
              { field: "key", after: out.key, class: "public" },
              { field: "version", after: out.version, class: "public" },
              { field: "fields", after: fieldCount(out.document as StoredForm), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- publish --------------------------------------------------------------------------------------

interface PublishRequest {
  key: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export const publishForm = api(
  { expose: true, auth: true, method: "PUT", path: "/forms/:key/publish" },
  async (req: PublishRequest): Promise<FormVersionWire> =>
    guard(async () => {
      const a = authorize(true);
      checkKey(req.key);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `publish:${req.key}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const draft = await draftOf(em, req.key);
            // Re-check: the document format or the target list may have changed since the save.
            const prepared = prepareDocument(draft.document, req.key, draft.version);
            if (!prepared.ok) invalid(prepared.issues);
            draft.status = "published";
            draft.document = prepared.document;
            draft.publishedBy = a.userID as never;
            draft.publishedAt = now;
            draft.updatedAt = now;
            await em.flush();
            return versionWire(draft);
          });
          await recordAudit(a, a.tenantID, {
            action: "form_definition.published",
            scopePath: rootPathOf(a.grantedPaths)!,
            target: { type: "form_definition", id: out.id },
            changes: [
              { field: "key", after: out.key, class: "public" },
              { field: "version", after: out.version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- render ---------------------------------------------------------------------------------------

interface GetPublishedRequest {
  key: string;
  /** A specific published version (an older submission); latest when omitted. */
  version?: Query<number>;
}

/** What a renderer draws: a published version only, for any member of the academy. */
export const getPublishedForm = api(
  { expose: true, auth: true, method: "GET", path: "/forms/:key" },
  async (req: GetPublishedRequest): Promise<FormVersionWire> =>
    guard(async () => {
      const a = tenantCaller();
      checkKey(req.key);
      return withTenant(await getOrm(), a, async (em) => {
        const r = await em.findOne(
          FormDefinitionRow,
          {
            formKey: req.key,
            status: "published",
            ...(req.version !== undefined ? { version: req.version } : {}),
          },
          { orderBy: { version: "desc" } },
        );
        if (!r) throw coded.notFound("forms_form_not_found", "form not found");
        return versionWire(r);
      });
    }),
);

// --- discard --------------------------------------------------------------------------------------

/** Throw the open draft away; the published versions (and their submissions) stay untouched. */
export const discardDraft = api(
  { expose: true, auth: true, method: "DELETE", path: "/forms/:key/draft" },
  async (req: PublishRequest): Promise<{ key: string; version: number }> =>
    guard(async () => {
      const a = authorize(true);
      checkKey(req.key);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `discardDraft:${req.key}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
            const draft = await draftOf(em, req.key);
            const gone = { id: draft.id as string, key: draft.formKey, version: draft.version };
            em.remove(draft);
            await em.flush();
            return gone;
          });
          await recordAudit(a, a.tenantID, {
            action: "form_definition.draft_discarded",
            scopePath: rootPathOf(a.grantedPaths)!,
            target: { type: "form_definition", id: out.id },
            changes: [
              { field: "key", before: out.key, class: "public" },
              { field: "version", before: out.version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { key: out.key, version: out.version };
        },
      );
    }),
);

// --- assignments ----------------------------------------------------------------------------------

function checkTarget(target: string): asserts target is FormSubmitTarget {
  if (!(FORM_SUBMIT_TARGETS as readonly string[]).includes(target))
    throw coded.invalidArgument("forms_not_form_target", "not a form target");
}

interface AssignRequest {
  target: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** A form with a published version whose submit target is `target`; null = no form. */
  formKey: string | null;
}

/** Choose which published form a target (registration, enrolment) asks, or none. */
export const assignForm = api(
  { expose: true, auth: true, method: "PUT", path: "/forms/targets/:target" },
  async (req: AssignRequest): Promise<{ target: string; formKey: string | null }> =>
    guard(async () => {
      const a = authorize(true);
      checkTarget(req.target);
      if (req.formKey !== null) checkKey(req.formKey);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `assign:${req.target}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the published form's existence.
          const before = await withTenant(await getOrm(), a, async (em) => {
            const cur = await em.findOne(FormAssignmentRow, { target: req.target });
            const was = cur?.formKey ?? null;
            if (req.formKey === null) {
              if (cur) {
                em.remove(cur);
                await em.flush();
              }
              return was;
            }
            const published = await em.findOne(
              FormDefinitionRow,
              { formKey: req.formKey, status: "published" },
              { orderBy: { version: "desc" } },
            );
            if (!published) throw coded.notFound("forms_form_not_found", "form not found");
            if (published.submitTarget !== req.target)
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
                target: req.target,
                formKey: req.formKey,
                updatedBy: a.userID as never,
                updatedAt: now,
              });
            await em.flush();
            return was;
          });
          await recordAudit(a, a.tenantID, {
            action: "form_definition.assigned",
            scopePath: rootPathOf(a.grantedPaths)!,
            target: { type: "form_definition", id: req.target },
            changes: [{ field: "formKey", before, after: req.formKey, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return { target: req.target, formKey: req.formKey };
        },
      );
    }),
);

// --- internal: the target's owner -----------------------------------------------------------------

/**
 * The published form a target asks right now (its latest version), or null. Internal: the
 * target's owner passes the tenant it already resolved (a public registration link has no
 * session); nothing here is reachable from outside.
 */
export const formForTarget = api(
  { expose: false, method: "POST", path: "/internal/forms/for-target" },
  async (req: { tenantId: string; target: string }): Promise<{ form: FormVersionWire | null }> =>
    guard(async () => {
      checkTarget(req.target);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const as = await em.findOne(FormAssignmentRow, { target: req.target });
        if (!as) return { form: null };
        const r = await em.findOne(
          FormDefinitionRow,
          { formKey: as.formKey, status: "published" },
          { orderBy: { version: "desc" } },
        );
        return { form: r ? versionWire(r) : null };
      });
    }),
);

interface CheckSubmissionRequest {
  tenantId: string;
  target: string;
  key: string;
  version: number;
  /** The renderer's values; validated against that version, hidden fields dropped. */
  answers: Record<string, unknown>;
}

/**
 * Validate answers against a published version of the form assigned to `target` (any published
 * version of it, so a family who opened v1 before v2 went out can still send). Answers the
 * cleaned values to store with the key and version; invalid_argument with field details when not.
 */
export const checkSubmission = api(
  { expose: false, method: "POST", path: "/internal/forms/check-submission" },
  async (req: CheckSubmissionRequest): Promise<{ answers: Record<string, unknown> }> =>
    guard(async () => {
      checkTarget(req.target);
      checkKey(req.key);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const as = await em.findOne(FormAssignmentRow, { target: req.target });
        if (!as || as.formKey !== req.key)
          throw coded.failedPrecondition(
            "forms_academy_changed_its_questions_reload",
            "The academy changed its questions. Reload and try again.",
          );
        const r = await em.findOne(FormDefinitionRow, {
          formKey: req.key,
          version: req.version,
          status: "published",
        });
        if (!r)
          throw coded.failedPrecondition(
            "forms_academy_changed_its_questions_reload",
            "The academy changed its questions. Reload and try again.",
          );
        const out = checkAnswers(r.document, req.answers);
        if (!out.ok)
          throw withCode(
            APIError.invalidArgument(out.errors[0]!.message).withDetails({
              fields: out.errors,
            }),
            "forms_invalid_argument",
          );
        return { answers: out.answers };
      });
    }),
);
