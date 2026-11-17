// Academorix file contract:
// Purpose: wire, part of this unit.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { Header, Query } from "encore.dev/api";

/*
 * The wire types of the forms service: what the typed client and the console see. Types only, no
 * logic. The generated `api.ts` names the request and response types from here.
 */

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

export interface SaveDraftRequest {
  key: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The whole document; `key` and `version` are set by the server. */
  document: FormDocumentWire;
}

export interface PublishRequest {
  key: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface GetPublishedRequest {
  key: string;
  /** A specific published version (an older submission); latest when omitted. */
  version?: Query<number>;
}

export interface AssignRequest {
  target: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** A form with a published version whose submit target is `target`; null = no form. */
  formKey: string | null;
}

export interface CheckSubmissionRequest {
  tenantId: string;
  target: string;
  key: string;
  version: number;
  /** The renderer's values; validated against that version, hidden fields dropped. */
  answers: Record<string, unknown>;
}
