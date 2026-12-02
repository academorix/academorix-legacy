/*
 * Threat SL (safety lines), apps/academorix/docs/src/internal/security/threat-model-ai-surface.md; ADR 0054 decision 4; plan §5
 * and §11. Which action-catalogue rows (apps/academorix/docs/src/internal/api/actions.json) may ever become an AI tool. Pure:
 * the manifest generator (ACA-2719) and the generated tools (ACA-2721) call `toolRowRefusal` for
 * every row, and the denylist test runs it over the whole catalogue in CI.
 *
 * Never relaxed:
 * - L3 and L4 rows are never tools (money, access, exports, mass messages, deletes, ownership,
 *   revealing masked data); a row whose risk is not read yet is refused too (fail closed): the
 *   catalogue gives such a row L4 with `riskSource: "unknown"` (ACA-2720), refused as unread
 *   whatever its level says;
 * - never a tool: medical (clearances, injuries), safeguarding and everything else in care/safety
 *   (pickup people and codes, consents), documents and signatures, messaging (message bodies),
 *   marketing sends, the audit log (reveal), identity and sign-in, support access, OCR (the `ocr`
 *   service: what was read from a passport, an ID card, a visa or a certificate), each by its
 *   Encore service name (`NEVER_TOOL_SERVICES`);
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
  /** `<service>.<endpoint>`: the prefix is the Encore service name (`messaging.threadMessages`). */
  key: string;
  name: string;
  /**
   * The Encore service name the catalogue read for the row (`messaging`), as its encore.service.ts
   * declares it (`new Service("messaging")`). Absent on a row built by hand; the key's prefix
   * stands in for it then.
   */
  service?: string | null;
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
  | "special_category"
  | "payroll_or_bank"
  | "identity_document"
  | "export"
  | "video_frames"
  | "secret"
  | "ai_control"
  | "delete"
  | "pickup"
  | "document"
  | "signature"
  | "consent"
  | "message_send"
  | "channel_text"
  | "argument_line"
  | "special_field";

/**
 * Services no row of which is ever a tool, by the Encore service name each one's encore.service.ts
 * declares (`new Service("messaging")`), never by its folder: Window B moved every service folder
 * (`comms/messaging` became `academorix/messaging`) and a list of folders silently stopped
 * refusing messaging, marketing and identity (ACA-2958 C5). safety-lines.test.ts holds every name
 * to a service that exists.
 */
export const NEVER_TOOL_SERVICES: readonly string[] = [
  "medical",
  "safety",
  "documents",
  "messaging",
  "marketing",
  "audit",
  "identity",
  "support",
  // An OCR job holds what was read from a passport, a national ID, a visa or a certificate
  // (surname, given names, document number, date of birth), in full and unmasked under generic
  // keys (`fields[].value`), so no name or path check can see it: identity documents are never
  // tools wherever they live (ACA-2721 D8).
  "ocr",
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
  // OCR and machine-readable zones read identity documents in any service (`ocr.getJob`,
  // `/ocr/jobs/:id`, `scanOcr`, `mrzLines`, a Textract job; ACA-2721 D8). Case-sensitive, as a
  // word or a camelCase part, so a word that holds the letters (`mediocre`, `democracy`) stays out.
  {
    refusal: "identity_document",
    re: /(^|[^a-zA-Z])([Oo]cr|OCR|[Mm]rz|MRZ)([^a-z]|$)|[a-z](Ocr|OCR|Mrz|MRZ)([^a-z]|$)|[Tt]extract/,
  },
  { refusal: "export", re: /export|download|csv|backup|dump|bulk/i },
  { refusal: "video_frames", re: /frame|still|thumbnail/i },
  { refusal: "secret", re: /secret|credential|api-?key|password|signing-?key|private-?key/i },
  // The Assistant's own controls (ACA-2744): the academy's AI policy and an organization's ceiling
  // over it. The model never reads or changes what bounds it; owners and admins set it in the app.
  { refusal: "ai_control", re: /ai[-/_]?polic|polic(y|ies)[-/_]?ceiling/i },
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

/**
 * The never-pattern a text crosses (a row's key, name and path, or an answer field's name), or
 * null. The output allow-lists (security/tool-output.ts) apply it to every answer field too, so a
 * `pickupList` or a `consentStatus` never reaches the model through an eligible row.
 */
export function neverLineOf(words: string): ToolRefusal | null {
  for (const p of NEVER_PATTERNS) if (p.re.test(words)) return p.refusal;
  return null;
}

/**
 * The service folder of a catalogue row (`care/medical` for
 * `services/care/medical/src/modules/medical/actions/api.action.ts`): the key of the field classes
 * (field-classes.json). The never-tool check reads `rowServiceNames`, never this.
 */
export function rowService(row: Pick<CatalogueRow, "source">): string {
  const parts = row.source.split("/");
  return parts[0] === "services" && parts.length > 3 ? `${parts[1]}/${parts[2]}` : "";
}

/**
 * Every Encore service name a row can be said to belong to: the catalogue's `service`, the prefix
 * of its key (`messaging` of `messaging.threadMessages`) and the last segment of its declaring
 * service folder (`messaging` of `services/academorix/messaging/…`, wherever the folder sits). A
 * row is refused when ANY of them is a never-tool service, so a row whose folder moved, whose
 * catalogue field is missing or whose key was written by hand still answers `service_never`
 * (fails closed; ACA-2958 C5).
 */
export function rowServiceNames(
  row: Pick<CatalogueRow, "key" | "source"> & { service?: string | null },
): string[] {
  const names = new Set<string>();
  if (typeof row.service === "string" && row.service) names.add(row.service);
  const dot = row.key.indexOf(".");
  if (dot > 0) names.add(row.key.slice(0, dot));
  const parts = row.source.split("/");
  if (parts[0] === "services" && parts.length > 3 && parts[2]) names.add(parts[2]);
  return [...names];
}

/** Whether a row belongs to a never-tool service by any of its names (`rowServiceNames`). */
export function inNeverToolService(
  row: Pick<CatalogueRow, "key" | "source"> & { service?: string | null },
): boolean {
  return rowServiceNames(row).some((s) => NEVER_TOOL_SERVICES.includes(s));
}

const READ_RISKS: ReadonlySet<string> = new Set(["L0", "L1"]);
const ACT_RISKS: ReadonlySet<string> = new Set(["L0", "L1", "L2"]);

/**
 * Safeguarding and medical areas by a row's own words (key, name, path, tool name), in any service,
 * not only the never-tool care services care/safety and care/medical: a safeguarding-lead nomination
 * lives in platform/iam (`iam.safeguardingLead`, ACA-2881; the DSL nomination reads merged with
 * ACA-2716 on chain a862), so the service list alone let it through. One rule for both fixes
 * (ACA-2716 af209036be and ACA-2736 e4b1ea66fc), checked before every word line so no other line
 * answers first. The same line the generated-tools denylist test holds. Rows only: argument and
 * answer field names keep their own lines (`care`, `consent`, the field classes).
 */
const SPECIAL_CATEGORY_AREA = /safeguard|medical/i;

/**
 * Why this row can never be a tool, or null when it is eligible. `specialFields` holds the field
 * names classed `special` or `secret` in the row's service (apps/academorix/docs/src/internal/privacy/field-classes.json): a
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
  if (inNeverToolService(row)) return "service_never";
  if (row.endpoint.method?.toUpperCase() === "DELETE") return "delete";
  const words = [row.key, row.name, row.endpoint.path ?? "", row.tool?.name ?? ""].join(" ");
  if (SPECIAL_CATEGORY_AREA.test(words)) return "special_category";
  const line = neverLineOf(words);
  if (line) return line;
  if ((row.tool?.fields ?? []).some((f) => specialFields.has(f))) return "special_field";
  return null;
}

/** What an eligible row may be: a read (L0–L1) or an act behind the approval card (any write). */
export function toolKind(row: CatalogueRow): "read" | "approved_act" | null {
  if (row.write === null || row.riskSource === "unknown") return null;
  if (row.write) return "approved_act";
  return row.risk !== null && READ_RISKS.has(row.risk) ? "read" : null;
}

// --- channel writes (ACA-2721) -------------------------------------------------------------------

/*
 * Threat SL: message bodies and message sends are never tools or channel content. The never-patterns
 * catch a send by its key, name or path (`people.messageLeads`); a write can still send under any
 * name (`studio.sendStudioPlanToCoaches` starts a Messages conversation with the model's `note`),
 * so a generated tool is refused as well when:
 * - its handler reaches the Messages service (`sendsMessages`, read from source by
 *   packages/academorix/cli/src/core/structure/functions/messaging-facts.mjs): `message_send`;
 * - it reaches people outside the academy's screens (the `external_communication` effect: invites,
 *   notifications, emails, publishing) and takes an argument of free text (a note, a body, a
 *   subject, a message, a title …): `channel_text`. The model never writes what a channel carries.
 */

/** Argument names (any letter case, or a camelCase ending) whose value is text a person reads. */
const TEXT_ARGUMENT =
  /^(note|notes|body|subject|message|messages|text|comment|comments|content|caption|description|details|summary|reason|title|headline|intro|greeting|copy|html|markdown|prompt|question|answer|preview)$|[a-z0-9](Note|Notes|Body|Subject|Message|Messages|Text|Comment|Comments|Content|Caption|Description|Details|Summary|Reason|Title|Headline|Intro|Greeting|Copy|Html|Markdown|Preview)$/i;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether a schema node can hold free text: a string (or string list) that is not an enum or const. */
function holdsText(s: Record<string, unknown>): boolean {
  if (Array.isArray(s.enum) || s.const !== undefined) return false;
  const types = typeof s.type === "string" ? [s.type] : Array.isArray(s.type) ? s.type : [];
  if (types.includes("string")) return true;
  if (types.includes("array") && isObject(s.items)) return holdsText(s.items);
  const alts = [s.anyOf, s.oneOf].find(Array.isArray);
  return alts ? alts.some((a) => isObject(a) && holdsText(a)) : types.length === 0;
}

/**
 * The argument paths of an input schema (JSON Schema, as the manifest writes it) that take free
 * text (`note`, `blocks[].notes`, `certificate.body`), at any depth. Pure.
 */
export function textArgumentPaths(schema: unknown, path = "", depth = 0): string[] {
  if (!isObject(schema) || depth > 8) return [];
  const out: string[] = [];
  if (isObject(schema.properties))
    for (const [k, v] of Object.entries(schema.properties)) {
      const at = path ? `${path}.${k}` : k;
      if (TEXT_ARGUMENT.test(k) && isObject(v) && holdsText(v)) out.push(at);
      out.push(...textArgumentPaths(v, at, depth + 1));
    }
  if (isObject(schema.items)) out.push(...textArgumentPaths(schema.items, `${path}[]`, depth + 1));
  for (const alts of [schema.anyOf, schema.oneOf, schema.allOf])
    if (Array.isArray(alts))
      for (const a of alts) out.push(...textArgumentPaths(a, path, depth + 1));
  return [...new Set(out)];
}

/** What a channel-write check reads of a tool: its write flag, effects, input and sends. */
export interface ChannelWriteFacts {
  write: boolean | null;
  effects: readonly string[];
  input: unknown;
  /**
   * Its handler reaches the Messages service. The manifest reads it from source and counts a source
   * it can't read as a send; the table and the runtime see only rows that passed.
   */
  sendsMessages?: boolean;
}

/** Why this write can never be a tool as a channel write, or null (a read is never one). */
export function channelWriteRefusal(t: ChannelWriteFacts): ToolRefusal | null {
  if (t.write !== true) return null;
  if (t.sendsMessages === true) return "message_send";
  if (t.effects.includes("external_communication") && textArgumentPaths(t.input).length)
    return "channel_text";
  return null;
}

// --- argument lines (ACA-2721) -------------------------------------------------------------------

/*
 * Threat SL: what a tool lets the model write is held to the same lines as what the tool is called
 * and what it answers. An approved act still writes the value the model chose, so a generated tool
 * is refused (`argument_line`) when any of its input arguments, at any depth, is named for:
 * - a never line (`neverLineOf`): `consents`, `marketingConsent`, `canPickUp`, `documents`,
 *   `documentFileIds`, a message, a CSV, WPS routing, frames …;
 * - a medical, safeguarding or custody fact (`CARE_ARGUMENT`): `medicalNotes`, `custodyNote`,
 *   `allergies`, an emergency contact … A consent, a pickup person and a medical fact are never
 *   written by the model, whichever endpoint takes them;
 * - or when an argument's names can't be read at all (`open`, ACA-2721 D9): an open map (an
 *   object whose `additionalProperties` is a schema or `true`: an academy's custom fields, a
 *   settings matrix), an untyped value (`{}`), a list whose rows are untyped, or a schema nested
 *   deeper than the check reads. Their keys are the model's to pick at call time, so `allergies`
 *   or `photo_consent` could be written under any of them: fail closed, as the output allow-lists
 *   do for open maps.
 * At call time the runtime also checks every key of the arguments it is handed against the same
 * lines (`argumentValueLines`), so a key no schema names never reaches the endpoint.
 */

/** Argument names (any letter case, any part of the name) that carry a medical, safeguarding or custody fact. */
const CARE_ARGUMENT =
  /medic|allerg|condition|injur|diagnos|clearance|safeguard|custod|health|disabilit|illness|symptom|treatment|therap|immuni[sz]|vaccin|emergency/i;

/** Which line an argument of this name crosses, or null. */
export function argumentLineOf(name: string): ToolRefusal | "care" | null {
  return neverLineOf(name) ?? (CARE_ARGUMENT.test(name) ? "care" : null);
}

/**
 * One input argument that crosses a line: its path (`guardians[].consents`, an open map's
 * `values{}`) and the line (`open` when its names can't be read).
 */
export interface ArgumentLine {
  path: string;
  line: ToolRefusal | "care" | "open";
}

/** How deep `argumentLines` reads a schema; anything deeper is `open` (fail closed). */
const MAX_ARGUMENT_DEPTH = 8;

/** The JSON Schema `type` of a node as a list (empty when it names none). */
function typesOf(s: Record<string, unknown>): readonly unknown[] {
  return typeof s.type === "string" ? [s.type] : Array.isArray(s.type) ? s.type : [];
}

/** Whether a schema node says nothing of its value's shape (`{}`): it takes anything. */
function untyped(s: Record<string, unknown>): boolean {
  return (
    typesOf(s).length === 0 &&
    s.enum === undefined &&
    s.const === undefined &&
    s.properties === undefined &&
    s.items === undefined &&
    s.anyOf === undefined &&
    s.oneOf === undefined &&
    s.allOf === undefined
  );
}

/**
 * Every argument path of an input schema (JSON Schema, as the manifest writes it) whose name crosses
 * a line (`argumentLineOf`), at any depth: object properties, list rows (`[]`) and the branches of
 * `anyOf` / `oneOf` / `allOf`; and every argument whose names it can't read (`open`: an open map,
 * an untyped value, a list of untyped rows, or deeper than it reads). Pure; fails closed.
 */
export function argumentLines(schema: unknown, path = "", depth = 0): ArgumentLine[] {
  const here = path || "(arguments)";
  if (!isObject(schema) || untyped(schema)) return [{ path: here, line: "open" }];
  if (depth > MAX_ARGUMENT_DEPTH) return [{ path: here, line: "open" }];
  const out: ArgumentLine[] = [];
  const add = schema.additionalProperties;
  if (add === true || isObject(add)) out.push({ path: `${path}{}`, line: "open" });
  if (isObject(schema.properties))
    for (const [k, v] of Object.entries(schema.properties)) {
      const at = path ? `${path}.${k}` : k;
      const line = argumentLineOf(k);
      if (line) out.push({ path: at, line });
      out.push(...argumentLines(v, at, depth + 1));
    }
  if (isObject(schema.items)) out.push(...argumentLines(schema.items, `${path}[]`, depth + 1));
  else if (typesOf(schema).includes("array")) out.push({ path: `${path}[]`, line: "open" });
  for (const alts of [schema.anyOf, schema.oneOf, schema.allOf])
    if (Array.isArray(alts)) for (const a of alts) out.push(...argumentLines(a, path, depth + 1));
  return [...new Map(out.map((a) => [a.path, a])).values()];
}

/**
 * Every key of a call's arguments (the values the model sent, not their schema), at any depth and
 * inside lists, whose name crosses a line (`argumentLineOf`). The runtime refuses a call with any
 * (`argument_line`), whatever its schema says: the last check on a key no schema names. Pure.
 */
export function argumentValueLines(value: unknown, path = "", depth = 0): ArgumentLine[] {
  if (depth > 32) return [{ path: path || "(arguments)", line: "open" }];
  if (Array.isArray(value))
    return value.flatMap((v, i) => argumentValueLines(v, `${path}[${i}]`, depth + 1));
  if (!isObject(value)) return [];
  const out: ArgumentLine[] = [];
  for (const [k, v] of Object.entries(value)) {
    const at = path ? `${path}.${k}` : k;
    const line = argumentLineOf(k);
    if (line) out.push({ path: at, line });
    out.push(...argumentValueLines(v, at, depth + 1));
  }
  return out;
}

/** `argument_line` when any input argument crosses a line (`argumentLines`), else null. */
export function argumentLineRefusal(schema: unknown): ToolRefusal | null {
  return argumentLines(schema).length ? "argument_line" : null;
}

/**
 * Why a tool's input can never be a tool's: an argument across a line (`argument_line`, reads and
 * writes alike), else a channel write (`channelWriteRefusal`). The manifest, the tool table, the
 * committed-manifest check and the runtime all call this one function.
 */
export function toolInputRefusal(t: ChannelWriteFacts): ToolRefusal | null {
  return argumentLineRefusal(t.input) ?? channelWriteRefusal(t);
}
