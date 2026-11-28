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

// --- checklists (IN-10, one checklist engine; ./checklist.ts checks the document) ------------------

/** When an item or a module applies: `facility` + `present`, `sport`, or `kind` (of visit). */
export interface ChecklistConditionWire {
  /** facility | sport | visit_kind */
  fact: string;
  facility?: string;
  present?: boolean;
  sport?: string;
  kind?: string;
}

/** One item of a checklist module; the shape `@academorix/oversight-api` reads as `ChecklistPackItem`. */
export interface ChecklistItemWire {
  key: string;
  section: string;
  text: LocalizedText;
  guidance?: LocalizedText;
  /** Dotted; its first part is the pillar. */
  standardKey: string;
  clause?: string;
  /** outcome | yes_no | choice | multi_choice | number | text | note | date | photo | video | voice | count | stopwatch | sample | on_file | scan | signature */
  type: string;
  options?: { id: string; label: LocalizedText; countsAsNotMet?: boolean }[];
  /** yes | no */
  notMetWhen?: string;
  range?: { min?: number; max?: number; unit: string };
  pastDateIsNotMet?: boolean;
  /** coaches | first_aiders | equipment | exits | adults_on_duty */
  countOf?: string;
  maxMs?: number;
  /** source: staff_files | equipment_checks | session_registers */
  sample?: { source: string; size: number };
  /** when: never | always | when_not_met; types: photo | video | voice */
  evidence: { when: string; types: string[]; max: number };
  /** critical | major | minor */
  severity: string;
  replyDays?: number;
  replyHours?: number;
  gate: boolean;
  pillar: string;
  weight: number;
  onFile: boolean;
  onFileKey?: string;
  condition?: ChecklistConditionWire;
}

/** A checklist module document on the wire. */
export interface ChecklistDocumentWire {
  format: number;
  /** Always `checklist`. */
  kind: string;
  key: string;
  version: number;
  title: LocalizedText;
  /** core | sport | facility | kind */
  source: string;
  sport?: string;
  facility?: string;
  visitKind?: string;
  appliesWhen?: ChecklistConditionWire;
  items: ChecklistItemWire[];
}

export interface ChecklistVersionWire {
  id: string;
  key: string;
  version: number;
  /** draft | published */
  status: string;
  document: ChecklistDocumentWire;
  /** sha256 of the published document's canonical JSON; null for a draft. */
  contentHash: string | null;
  updatedAt: string;
  publishedAt: string | null;
}

export interface ChecklistSummaryWire {
  key: string;
  title: LocalizedText;
  /** core | sport | facility | kind */
  source: string;
  /** Items in the latest version (the draft when there is one). */
  items: number;
  publishedVersion: number | null;
  publishedAt: string | null;
  contentHash: string | null;
  draftVersion: number | null;
  draftUpdatedAt: string | null;
}

export interface SaveChecklistDraftRequest {
  key: string;
  idempotencyKey: Header<"Idempotency-Key">;
  /** The whole checklist; `key`, `version` and `kind` are set by the server. */
  document: ChecklistDocumentWire;
}
