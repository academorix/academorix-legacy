// Academorix file contract:
// Purpose: Amazon Textract adapter (AnalyzeID, AnalyzeExpense, AnalyzeDocument queries, SigV4 over fetch) that returns contract field keys only, with amounts in integer minor units.
// Boundary: what textract.driver declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import {
  amountToMinor,
  currencyExponent,
  type DocumentExtractionProvider,
  type ExtractedField,
  type OcrDocumentKind,
  type ProviderExtraction,
} from "@academorix/domain";

import { amzDate, sha256Hex, signV4 } from "../../../../../../lib/sigv4";

/*
 * The Amazon Textract adapter (ADR 0024 decision 2): `AnalyzeID` for passports / ID cards / visas,
 * `AnalyzeExpense` for invoices and receipts, `AnalyzeDocument` with queries for certificates. JSON
 * over SigV4 `fetch`, no SDK. It returns Academorix field keys with a 0–1 confidence and never the
 * Textract payload; nationality, issuing country and sex come from the MRZ (`processExtraction`).
 * Errors carry the action, HTTP status and Textract error type only, never document content.
 */

export interface TextractTarget {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

type Json = Record<string, unknown>;
type Send = (url: string, init: RequestInit) => Promise<Response>;

const pct = (c: unknown) => (typeof c === "number" ? Math.max(0, Math.min(1, c / 100)) : 0);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);

/** Below the review threshold: a date we had to reinterpret is always shown to the person. */
const REINTERPRETED = 0.8;

const realDate = (y: number, m: number, d: number): string | null => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
};

/**
 * A printed date → ISO `YYYY-MM-DD` and whether we had to guess its order. Numeric dates are read
 * day-first (the UAE / GCC convention).
 * shortcut: day-first is assumed for `03/04/2026`, the review sheet catches a US-format document.
 */
export function parseDate(raw: string): { iso: string; guessed: boolean } | null {
  const s = raw.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) {
    const iso = realDate(+m[1]!, +m[2]!, +m[3]!);
    return iso ? { iso, guessed: false } : null;
  }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!;
    const iso = realDate(y, +m[2]!, +m[1]!);
    return iso ? { iso, guessed: true } : null;
  }
  if (/[a-z]/i.test(s)) {
    const t = Date.parse(s.replace(/(\d)(st|nd|rd|th)\b/gi, "$1"));
    if (Number.isNaN(t)) return null;
    const d = new Date(t);
    const iso = realDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
    return iso ? { iso, guessed: true } : null;
  }
  return null;
}

/**
 * A printed amount → integer minor units as a string, or null. The last `.` or `,` followed by
 * one or two digits is the decimal separator; three digits only after a `.` in a three-decimal
 * currency (BHD / KWD / OMR / JOD), otherwise they are thousands (`1,234`).
 */
export function parseAmount(raw: string, currency: string): string | null {
  const neg = /^\(.*\)$|^-|-$/.test(raw.trim());
  const s = raw.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;
  const sep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  const tail = sep >= 0 ? s.slice(sep + 1) : "";
  const decimal =
    (tail.length >= 1 && tail.length <= 2) ||
    (tail.length === 3 && s[sep] === "." && currencyExponent(currency) === 3);
  const whole = (decimal ? s.slice(0, sep) : s).replace(/[.,]/g, "");
  const normal = `${neg ? "-" : ""}${whole || "0"}${decimal ? `.${tail}` : ""}`;
  const minor = amountToMinor(normal, currency);
  return minor == null ? null : String(minor);
}

const dateField = (key: string, raw: string, confidence: number): ExtractedField => {
  const d = parseDate(raw);
  // An unreadable date is passed through as printed so the review flags `invalid_format`.
  if (!d) return { key, value: raw, confidence, source: "engine" };
  return {
    key,
    value: d.iso,
    confidence: d.guessed ? Math.min(confidence, REINTERPRETED) : confidence,
    source: "engine",
  };
};

/** Keeps the most confident read of each key. */
function best(fields: ExtractedField[]): ExtractedField[] {
  const by = new Map<string, ExtractedField>();
  for (const f of fields) {
    const seen = by.get(f.key);
    if (!seen || f.confidence > seen.confidence) by.set(f.key, f);
  }
  return [...by.values()];
}

// AnalyzeID field types → contract keys (dates come normalised).
const ID_KEYS: Record<string, string> = {
  LAST_NAME: "surname",
  DOCUMENT_NUMBER: "document_number",
  DATE_OF_BIRTH: "birth_date",
  EXPIRATION_DATE: "expiry_date",
};

export function fromAnalyzeId(res: Json): ProviderExtraction {
  const doc = arr(res.IdentityDocuments)[0];
  const fields: ExtractedField[] = [];
  const given: { text: string; confidence: number }[] = [];
  let mrzLines: string[] | undefined;
  for (const f of arr(doc?.IdentityDocumentFields)) {
    const type = text((f.Type as Json | undefined)?.Text);
    const vd = (f.ValueDetection as Json | undefined) ?? {};
    const value = text(vd.Text);
    const confidence = pct(vd.Confidence);
    if (!value) continue;
    if (type === "MRZ_CODE") {
      // MRZ lines hold no spaces (the filler is `<`), so any whitespace separates lines.
      mrzLines = value.split(/\s+/).filter(Boolean);
    } else if (type === "FIRST_NAME" || type === "MIDDLE_NAME") {
      given.push({ text: value, confidence });
    } else if (ID_KEYS[type]) {
      const key = ID_KEYS[type]!;
      const normal = text((vd.NormalizedValue as Json | undefined)?.Value);
      if (!key.endsWith("_date")) fields.push({ key, value, confidence, source: "engine" });
      else if (normal)
        fields.push({ key, value: normal.slice(0, 10), confidence, source: "engine" });
      else fields.push(dateField(key, value, confidence));
    }
  }
  if (given.length)
    fields.push({
      key: "given_names",
      value: given.map((g) => g.text).join(" "),
      confidence: Math.min(...given.map((g) => g.confidence)),
      source: "engine",
    });
  return mrzLines?.length ? { fields: best(fields), mrzLines } : { fields: best(fields) };
}

const EXPENSE_KEYS = (kind: OcrDocumentKind): Record<string, string> => ({
  VENDOR_NAME: kind === "invoice" ? "supplier_name" : "merchant_name",
  ...(kind === "invoice" ? { INVOICE_RECEIPT_ID: "invoice_number", DUE_DATE: "due_on" } : {}),
  INVOICE_RECEIPT_DATE: "issued_on",
  SUBTOTAL: "subtotal",
  TAX: "tax",
  TOTAL: "total",
});
const MONEY_KEYS = new Set(["subtotal", "tax", "total"]);

export function fromAnalyzeExpense(res: Json, kind: OcrDocumentKind): ProviderExtraction {
  const keys = EXPENSE_KEYS(kind);
  const summary = arr(arr(res.ExpenseDocuments)[0]?.SummaryFields);
  // The currency first: every amount's minor units depend on it.
  const currencies = summary
    .map((f) => f.Currency as Json | undefined)
    .filter((c): c is Json => /^[A-Z]{3}$/.test(text(c?.Code).toUpperCase()))
    .map((c) => ({ code: text(c.Code).toUpperCase(), confidence: pct(c.Confidence) }))
    .sort((a, b) => b.confidence - a.confidence);
  const currency = currencies[0];
  const fields: ExtractedField[] = currency
    ? [{ key: "currency", value: currency.code, confidence: currency.confidence, source: "engine" }]
    : [];
  for (const f of summary) {
    const key = keys[text((f.Type as Json | undefined)?.Text)];
    const vd = (f.ValueDetection as Json | undefined) ?? {};
    const value = text(vd.Text);
    if (!key || !value) continue;
    const confidence = pct(vd.Confidence);
    if (MONEY_KEYS.has(key)) {
      const minor = parseAmount(value, currency?.code ?? "");
      // Without a currency the minor units are a guess: keep the read but make the person look.
      const c = currency ? confidence : Math.min(confidence, REINTERPRETED);
      fields.push({ key, value: minor ?? value, confidence: c, source: "engine" });
    } else if (key === "issued_on" || key === "due_on") {
      fields.push(dateField(key, value, confidence));
    } else {
      fields.push({ key, value, confidence, source: "engine" });
    }
  }
  return { fields: best(fields) };
}

/** Certificate queries (AnalyzeDocument QUERIES); the alias is the contract key. */
export const CERTIFICATE_QUERIES: readonly { Alias: string; Text: string }[] = [
  { Alias: "holder_name", Text: "Who is this certificate awarded to?" },
  { Alias: "title", Text: "What is the title of this certificate?" },
  { Alias: "issuer", Text: "Which organisation issued this certificate?" },
  { Alias: "issued_on", Text: "What is the date of issue?" },
  { Alias: "expires_on", Text: "What is the expiry date?" },
  { Alias: "reference", Text: "What is the certificate number?" },
];

export function fromQueries(res: Json): ProviderExtraction {
  const blocks = arr(res.Blocks);
  const results = new Map(
    blocks.filter((b) => b.BlockType === "QUERY_RESULT").map((b) => [text(b.Id), b] as const),
  );
  const fields: ExtractedField[] = [];
  for (const q of blocks.filter((b) => b.BlockType === "QUERY")) {
    const key = text((q.Query as Json | undefined)?.Alias);
    if (!CERTIFICATE_QUERIES.some((c) => c.Alias === key)) continue;
    const ids = arr(q.Relationships)
      .filter((r) => r.Type === "ANSWER")
      .flatMap((r) => (Array.isArray(r.Ids) ? (r.Ids as unknown[]).map(text) : []));
    for (const id of ids) {
      const r = results.get(id);
      const value = text(r?.Text);
      if (!value) continue;
      const confidence = pct(r?.Confidence);
      fields.push(
        key === "issued_on" || key === "expires_on"
          ? dateField(key, value, confidence)
          : { key, value, confidence, source: "engine" },
      );
    }
  }
  return { fields: best(fields) };
}

const ACTION: Record<OcrDocumentKind, "AnalyzeID" | "AnalyzeExpense" | "AnalyzeDocument"> = {
  passport: "AnalyzeID",
  national_id: "AnalyzeID",
  visa: "AnalyzeID",
  invoice: "AnalyzeExpense",
  receipt: "AnalyzeExpense",
  certificate: "AnalyzeDocument",
};

function requestBody(kind: OcrDocumentKind, base64: string): Json {
  switch (ACTION[kind]) {
    case "AnalyzeID":
      return { DocumentPages: [{ Bytes: base64 }] };
    case "AnalyzeExpense":
      return { Document: { Bytes: base64 } };
    case "AnalyzeDocument":
      return {
        Document: { Bytes: base64 },
        FeatureTypes: ["QUERIES"],
        QueriesConfig: { Queries: CERTIFICATE_QUERIES },
      };
  }
}

export function textractProvider(
  t: TextractTarget,
  send: Send = (url, init) => fetch(url, init),
  now: () => Date = () => new Date(),
): DocumentExtractionProvider {
  return {
    key: "textract",
    supports: (kind) => kind in ACTION,
    async extract({ kind, bytes }) {
      const action = ACTION[kind];
      const host = `textract.${t.region}.amazonaws.com`;
      const body = JSON.stringify(requestBody(kind, Buffer.from(bytes).toString("base64")));
      const payloadHash = sha256Hex(body);
      const headers: Record<string, string> = {
        host,
        "content-type": "application/x-amz-json-1.1",
        "x-amz-date": amzDate(now()),
        "x-amz-target": `Textract.${action}`,
      };
      const authorization = signV4({
        method: "POST",
        path: "/",
        query: "",
        headers,
        payloadHash,
        region: t.region,
        accessKeyId: t.accessKeyId,
        secretAccessKey: t.secretAccessKey,
        service: "textract",
      });
      const { host: _host, ...sent } = headers;
      const r = await send(`https://${host}/`, {
        method: "POST",
        headers: { ...sent, authorization },
        body,
        signal: AbortSignal.timeout(30_000),
      });
      const json = (await r.json().catch(() => ({}))) as Json;
      if (!r.ok) {
        // `__type` is e.g. "…#UnsupportedDocumentException"; the message is never logged.
        const type = text(json.__type).split("#").pop() ?? "";
        throw new Error(`textract ${action} ${r.status} ${type}`.trim());
      }
      if (action === "AnalyzeID") return fromAnalyzeId(json);
      if (action === "AnalyzeExpense") return fromAnalyzeExpense(json, kind);
      return fromQueries(json);
    },
  };
}
