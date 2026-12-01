import { parseMrz } from "./mrz";

/** What OCR reads (ADR 0024). Identity kinds carry a machine-readable zone. */
export const OCR_DOCUMENT_KINDS = [
  "passport",
  "national_id",
  "visa",
  "certificate",
  "invoice",
  "receipt",
] as const;
export type OcrDocumentKind = (typeof OCR_DOCUMENT_KINDS)[number];

export const OCR_IDENTITY_KINDS: readonly OcrDocumentKind[] = ["passport", "national_id", "visa"];

export type OcrFieldType = "text" | "date" | "country" | "sex" | "currency" | "money";

export interface OcrFieldSpec {
  key: string;
  type: OcrFieldType;
  required: boolean;
  /** Masked (last 4) in every read but the submitter's review and the owner's one internal read. */
  sensitive?: boolean;
}

const f = (key: string, type: OcrFieldType, required = true, sensitive = false): OcrFieldSpec => ({
  key,
  type,
  required,
  ...(sensitive ? { sensitive } : {}),
});

const IDENTITY: OcrFieldSpec[] = [
  f("surname", "text"),
  f("given_names", "text"),
  f("document_number", "text", true, true),
  f("nationality", "country"),
  f("birth_date", "date"),
  f("sex", "sex", false),
  f("expiry_date", "date"),
  f("issuing_country", "country"),
];

const MONEY: OcrFieldSpec[] = [
  f("currency", "currency"),
  f("subtotal", "money", false),
  f("tax", "money", false),
  f("total", "money"),
];

export const OCR_FIELDS: Record<OcrDocumentKind, readonly OcrFieldSpec[]> = {
  passport: IDENTITY,
  national_id: [...IDENTITY, f("personal_number", "text", false, true)],
  visa: [...IDENTITY, f("visa_type", "text", false)],
  certificate: [
    f("holder_name", "text"),
    f("title", "text"),
    f("issuer", "text"),
    f("issued_on", "date"),
    f("expires_on", "date", false),
    f("reference", "text", false, true),
  ],
  invoice: [
    f("supplier_name", "text"),
    f("invoice_number", "text"),
    f("issued_on", "date"),
    f("due_on", "date", false),
    ...MONEY,
  ],
  receipt: [f("merchant_name", "text"), f("issued_on", "date"), ...MONEY],
};

/** Why a field needs a person's eye. */
export type OcrFieldIssue =
  | "missing"
  | "low_confidence"
  | "invalid_format"
  | "mrz_mismatch"
  | "mrz_check_failed"
  | "totals_mismatch";

export interface ExtractedField {
  key: string;
  /** Dates ISO `YYYY-MM-DD`, countries ISO 3166 alpha-3, money integer minor units as a string. */
  value: string | null;
  /** 0–1. A person's edit is 1. */
  confidence: number;
  source: "engine" | "mrz" | "user";
  issue?: OcrFieldIssue;
}

export type ConfidenceBand = "high" | "medium" | "low";
export const HIGH_CONFIDENCE = 0.9;

export function confidenceBand(c: number): ConfidenceBand {
  return c >= HIGH_CONFIDENCE ? "high" : c >= 0.6 ? "medium" : "low";
}

const FORMAT: Record<OcrFieldType, RegExp> = {
  text: /\S/,
  date: /^\d{4}-\d{2}-\d{2}$/,
  country: /^[A-Z]{3}$/,
  sex: /^[MFX]$/,
  currency: /^[A-Z]{3}$/,
  money: /^-?\d+$/,
};

// Check digits pin these; the visual zone is the weaker read.
const MRZ_KEYS = {
  document_number: "documentNumber",
  birth_date: "birthDate",
  expiry_date: "expiryDate",
  nationality: "nationality",
  issuing_country: "issuingState",
  sex: "sex",
  surname: "surname",
  given_names: "givenNames",
} as const;

function cross(
  fields: ExtractedField[],
  kind: OcrDocumentKind,
  mrzLines: readonly string[] | undefined,
  now: Date,
) {
  if (!OCR_IDENTITY_KINDS.includes(kind) || !mrzLines?.length) return fields;
  const mrz = parseMrz(mrzLines, now);
  if (!mrz?.valid) {
    // An unreadable or failing MRZ weakens nothing it can't vouch for, but the person must look.
    return fields.map((x) =>
      x.key === "document_number" ? { ...x, issue: x.issue ?? "mrz_check_failed" } : x,
    );
  }
  const byKey = new Map(fields.map((x) => [x.key, x]));
  for (const [key, mk] of Object.entries(MRZ_KEYS)) {
    const fromMrz = mrz[mk];
    if (!fromMrz) continue;
    const seen = byKey.get(key);
    if (!seen || seen.value == null) {
      byKey.set(key, { key, value: fromMrz, confidence: 0.99, source: "mrz" });
    } else if (seen.value.toUpperCase() === fromMrz.toUpperCase()) {
      byKey.set(key, { ...seen, confidence: Math.max(seen.confidence, 0.99) });
    } else {
      byKey.set(key, {
        ...seen,
        confidence: Math.min(seen.confidence, 0.3),
        issue: "mrz_mismatch",
      });
    }
  }
  return [...byKey.values()];
}

function totals(fields: ExtractedField[]): ExtractedField[] {
  const v = (k: string) => fields.find((x) => x.key === k)?.value;
  const [sub, tax, total] = [v("subtotal"), v("tax"), v("total")];
  if (sub == null || tax == null || total == null) return fields;
  if (![sub, tax, total].every((s) => FORMAT.money.test(s))) return fields;
  if (Number(sub) + Number(tax) === Number(total)) return fields;
  return fields.map((x) => (x.key === "total" ? { ...x, issue: x.issue ?? "totals_mismatch" } : x));
}

/**
 * The pipeline the service runs on an engine result: keep only this kind's fields, cross-check the
 * MRZ, check totals and formats. Pure; the result is what the review sheet shows.
 */
export function processExtraction(
  kind: OcrDocumentKind,
  raw: { fields: readonly ExtractedField[]; mrzLines?: readonly string[] },
  now: Date = new Date(),
): ExtractedField[] {
  const specs = OCR_FIELDS[kind];
  const known = raw.fields.filter((x) => specs.some((s) => s.key === x.key));
  const crossed = totals(cross(known, kind, raw.mrzLines, now));
  return specs.map((spec) => {
    const x = crossed.find((c) => c.key === spec.key) ?? {
      key: spec.key,
      value: null,
      confidence: 0,
      source: "engine" as const,
    };
    const value = x.value?.trim() || null;
    if (x.issue) return { ...x, value };
    if (value == null) return spec.required ? { ...x, value, issue: "missing" } : { ...x, value };
    if (!FORMAT[spec.type].test(value)) return { ...x, value, issue: "invalid_format" };
    if (x.source !== "user" && x.confidence < HIGH_CONFIDENCE)
      return { ...x, value, issue: "low_confidence" };
    return { ...x, value };
  });
}

/** A person's edit: trusted, re-validated for format only. */
export function editField(
  kind: OcrDocumentKind,
  key: string,
  value: string | null,
): ExtractedField {
  const spec = OCR_FIELDS[kind].find((s) => s.key === key);
  if (!spec) throw new Error(`unknown field ${key} for ${kind}`);
  const v = value?.trim() || null;
  const issue: OcrFieldIssue | undefined =
    v == null
      ? spec.required
        ? "missing"
        : undefined
      : FORMAT[spec.type].test(v)
        ? undefined
        : "invalid_format";
  return { key, value: v, confidence: 1, source: "user", ...(issue ? { issue } : {}) };
}

export interface OcrReview {
  attention: { key: string; issue: OcrFieldIssue }[];
  canConfirm: boolean;
}

/**
 * Identity kinds confirm only with every flag resolved (by an edit). Other kinds block only on a
 * missing required field or a bad format: the person looking at the sheet is the check.
 */
export function reviewState(kind: OcrDocumentKind, fields: readonly ExtractedField[]): OcrReview {
  const attention = fields.flatMap((x) => (x.issue ? [{ key: x.key, issue: x.issue }] : []));
  const blocking = OCR_IDENTITY_KINDS.includes(kind)
    ? attention
    : attention.filter((a) => a.issue === "missing" || a.issue === "invalid_format");
  return { attention, canConfirm: blocking.length === 0 };
}

/** Job lifecycle. OCR never writes a product record; the owner reads a confirmed job. */
export const OCR_JOB_STATUSES = [
  "queued",
  "processing",
  "needs_review",
  "confirmed",
  "discarded",
  "failed",
  "expired",
] as const;
export type OcrJobStatus = (typeof OCR_JOB_STATUSES)[number];

const NEXT: Record<OcrJobStatus, readonly OcrJobStatus[]> = {
  queued: ["processing", "discarded"],
  processing: ["needs_review", "failed"],
  needs_review: ["confirmed", "discarded", "expired"],
  failed: ["queued", "discarded"],
  confirmed: [],
  discarded: [],
  expired: [],
};

export function canTransitionOcrJob(from: OcrJobStatus, to: OcrJobStatus): boolean {
  return NEXT[from].includes(to);
}

/** Days after a terminal status before extracted values are purged. */
export const OCR_FIELD_RETENTION_DAYS = 30;
/** Days a job waits in review before it expires. */
export const OCR_REVIEW_WINDOW_DAYS = 7;

/** Versioned event (`encore.dev/pubsub`): ids only, never a field value. */
export interface OcrExtractionConfirmedEvent {
  name: "ocr.extraction-confirmed";
  version: 1;
  tenantId: string;
  jobId: string;
  kind: OcrDocumentKind;
  correlationId: string;
  occurredAt: string;
}
