/**
 * Opening a child's document (ACA-3225; boards DocumentCheck section 2 and RegistrationMapP1
 * "How sensitive values are shown"): staff say why before the file shows, and the view goes to
 * the child's access log, which the guardians read, with the staff member's name, the time and
 * the reason. The file then opens through a private link that lasts five minutes. The pure part;
 * no I/O.
 *
 * The reason is one of a closed list. The line the family reads is built here from that list,
 * never from free text alone: "Other reason" needs a few words of its own, which are cleaned
 * (control and formatting characters dropped, quotes straightened, whitespace collapsed), capped
 * and shown in quotes after a fixed label, so a family never reads a staff member's words as the
 * academy's official reason (the medical read's rule, F-11). English: the access log is stored in
 * English.
 */
import { DOCUMENT_TYPES, type DocumentType } from "../people/athletes";
import type { AccessResource } from "../safety/access-log";

/** Why a staff member opens a child's document (the board's three choices). */
export type DocumentOpenReason = "checking_upload" | "family_asked" | "other";

/** The choices in the order the dialog shows them. */
export const DOCUMENT_OPEN_REASONS = [
  "checking_upload",
  "family_asked",
  "other",
] as const satisfies readonly DocumentOpenReason[];

/** Longest note kept with "Other reason", in characters (code points). */
export const DOCUMENT_OPEN_NOTE_MAX = 120;

/** Fewest characters an "Other reason" note needs, once cleaned. */
export const DOCUMENT_OPEN_NOTE_MIN = 3;

/**
 * The request header that carries the "Other reason" note (ACA-3225 p2). Never the query string:
 * a URL reaches logs (the edge, proxies, the browser's history), a header does not. A header
 * carries Latin-1 only and the note may be in any of the fifteen languages, so the value is
 * percent-encoded UTF-8 (`encodeDocumentOpenNote`, `decodeDocumentOpenNote`).
 */
export const DOCUMENT_OPEN_NOTE_HEADER = "X-Document-Open-Note";

/** The note as the header carries it: percent-encoded UTF-8 (a lone surrogate becomes U+FFFD). */
export function encodeDocumentOpenNote(note: string): string {
  return encodeURIComponent(
    note.replace(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
      "\uFFFD",
    ),
  );
}

/** The header's note decoded; `{ ok: false }` when it is not percent-encoded UTF-8. */
export function decodeDocumentOpenNote(
  raw: string | null | undefined,
): { ok: true; note: string | undefined } | { ok: false } {
  if (raw == null || raw === "") return { ok: true, note: undefined };
  try {
    return { ok: true, note: decodeURIComponent(raw) };
  } catch {
    return { ok: false };
  }
}

/** The access-log resource word for an opened document (`AccessResource`). */
export const DOCUMENT_OPEN_RESOURCE = "documents" as const satisfies AccessResource;

const WORDS: Readonly<Record<DocumentOpenReason, string>> = {
  checking_upload: "Checking the upload",
  family_asked: "The family asked about it",
  other: "Other reason",
};

/** Is this one of the closed list of reasons? */
export function isDocumentOpenReason(x: unknown): x is DocumentOpenReason {
  return typeof x === "string" && (DOCUMENT_OPEN_REASONS as readonly string[]).includes(x);
}

/** The note cleaned and capped, or undefined when nothing is left. */
export function cleanOpenNote(note: string | null | undefined): string | undefined {
  if (!note) return undefined;
  const flat = note
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/["“”]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!flat) return undefined;
  const chars = [...flat];
  return chars.length > DOCUMENT_OPEN_NOTE_MAX
    ? `${chars.slice(0, DOCUMENT_OPEN_NOTE_MAX - 1).join("")}…`
    : flat;
}

/** Null when the reason may be recorded; otherwise the refusal in English. */
export function checkDocumentOpen(reason: unknown, note: string | null | undefined): string | null {
  if (!isDocumentOpenReason(reason)) return "Say why you are opening this document";
  if (reason === "other" && [...(cleanOpenNote(note) ?? "")].length < DOCUMENT_OPEN_NOTE_MIN)
    return "Say in a few words why you are opening this document";
  return null;
}

/** A document's kind in words ("Passport"); an unknown type reads as "Document". */
export function documentKindWords(type: string): string {
  return DOCUMENT_TYPES[type as DocumentType]?.label ?? "Document";
}

/**
 * The access-log line (the `reason` column) for one opened document: its kind, then the reason.
 * A note is kept only with "Other reason"; with the two fixed reasons it is dropped.
 */
export function documentOpenLine(
  reason: DocumentOpenReason,
  note: string | null | undefined,
  documentType: string,
): string {
  const kind = documentKindWords(documentType);
  if (reason !== "other") return `${kind}: ${WORDS[reason]}`;
  const clean = cleanOpenNote(note);
  return clean ? `${kind}: ${WORDS.other}, in their words: "${clean}"` : `${kind}: ${WORDS.other}`;
}
