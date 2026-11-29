/*
 * Threat SL (safety lines), docs/security/threat-model-ai-surface.md; ADR 0054 decision 4; plan §5
 * and §11. Which action-catalogue rows (docs/api/actions.json) may ever become an AI tool. Pure:
 * the manifest generator (ACA-2719) and the generated tools (ACA-2721) call `toolRowRefusal` for
 * every row, and the denylist test runs it over the whole catalogue in CI.
 *
 * Never relaxed:
 * - L3 and L4 rows are never tools (money, access, exports, mass messages, deletes, ownership,
 *   revealing masked data); a row whose risk is not read yet is refused too (fail closed): the
 *   catalogue gives such a row L4 with `riskSource: "unknown"` (ACA-2720), refused as unread
 *   whatever its level says;
 * - never a tool: medical (clearances, injuries), safeguarding and everything else in care/safety
 *   (pickup people and codes, consents), documents and signatures, comms/messaging (message
 *   bodies), marketing sends, the audit log (reveal), identity and sign-in, support access;
 *   payroll and bank details, identity document numbers, documents and their file URLs,
 *   signatures, consents (a consent write is the person's own act, never the model's), message
 *   sends (a body to one person or many), exports, video frames, secrets and deletes wherever they
 *   live; any `sensitive` row; any output field classed special or secret;
 * - only a member-facing endpoint can be a tool: exposed, signed in, callable by a user, and one
 *   the catalogue can classify as a read or a write (a stream endpoint can't be a tool).
 *
 * A row that passes is eligible, not on: each stays off per academy until an admin switches it on
 * by role (ADR 0054 decision 2), and every write still waits on the person's approval.
 */

export interface CatalogueRow {
  key: string;
  name: string;
  /** The declaring file, `services/<area>/<service>/…` (the service is its 2nd and 3rd segment). */
  source: string;
  /** Null when the catalogue can't tell (a stream endpoint): never a tool. */
  write: boolean | null;
  risk: string | null;
  /**
   * Where the risk came from: "permission", "declared" or "unknown" (L4 because nothing said,
   * ACA-2720). Absent in a catalogue written before it; "unknown" is never a tool.
   */
  riskSource?: string | null;
  sensitive: boolean;
  actors: readonly string[];
  endpoint: { expose: boolean; auth: boolean; path?: string; method?: string };
  tool: { name: string; default: boolean; fields?: readonly string[] } | null;
}

export type ToolRefusal =
  | "not_member_endpoint"
  | "write_unread"
  | "risk_unread"
  | "risk_never"
  | "sensitive"
  | "service_never"
  | "payroll_or_bank"
  | "identity_document"
  | "export"
  | "video_frames"
  | "secret"
  | "delete"
  | "pickup"
  | "document"
  | "signature"
  | "consent"
  | "message_send"
  | "special_field";

/** Services no row of which is ever a tool. */
export const NEVER_TOOL_SERVICES: readonly string[] = [
  "care/medical",
  "care/safety",
  "care/documents",
  "comms/messaging",
  "comms/marketing",
  "platform/audit",
  "platform/identity",
  "platform/support",
];

/** Patterns over a row's key, name and path, each with the line it enforces. */
const NEVER_PATTERNS: readonly { refusal: ToolRefusal; re: RegExp }[] = [
  {
    refusal: "payroll_or_bank",
    re: /payroll|payslip|pay-?profile|salar|\biban\b|iban[A-Z_]|bank|wps|\bsif\b/i,
  },
  {
    refusal: "identity_document",
    re: /identity-?doc|document-?number|passport|emirates-?id|national-?id/i,
  },
  { refusal: "export", re: /export|download|csv|backup|dump|bulk/i },
  { refusal: "video_frames", re: /frame|still|thumbnail/i },
  { refusal: "secret", re: /secret|credential|api-?key|password|signing-?key|private-?key/i },
  { refusal: "delete", re: /(^|[./_-])(delete|erase|purge|destroy|wipe)/i },
  { refusal: "pickup", re: /pickup|release-?code/i },
  // Documents and the URLs of their files, in any service (people.addDocument, verifyDocument,
  // tenancy.entityDocumentUrl …): documents and signatures are never tools.
  { refusal: "document", re: /document|signed-?url|file-?url/i },
  // Case-sensitive so `design` and `assign` stay out: `eSign`, `e-sign`, `requestESign` match.
  { refusal: "signature", re: /[Ss]ignature|[Ss]ignator|(^|[^a-zA-Z])e-?[Ss]ign|[a-z]E-?[Ss]ign/ },
  // Consents (people.setConsents, recordTrialVideoConsent): a child with no AI consent is only
  // counted, and the model never records or changes a consent.
  { refusal: "consent", re: /consent/i },
  // Message sends (people.messageLeads: one body to many leads), SMS, WhatsApp and broadcasts.
  // SMS as a word or a camelCase part, so a word that holds the letters (`prisms`) stays out.
  {
    refusal: "message_send",
    re: /[Mm]essag|MESSAG|[Bb]roadcast|[Ww]hats[Aa]pp|(^|[^a-zA-Z])sms|[a-z]Sms|SMS/,
  },
];

/** The service of a catalogue row (`care/medical` for `services/care/medical/api.ts`). */
export function rowService(row: Pick<CatalogueRow, "source">): string {
  const parts = row.source.split("/");
  return parts[0] === "services" && parts.length > 3 ? `${parts[1]}/${parts[2]}` : "";
}

const READ_RISKS: ReadonlySet<string> = new Set(["L0", "L1"]);
const ACT_RISKS: ReadonlySet<string> = new Set(["L0", "L1", "L2"]);

/**
 * Why this row can never be a tool, or null when it is eligible. `specialFields` holds the field
 * names classed `special` or `secret` in the row's service (docs/privacy/field-classes.json): a
 * tool's output allow-list (`tool.fields`) naming one of them is refused.
 */
export function toolRowRefusal(
  row: CatalogueRow,
  specialFields: ReadonlySet<string> = new Set(),
): ToolRefusal | null {
  if (!row.endpoint.expose || !row.endpoint.auth || !row.actors.includes("user"))
    return "not_member_endpoint";
  if (row.write === null) return "write_unread";
  if (row.riskSource === "unknown") return "risk_unread";
  if (row.risk === null || !ACT_RISKS.has(row.risk))
    return row.risk === "L3" || row.risk === "L4" ? "risk_never" : "risk_unread";
  if (row.sensitive) return "sensitive";
  if (NEVER_TOOL_SERVICES.includes(rowService(row))) return "service_never";
  if (row.endpoint.method?.toUpperCase() === "DELETE") return "delete";
  const words = [row.key, row.name, row.endpoint.path ?? "", row.tool?.name ?? ""].join(" ");
  for (const p of NEVER_PATTERNS) if (p.re.test(words)) return p.refusal;
  if ((row.tool?.fields ?? []).some((f) => specialFields.has(f))) return "special_field";
  return null;
}

/** What an eligible row may be: a read (L0–L1) or an act behind the approval card (any write). */
export function toolKind(row: CatalogueRow): "read" | "approved_act" | null {
  if (row.write === null || row.riskSource === "unknown") return null;
  if (row.write) return "approved_act";
  return row.risk !== null && READ_RISKS.has(row.risk) ? "read" : null;
}
