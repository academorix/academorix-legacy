/**
 * Waivers and consent forms with e-signature. A template (library, versioned) is sent to
 * the guardians of chosen athletes as a `SignatureRequest`; a guardian signs with a typed
 * name that must match their name on record plus a drawn signature (SVG path data captured
 * on web or native). The signature binds to a SHA-256 of the exact text they saw
 * (`signingCanonical`) — editing the template makes a new version, never changes what was
 * signed. Every signature is audited; a signed request is immutable.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { StoredFile } from "./files";

export type TemplateKind = "waiver" | "consent" | "policy" | "medical";

export const TEMPLATE_KINDS: Record<TemplateKind, { label: string; description: string }> = {
  waiver: { label: "Waiver", description: "Participation risk and liability" },
  consent: { label: "Consent form", description: "Photos, transport, trips, data sharing" },
  policy: { label: "Policy acknowledgement", description: "Code of conduct, safeguarding policy" },
  medical: { label: "Medical form", description: "Pre-participation questionnaire" },
};

export interface DocumentTemplate {
  id: Id<"documentTemplate">;
  kind: TemplateKind;
  title: string;
  /** Plain text in the ADR 0031 format (`templateBlocks`); `{athlete}` / `{academy}` filled at signing. */
  body: string;
  version: number;
  /** Months a signature stays valid; null = until the template changes. */
  validForMonths: number | null;
  /** Signed every season / at registration, per the academy's settings. */
  requiredForRegistration: boolean;
  status: "active" | "archived";
  updatedBy: Id<"user">;
  updatedAt: Iso;
}

export interface TemplateDraft {
  kind: TemplateKind;
  title: string;
  body: string;
  validForMonths: number | null;
  requiredForRegistration: boolean;
}

/** The placeholders `fillTemplate` fills; the editor offers exactly these. */
export const TEMPLATE_VARIABLES = ["athlete", "academy"] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

/** `{word}` placeholders in a body that `fillTemplate` would leave unfilled, in order, once each. */
export function unknownTemplateVariables(body: string): string[] {
  const known = new Set<string>(TEMPLATE_VARIABLES);
  const out = new Set<string>();
  for (const m of body.matchAll(/\{([A-Za-z_]+)\}/g)) if (!known.has(m[1]!)) out.add(m[1]!);
  return [...out];
}

export function validateTemplate(d: TemplateDraft): string | null {
  if (!(d.kind in TEMPLATE_KINDS)) return "Choose what kind of form this is";
  if (d.title.trim().length < 3) return "Give the form a title";
  if (d.title.trim().length > 80) return "Keep the title under 80 characters";
  if (d.body.trim().length < 40) return "Write the form's text (at least a couple of sentences)";
  if (d.body.length > 20_000) return "The form's text is too long (20,000 characters at most)";
  const unknown = unknownTemplateVariables(d.body)[0];
  if (unknown) return `{${unknown}} isn't a field we can fill — use {athlete} or {academy}`;
  if (
    d.validForMonths !== null &&
    (!Number.isInteger(d.validForMonths) || d.validForMonths < 1 || d.validForMonths > 60)
  )
    return "Validity is 1–60 months, or until the form changes";
  return null;
}

export type SignatureRequestStatus = "pending" | "signed" | "declined" | "expired" | "cancelled";

export const SIGNATURE_STATUS_LABELS: Record<SignatureRequestStatus, string> = {
  pending: "Waiting to sign",
  signed: "Signed",
  declined: "Declined",
  expired: "Expired",
  cancelled: "Cancelled",
};

export interface Signature {
  signerUserId: Id<"user">;
  /** As typed by the signer (matched against their name on record). */
  typedName: string;
  /** SVG path data (`M… L…`) of the drawn signature, in a 300×100 box. */
  drawnSvgPath: string;
  signedAt: Iso;
  /** SHA-256 of `signingCanonical(...)` — what exactly was signed. */
  documentHash: string;
  /** Salted hash of the device hint (never the raw user agent). */
  deviceHash: string | null;
  /** The rendered, signed copy (PDF) once storage exists; null until then. */
  file: StoredFile | null;
}

export interface SignatureRequest {
  id: Id<"signatureRequest">;
  templateId: Id<"documentTemplate">;
  templateVersion: number;
  athleteId: Id<"athlete">;
  /** The guardians who may sign (any one signature completes the request). */
  signerUserIds: readonly Id<"user">[];
  status: SignatureRequestStatus;
  requestedBy: Id<"user">;
  requestedAt: Iso;
  dueOn: IsoDate | null;
  signature: Signature | null;
  declineReason: string | null;
  /** When a signed request stops counting (validForMonths after signing). */
  validUntil: IsoDate | null;
}

/** The exact text a signer sees, filled — the input to the document hash. */
export function fillTemplate(body: string, vars: { athlete: string; academy: string }): string {
  return body.replaceAll("{athlete}", vars.athlete).replaceAll("{academy}", vars.academy);
}

/**
 * Canonical signing text: template id + version + the filled body + who it is for. Hash it
 * (SHA-256) to get `documentHash`; a verifier recomputes it from the stored template version.
 */
export function signingCanonical(input: {
  templateId: string;
  version: number;
  filledBody: string;
  athleteId: string;
  signerUserId: string;
}): string {
  return JSON.stringify([
    "academorix.signature.v1",
    input.templateId,
    input.version,
    input.athleteId,
    input.signerUserId,
    input.filledBody.replace(/\r\n/g, "\n").trim(),
  ]);
}

const norm = (s: string) =>
  s
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** A drawn signature: SVG path commands only, with enough ink to be a mark. */
export function isDrawnSignature(path: string): boolean {
  const p = path.trim();
  if (!p || p.length > 50_000) return false;
  if (!/^[MLQCZmlqcz0-9.,\s-]+$/.test(p)) return false;
  const points = p.match(/-?\d+(\.\d+)?/g)?.length ?? 0;
  return /^[Mm]/.test(p) && points >= 8;
}

export function validateSignature(input: {
  typedName: string;
  drawnSvgPath: string;
  signerName: { firstName: string; lastName: string };
  agreed: boolean;
}): string | null {
  if (!input.agreed) return "Confirm you've read the form and agree";
  const typed = norm(input.typedName);
  if (typed.length < 3) return "Type your full name";
  const first = norm(input.signerName.firstName);
  const last = norm(input.signerName.lastName);
  if (!typed.includes(first) || !typed.includes(last))
    return `Type your name as it is on your account (${input.signerName.firstName} ${input.signerName.lastName})`;
  if (!isDrawnSignature(input.drawnSvgPath)) return "Draw your signature in the box";
  return null;
}

/** Why this guardian can't sign this request now, or null. */
export function checkCanSign(
  r: Pick<SignatureRequest, "status" | "signerUserIds" | "dueOn">,
  userId: string,
  today: IsoDate,
): string | null {
  if (!r.signerUserIds.includes(userId as Id<"user">)) return "This form isn't addressed to you";
  if (r.status === "signed") return "This form is already signed";
  if (r.status === "cancelled") return "The academy withdrew this form";
  if (r.status === "declined") return "This form was declined";
  if (r.status === "expired" || (r.dueOn !== null && r.dueOn < today))
    return "This form has expired — ask the academy to send it again";
  return null;
}

/** When a signed request stops counting, or null (valid until the template changes). */
export function signatureValidUntil(signedAt: Iso, validForMonths: number | null): IsoDate | null {
  if (validForMonths === null) return null;
  const d = new Date(signedAt);
  d.setUTCMonth(d.getUTCMonth() + validForMonths);
  return d.toISOString().slice(0, 10);
}

/** Pending requests past `dueOn`, and signed ones past `validUntil`, lapse. */
export function effectiveSignatureStatus(
  r: Pick<SignatureRequest, "status" | "dueOn" | "validUntil">,
  today: IsoDate,
): SignatureRequestStatus {
  if (r.status === "pending" && r.dueOn !== null && r.dueOn < today) return "expired";
  if (r.status === "signed" && r.validUntil !== null && r.validUntil < today) return "expired";
  return r.status;
}
