/*
 * Academy-authored forms (services/platform/forms, ADR 0027, row 12.37). The document is the
 * `@academorix/forms/stored` StoredForm; screens compile it with `formFromStored` and draw it with
 * the existing web / native renderers. Listing and drafts need `settings.tenant.view`, saving and
 * publishing `settings.tenant.edit` (the server checks). `publishedForm` answers a published
 * version only, so a draft never reaches a family.
 */

/** `{ en: "Name", ar: "الاسم" }`. */
import type { Idempotent } from "../core/idempotency";

export type FormLocalizedText = Record<string, string>;

export type FormFieldKind =
  | "text"
  | "textarea"
  | "email"
  | "phone"
  | "number"
  | "date"
  | "select"
  | "multiselect"
  | "switch";

export type FormRuleOp = "equals" | "notEquals" | "in" | "filled" | "empty";

/** The closed list the service accepts; the owning service checks it again on submit. */
export const FORM_SUBMIT_TARGETS = ["people.registration", "enrollment.application"] as const;
export type FormSubmitTarget = (typeof FORM_SUBMIT_TARGETS)[number];

export type FormRuleValue = string | number | boolean;

export interface FormFieldDoc {
  key: string;
  kind: FormFieldKind;
  label: FormLocalizedText;
  description?: FormLocalizedText;
  placeholder?: FormLocalizedText;
  required?: boolean;
  options?: { id: string; label: FormLocalizedText }[];
  validation?: { minLength?: number; maxLength?: number; min?: number; max?: number };
  visibleWhen?: { field: string; op: FormRuleOp; value?: FormRuleValue | FormRuleValue[] };
}

export interface FormDocument {
  format: number;
  key: string;
  version: number;
  title: FormLocalizedText;
  sections: {
    id: string;
    title: FormLocalizedText;
    description?: FormLocalizedText;
    fields: FormFieldDoc[];
  }[];
  submit: { target: FormSubmitTarget };
}

export interface FormVersion {
  id: string;
  key: string;
  version: number;
  status: "draft" | "published";
  document: FormDocument;
  updatedAt: string;
  publishedAt: string | null;
}

export interface FormSummary {
  key: string;
  title: FormLocalizedText;
  submitTarget: FormSubmitTarget;
  publishedVersion: number | null;
  publishedAt: string | null;
  draftVersion: number | null;
  draftUpdatedAt: string | null;
}

/** Which form a submission target asks (Settings → Forms); a target with no row asks none. */
export interface FormAssignment {
  target: FormSubmitTarget;
  formKey: string;
}

export interface FormsApi {
  /** `GET /forms` — every form key with its latest published version and open draft. */
  forms(): Promise<{ items: FormSummary[]; assignments: FormAssignment[] }>;
  /** `GET /forms/:key/draft` — the open draft; `not_found` when there is none. */
  formDraft(key: string): Promise<FormVersion>;
  /** `PUT /forms/:key/draft` — the whole document; the server sets `key` and `version`. */
  saveFormDraft(input: Idempotent & { key: string; document: FormDocument }): Promise<FormVersion>;
  /** `PUT /forms/:key/publish` — the open draft becomes the published version. */
  publishForm(input: Idempotent & { key: string }): Promise<FormVersion>;
  /** `DELETE /forms/:key/draft` — throw the open draft away; published versions stay. */
  discardFormDraft(input: Idempotent & { key: string }): Promise<{ key: string; version: number }>;
  /** `PUT /forms/targets/:target` — use a published form for a target, or none (`null`). */
  assignForm(
    input: Idempotent & { target: FormSubmitTarget; formKey: string | null },
  ): Promise<{ target: FormSubmitTarget; formKey: string | null }>;
  /** `GET /forms/:key` — a published version for a renderer (latest when `version` is omitted). */
  publishedForm(query: { key: string; version?: number }): Promise<FormVersion>;
}
