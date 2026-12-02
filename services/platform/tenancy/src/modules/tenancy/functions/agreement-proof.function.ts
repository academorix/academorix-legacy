import { createHash } from "node:crypto";

import {
  acceptanceNatureOf,
  dpaDocumentVersion,
  LEGAL_REGISTRY,
  acceptanceSatisfies,
  legalDocument,
  type AcceptanceAuthority,
  type AcceptanceMethod,
  type AcceptanceNature,
  type AgreementKind,
  type LegalLocale,
  type LegalRegistry,
} from "@academorix/domain";

import {
  currentAgreement,
  type AcceptanceRecord,
  type FoundingAgreementDoc,
} from "../../requirements/functions/requirements-view.function";

/*
 * The academy's agreement archive and its proof export (Legal & Compliance Framework v2.2, T16), as
 * pure functions: the recorded acceptances go in, the archive rows and the export file come out. No
 * database, no Encore (agreement-records.ts is the wiring), so the tests run without a service.
 *
 * The archive is every acceptance the academy ever recorded, newest first: a new version never removes
 * or rewrites an older acceptance (the table is append-only), it only stops being the one in force.
 * An academy founded before acceptances were recorded at sign-up has its founding DPA only on the
 * academy record (version, time and founder, migration 65); the archive shows that as its own entry,
 * never as an acceptance row it does not have.
 *
 * The proof export is the same as a file an owner or admin keeps or hands to an auditor: CSV or JSON,
 * UTC times, the SHA-256 of the exact text accepted and where that text is published, and the SHA-256
 * of the file itself so a copy can be checked later. The export audit names ids, counts and hashes.
 */

/** One acceptance in the archive. */
export interface AgreementRecordWire {
  /** The acceptance (`agc_…`). */
  id: string;
  kind: AgreementKind;
  /** agreement | acknowledgement (the privacy notice is acknowledged, never consented to). */
  nature: AcceptanceNature;
  version: string;
  locale: LegalLocale;
  /** The SHA-256 of the exact text the member was shown. */
  documentSha256: string;
  /** Where that version's text is published; null when it is not a document this release knows. */
  documentPath: string | null;
  /** The member who accepted (`usr_…`). */
  signerUserId: string;
  /** The name they typed (`erased` once their account is erased). */
  signerName: string;
  /** Their role word in the academy when they accepted. */
  signerRole: string;
  /** console_role | signatory_letter */
  authority: AcceptanceAuthority;
  /** click_through | sign_up */
  method: AcceptanceMethod;
  /** The version this acceptance replaced (a re-acceptance); null for a first acceptance. */
  supersedesVersion: string | null;
  /** UTC, ISO 8601. */
  acceptedAt: string;
  /** The founding agreement is signed as an order form. */
  orderForm: boolean;
  /** The acceptance that counts for the version in force now (the latest one at that version). */
  inForce: boolean;
}

/** The academy record's founding DPA (tenants.dpa_*), for an academy with no sign-up acceptance row. */
export interface FoundingDpaRecord {
  /** The version word recorded, e.g. "v1.0", or "v1.0 (pre-record)". */
  version: string;
  acceptedAt: string | null;
  /** `usr_…` of the founder; null for a pre-record academy. */
  acceptedByUserId: string | null;
}

export interface FoundingDpaWire extends FoundingDpaRecord {
  method: "sign_up";
  /** The documents' version the word names ("1.0"); null for the pre-record word. */
  documentVersion: string | null;
  /** The public page of the DPA. */
  documentPath: string;
  /** Time and founder were recorded (false for academies founded before the record existed). */
  recorded: boolean;
}

export interface AgreementArchiveWire {
  /** Every acceptance, newest first. */
  acceptances: AgreementRecordWire[];
  /** The founding DPA as the academy record has it, when no sign-up acceptance row exists; else null. */
  foundingDpa: FoundingDpaWire | null;
}

/** Where the text of an accepted version is published (in-repo documents, or the founding agreement). */
function documentPathOf(
  r: AcceptanceRecord,
  founding: FoundingAgreementDoc | null,
  registry: LegalRegistry,
): string | null {
  if (r.kind === "founding_agreement")
    return founding && founding.version === r.version ? founding.path : null;
  return legalDocument(r.kind, r.version, r.locale, registry.documents)?.path ?? null;
}

const DPA_PATH = "/legal/dpa";

/**
 * The archive: every acceptance, newest first (ties by id, so the order is stable). `inForce` marks,
 * per agreement, the latest acceptance of the version in force now (or of a version it corrects
 * without a material change, `acceptanceSatisfies`); older versions stay listed. The
 * academy record's founding DPA joins only when no sign-up acceptance row exists.
 */
export function agreementArchive(
  acceptances: readonly AcceptanceRecord[],
  founding: FoundingAgreementDoc | null,
  foundingDpa: FoundingDpaRecord | null,
  registry: LegalRegistry = LEGAL_REGISTRY,
): AgreementArchiveWire {
  const sorted = [...acceptances].sort(
    (a, b) => b.acceptedAt.localeCompare(a.acceptedAt) || b.id.localeCompare(a.id),
  );
  const counted = new Set<AgreementKind>();
  const rows = sorted.map((r): AgreementRecordWire => {
    const cur = currentAgreement(r.kind, founding, registry);
    // A v1.0 acceptance counts while v1.0.1 (a non-material correction of it) is in force.
    const inForce =
      cur !== null &&
      acceptanceSatisfies(r.version, cur.version, r.kind !== "founding_agreement") &&
      !counted.has(r.kind);
    if (inForce) counted.add(r.kind);
    return {
      id: r.id,
      kind: r.kind,
      nature: acceptanceNatureOf(r.kind),
      version: r.version,
      locale: r.locale,
      documentSha256: r.documentSha256,
      documentPath: documentPathOf(r, founding, registry),
      signerUserId: r.signerUserId,
      signerName: r.signerName,
      signerRole: r.signerRole,
      authority: r.authority,
      method: r.method,
      supersedesVersion: r.supersedesVersion,
      acceptedAt: r.acceptedAt,
      orderForm: r.orderForm,
      inForce,
    };
  });
  const signUpRow = acceptances.some((r) => r.kind === "dpa" && r.method === "sign_up");
  return {
    acceptances: rows,
    foundingDpa:
      foundingDpa && !signUpRow
        ? {
            ...foundingDpa,
            method: "sign_up",
            documentVersion: dpaDocumentVersion(foundingDpa.version),
            documentPath: DPA_PATH,
            recorded: foundingDpa.acceptedAt !== null && foundingDpa.acceptedByUserId !== null,
          }
        : null,
  };
}

// --- the proof export --------------------------------------------------------------------------------

export type ProofFormat = "csv" | "json";
export const PROOF_FORMATS: readonly ProofFormat[] = ["csv", "json"];
export const isProofFormat = (f: unknown): f is ProofFormat => PROOF_FORMATS.some((p) => p === f);

/** The JSON export's schema name; a new shape is a new number, never a changed meaning. */
export const PROOF_SCHEMA = "academorix.agreement-acceptances/1";

export interface ProofMeta {
  /** The academy (`tnt_…`): the file names it, so a copy is never mistaken for another academy's. */
  academyId: string;
  /** When the file was made (UTC, ISO 8601). */
  generatedAt: string;
}

export interface AgreementProofWire {
  format: ProofFormat;
  /** `agreement-acceptances-<academy id>-<yyyymmdd>.<csv|json>` (ids only, never a name). */
  filename: string;
  contentType: string;
  /** The file, UTF-8 text. */
  content: string;
  /** The SHA-256 of `content` (hex), also in the export audit, so a copy can be checked later. */
  sha256: string;
  /** Acceptances in the file (the academy record's founding DPA line is not counted). */
  count: number;
  /** The acceptances the file holds (`agc_…`), in its order. */
  ids: string[];
  generatedAt: string;
}

/** The CSV columns, in order: one header per field, plain words a spreadsheet shows as they are. */
export const PROOF_COLUMNS = [
  "record",
  "acceptance_id",
  "academy_id",
  "agreement",
  "nature",
  "version",
  "language",
  "document_sha256",
  "document_path",
  "accepted_by_user_id",
  "accepted_by_name",
  "role",
  "authority",
  "method",
  "supersedes_version",
  "accepted_at_utc",
  "in_force",
  "order_form",
] as const;

/**
 * One CSV cell (RFC 4180), safe to open in a spreadsheet: a value that starts like a formula (`=`, `+`,
 * `-`, `@`, a tab or a carriage return) is prefixed with an apostrophe, so a typed name never runs.
 */
export function csvCell(value: string | number | boolean | null): string {
  let v = value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

type Cell = string | boolean | null;

function acceptanceLine(r: AgreementRecordWire, academyId: string): Cell[] {
  return [
    "acceptance",
    r.id,
    academyId,
    r.kind,
    r.nature,
    r.version,
    r.locale,
    r.documentSha256,
    r.documentPath,
    r.signerUserId,
    r.signerName,
    r.signerRole,
    r.authority,
    r.method,
    r.supersedesVersion,
    r.acceptedAt,
    r.inForce,
    r.orderForm,
  ];
}

/** The academy record's founding DPA: what was recorded, and nothing that was not. */
function foundingDpaLine(d: FoundingDpaWire, academyId: string): Cell[] {
  return [
    "academy_record",
    null,
    academyId,
    "dpa",
    acceptanceNatureOf("dpa"),
    d.version,
    null,
    null,
    d.documentPath,
    d.acceptedByUserId,
    null,
    null,
    null,
    d.method,
    null,
    d.acceptedAt,
    null,
    false,
  ];
}

const sha256Hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** `20261127` from an ISO time (UTC). */
const day = (iso: string): string => iso.slice(0, 10).replace(/-/g, "");

/**
 * The proof file: CSV (a header, one line per acceptance and the academy record's founding DPA line,
 * CRLF) or JSON (the schema name, the academy, the time, the acceptances and the founding DPA). Rows
 * come in the archive's order. The same input always gives the same bytes.
 */
export function agreementProof(
  format: ProofFormat,
  archive: AgreementArchiveWire,
  meta: ProofMeta,
): AgreementProofWire {
  const records = archive.acceptances;
  const content =
    format === "csv"
      ? [
          PROOF_COLUMNS.join(","),
          ...records.map((r) => acceptanceLine(r, meta.academyId).map(csvCell).join(",")),
          ...(archive.foundingDpa
            ? [foundingDpaLine(archive.foundingDpa, meta.academyId).map(csvCell).join(",")]
            : []),
        ].join("\r\n") + "\r\n"
      : `${JSON.stringify(
          {
            schema: PROOF_SCHEMA,
            academyId: meta.academyId,
            generatedAt: meta.generatedAt,
            count: records.length,
            acceptances: records.map((r) => ({
              id: r.id,
              agreement: r.kind,
              nature: r.nature,
              version: r.version,
              language: r.locale,
              documentSha256: r.documentSha256,
              documentPath: r.documentPath,
              acceptedByUserId: r.signerUserId,
              acceptedByName: r.signerName,
              role: r.signerRole,
              authority: r.authority,
              method: r.method,
              supersedesVersion: r.supersedesVersion,
              acceptedAt: r.acceptedAt,
              inForce: r.inForce,
              orderForm: r.orderForm,
            })),
            foundingDpa: archive.foundingDpa,
          },
          null,
          2,
        )}\n`;
  return {
    format,
    filename: `agreement-acceptances-${meta.academyId}-${day(meta.generatedAt)}.${format}`,
    contentType: format === "csv" ? "text/csv; charset=utf-8" : "application/json",
    content,
    sha256: sha256Hex(content),
    count: records.length,
    ids: records.map((r) => r.id),
    generatedAt: meta.generatedAt,
  };
}
