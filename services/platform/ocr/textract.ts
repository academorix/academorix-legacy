import { createHash } from "node:crypto";

import {
  currencyExponent,
  type DocumentExtractionProvider,
  type ExtractedField,
  type OcrDocumentKind,
  type ProviderExtraction,
} from "@academorix/domain";

import { signV4 } from "../files/s3";

/*
 * The Amazon Textract adapter (ADR 0024 decision 2): AnalyzeID for passports, ID cards and visas,
 * AnalyzeExpense for invoices and receipts, AnalyzeDocument queries for certificates. SigV4 over
 * `fetch` (no SDK), eu-west-1. It returns contract field keys with a 0–1 confidence only: the raw
 * Textract payload never leaves this file, and the portrait / face on an ID is never asked for.
 * `processExtraction` (run by the caller) does the MRZ cross-check, totals and format checks.
 */

export interface TextractCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Synchronous Textract reads these (PDF: one page). Anything else ends `engine_error`. */
const SUPPORTED_TYPES = ["image/jpeg", "image/png", "image/tiff", "application/pdf"];

const IDENTITY_KINDS: readonly OcrDocumentKind[] = ["passport", "national_id", "visa"];

const CERTIFICATE_QUERIES: Record<string, string> = {
  holder_name: "Who is this certificate awarded to?",
  title: "What is the title of the certificate or qualification?",
  issuer: "Which organisation issued this certificate?",
  issued_on: "What is the date of issue?",
  expires_on: "What is the expiry date?",
  reference: "What is the certificate number or reference?",
};

// --- response shapes (only what is read) ---

interface Detection {
  Text?: string;
  Confidence?: number;
  NormalizedValue?: { Value?: string; ValueType?: string };
}
interface AnalyzeIdResponse {
  IdentityDocuments?: {
    IdentityDocumentFields?: { Type?: { Text?: string }; ValueDetection?: Detection }[];
  }[];
}
interface AnalyzeExpenseResponse {
  ExpenseDocuments?: {
    SummaryFields?: {
      Type?: { Text?: string; Confidence?: number };
      ValueDetection?: Detection;
      Currency?: { Code?: string; Confidence?: number };
    }[];
  }[];
}
interface Block {
  Id?: string;
  BlockType?: string;
  Text?: string;
  Confidence?: number;
  Query?: { Alias?: string };
  Relationships?: { Type?: string; Ids?: string[] }[];
}
interface AnalyzeDocumentResponse {
  Blocks?: Block[];
}

// --- value normalisation ---

const conf = (c: number | undefined) => Math.max(0, Math.min(1, (c ?? 0) / 100));

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/**
 * A printed date as ISO `YYYY-MM-DD`, or the text unchanged (the review sheet then flags it as an
 * invalid format for a person to fix). Numeric dates read day-first, as printed in the UAE / GCC.
 */
export function isoDate(text: string): string {
  const t = text.trim().toUpperCase();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  m = /^(\d{1,2})[-/. ]([A-Z]{3})[A-Z]*[-/., ]+(\d{4})$/.exec(t);
  const month = m ? MONTHS.indexOf(m[2]!) + 1 : 0;
  if (m && month) return `${m[3]}-${String(month).padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return text.trim();
}

/**
 * A printed amount as integer minor units (a string), or null when it isn't a number. The last
 * `.` or `,` followed by the currency's minor digits (or one digit) is the decimal mark; every other
 * separator is grouping. Never a float.
 */
export function minorUnits(text: string, currency: string): string | null {
  const exp = currencyExponent(currency);
  const neg = /^\s*-|\(.*\)/.test(text);
  const s = text.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;
  // One digit after the mark ("12.5") is a decimal too: grouping is always three digits.
  const dec = exp > 0 ? new RegExp(`[.,](\\d{${exp}}|\\d)$`).exec(s) : null;
  const major = (dec ? s.slice(0, dec.index) : s).replace(/[.,]/g, "") || "0";
  const minor = dec ? dec[1]!.padEnd(exp, "0") : "0".repeat(exp);
  const v = BigInt(major + minor).toString();
  return neg && v !== "0" ? `-${v}` : v;
}

// --- mapping ---

function identityFields(r: AnalyzeIdResponse): ProviderExtraction {
  const doc = r.IdentityDocuments?.[0]?.IdentityDocumentFields ?? [];
  const by = new Map<string, Detection>();
  for (const x of doc) {
    const type = x.Type?.Text;
    if (type && x.ValueDetection?.Text?.trim()) by.set(type, x.ValueDetection);
  }
  const fields: ExtractedField[] = [];
  const put = (key: string, d: Detection | undefined, value = d?.Text?.trim()) => {
    if (d && value) fields.push({ key, value, confidence: conf(d.Confidence), source: "engine" });
  };
  const date = (key: string, type: string) => {
    const d = by.get(type);
    const n = d?.NormalizedValue?.ValueType === "Date" ? d.NormalizedValue.Value : undefined;
    put(key, d, d && (n ? n.slice(0, 10) : isoDate(d.Text ?? "")));
  };

  put("surname", by.get("LAST_NAME"));
  const first = by.get("FIRST_NAME");
  const middle = by.get("MIDDLE_NAME");
  if (first) {
    const given = [first.Text, middle?.Text]
      .map((s) => s?.trim())
      .filter(Boolean)
      .join(" ");
    const c = Math.min(first.Confidence ?? 0, middle?.Confidence ?? 100);
    put("given_names", { Text: given, Confidence: c });
  }
  put("document_number", by.get("DOCUMENT_NUMBER"));
  date("birth_date", "DATE_OF_BIRTH");
  date("expiry_date", "EXPIRATION_DATE");
  // Nationality, issuing country and sex come from the MRZ, whose check digits vouch for them.
  const mrzLines = (by.get("MRZ_CODE")?.Text ?? "")
    .split(/\s+/)
    .map((l) => l.trim().toUpperCase())
    .filter((l) => l.length >= 30 && /^[A-Z0-9<]+$/.test(l));
  return mrzLines.length ? { fields, mrzLines } : { fields };
}

const EXPENSE_KEYS: Record<string, readonly string[]> = {
  supplier_name: ["VENDOR_NAME"],
  merchant_name: ["VENDOR_NAME"],
  invoice_number: ["INVOICE_RECEIPT_ID"],
  issued_on: ["INVOICE_RECEIPT_DATE", "ORDER_DATE"],
  due_on: ["DUE_DATE"],
  subtotal: ["SUBTOTAL"],
  tax: ["TAX"],
  total: ["TOTAL", "AMOUNT_PAID", "AMOUNT_DUE"],
};
const MONEY_KEYS = new Set(["subtotal", "tax", "total"]);
const DATE_KEYS = new Set(["issued_on", "due_on"]);

function expenseFields(r: AnalyzeExpenseResponse, kind: OcrDocumentKind): ProviderExtraction {
  const summary = r.ExpenseDocuments?.[0]?.SummaryFields ?? [];
  // The most confident read per Textract type.
  const best = new Map<string, (typeof summary)[number]>();
  for (const x of summary) {
    const t = x.Type?.Text;
    if (!t || !x.ValueDetection?.Text?.trim()) continue;
    const seen = best.get(t);
    if (!seen || (x.ValueDetection.Confidence ?? 0) > (seen.ValueDetection?.Confidence ?? 0))
      best.set(t, x);
  }
  const currencyRead = [...best.values()].find((x) => x.Currency?.Code);
  const currency = currencyRead?.Currency?.Code?.toUpperCase();
  const fields: ExtractedField[] = [];
  if (currency && /^[A-Z]{3}$/.test(currency))
    fields.push({
      key: "currency",
      value: currency,
      confidence: conf(currencyRead!.Currency!.Confidence),
      source: "engine",
    });

  for (const [key, types] of Object.entries(EXPENSE_KEYS)) {
    if (kind === "invoice" ? key === "merchant_name" : key === "supplier_name") continue;
    const hit = types.map((t) => best.get(t)).find(Boolean);
    const d = hit?.ValueDetection;
    if (!d?.Text) continue;
    let value: string | null = d.Text.trim();
    let confidence = conf(d.Confidence);
    if (MONEY_KEYS.has(key)) {
      // Without a currency the minor digits are a guess: kept, but below the review bar.
      value = minorUnits(value, currency ?? "AED");
      if (!currency) confidence = Math.min(confidence, 0.5);
    } else if (DATE_KEYS.has(key)) value = isoDate(value);
    if (value != null) fields.push({ key, value, confidence, source: "engine" });
  }
  return { fields };
}

function certificateFields(r: AnalyzeDocumentResponse): ProviderExtraction {
  const blocks = r.Blocks ?? [];
  const byId = new Map(blocks.map((b) => [b.Id, b]));
  const fields: ExtractedField[] = [];
  for (const q of blocks) {
    const key = q.BlockType === "QUERY" ? q.Query?.Alias : undefined;
    if (!key || !(key in CERTIFICATE_QUERIES)) continue;
    const answers = (q.Relationships ?? [])
      .filter((rel) => rel.Type === "ANSWER")
      .flatMap((rel) => rel.Ids ?? [])
      .map((id) => byId.get(id))
      .filter((b): b is Block => !!b?.Text?.trim());
    const a = answers.sort((x, y) => (y.Confidence ?? 0) - (x.Confidence ?? 0))[0];
    if (!a) continue;
    const text = a.Text!.trim();
    const value = key === "issued_on" || key === "expires_on" ? isoDate(text) : text;
    fields.push({ key, value, confidence: conf(a.Confidence), source: "engine" });
  }
  return { fields };
}

// --- transport ---

async function call<T>(
  creds: TextractCredentials,
  target: "AnalyzeID" | "AnalyzeExpense" | "AnalyzeDocument",
  payload: unknown,
  fetchImpl: Fetch,
  now: Date,
): Promise<T> {
  const region = creds.region ?? "eu-west-1";
  const host = `textract.${region}.amazonaws.com`;
  const body = JSON.stringify(payload);
  const payloadHash = createHash("sha256").update(body).digest("hex");
  const headers: Record<string, string> = {
    "content-type": "application/x-amz-json-1.1",
    host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": now
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}/, ""),
    "x-amz-target": `Textract.${target}`,
  };
  const authorization = signV4({
    method: "POST",
    path: "/",
    query: "",
    headers,
    payloadHash,
    region,
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    service: "textract",
  });
  const { host: _host, ...sent } = headers;
  const r = await fetchImpl(`https://${host}/`, {
    method: "POST",
    headers: { ...sent, authorization },
    body,
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) {
    // The AWS error type only (e.g. AccessDeniedException); never the document or a value.
    const type = ((await r.json().catch(() => ({}))) as { __type?: string }).__type ?? "";
    throw new Error(`textract ${target} ${r.status} ${type.split("#").pop() ?? ""}`.trim());
  }
  return (await r.json()) as T;
}

export function textractProvider(
  creds: TextractCredentials,
  fetchImpl: Fetch = fetch,
  clock: () => Date = () => new Date(),
): DocumentExtractionProvider {
  return {
    key: "textract",
    supports: () => true,
    async extract({ kind, bytes, contentType }) {
      if (!SUPPORTED_TYPES.includes(contentType.toLowerCase()))
        throw new Error(`textract: unsupported content type ${contentType}`);
      const Bytes = Buffer.from(bytes).toString("base64");
      if (IDENTITY_KINDS.includes(kind))
        return identityFields(
          await call<AnalyzeIdResponse>(
            creds,
            "AnalyzeID",
            { DocumentPages: [{ Bytes }] },
            fetchImpl,
            clock(),
          ),
        );
      if (kind === "invoice" || kind === "receipt")
        return expenseFields(
          await call<AnalyzeExpenseResponse>(
            creds,
            "AnalyzeExpense",
            { Document: { Bytes } },
            fetchImpl,
            clock(),
          ),
          kind,
        );
      return certificateFields(
        await call<AnalyzeDocumentResponse>(
          creds,
          "AnalyzeDocument",
          {
            Document: { Bytes },
            FeatureTypes: ["QUERIES"],
            QueriesConfig: {
              Queries: Object.entries(CERTIFICATE_QUERIES).map(([Alias, Text]) => ({
                Text,
                Alias,
              })),
            },
          },
          fetchImpl,
          clock(),
        ),
      );
    },
  };
}
