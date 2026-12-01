/*
 * Product gates held OFF in production until legal clears them (Legal & Compliance Framework v2.2),
 * and the platform's Privacy Lead contact (owner decision 17 (C), ACA-2014).
 *
 * Gates (platform settings, operators only; the Settings Service audits every change):
 *
 *   legal.gates.clinicalNotes     T02 / L04, restricted clinical processing: the clinical notes and
 *                                 clinical injury entries of services/academorix/care/medical (diagnosis,
 *                                 treatment, scans). While closed, nothing new is written and
 *                                 nothing stored is read back; the stored records stay untouched.
 *   legal.gates.under13Accounts   L03, the UAE child digital safety decree-law: NEW athlete records
 *                                 for children under 13 (every way an academy or a guardian adds
 *                                 one). While closed, existing records stay untouched. An own login
 *                                 under 13 stays refused whatever this says (G-1, the 13+ listing).
 *
 * Each takes "default" (follow the environment: closed in production, open in development, staging,
 * previews and tests), "on" or "off". Anything else follows the environment, so a typo never opens a
 * gate in production. Production is recognised by the Encore environment NAME (the cloud runs one
 * name per kind), as the AI provider policy does: a name containing "prod" is production.
 */

export const LEGAL_GATE_KEYS = [
  "legal.gates.clinicalNotes",
  "legal.gates.under13Accounts",
] as const;

export type LegalGateKey = (typeof LEGAL_GATE_KEYS)[number];

export const LEGAL_GATE_CHOICES = ["default", "on", "off"] as const;

export type LegalGateChoice = (typeof LEGAL_GATE_CHOICES)[number];

export const isLegalGateKey = (v: unknown): v is LegalGateKey =>
  typeof v === "string" && (LEGAL_GATE_KEYS as readonly string[]).includes(v);

/** Whether an Encore environment name is production (blank = local or `encore test`: not). */
export function isProductionEnvironment(encoreEnvName: string | null | undefined): boolean {
  return (encoreEnvName ?? "").trim().toLowerCase().includes("prod");
}

/** Whether a gate is open, from its stored value and the environment's name. */
export function legalGateOpen(value: unknown, encoreEnvName: string | null | undefined): boolean {
  const v = typeof value === "string" ? value.trim() : "";
  if (v === "on") return true;
  if (v === "off") return false;
  return !isProductionEnvironment(encoreEnvName);
}

/** The refusal a closed gate answers with (`failed_precondition`), per gate. */
export const LEGAL_GATE_REFUSALS = {
  "legal.gates.clinicalNotes": {
    code: "medical_clinical_notes_paused",
    message: "Clinical notes are paused on this platform until our legal review clears them",
  },
  "legal.gates.under13Accounts": {
    code: "people_under_13_paused",
    message:
      "New profiles for children under 13 are paused on this platform until our legal review clears them",
  },
} as const satisfies Record<LegalGateKey, { code: string; message: string }>;

/** Under 13 on `on` (a birthday counts from its day); an unreadable date of birth counts as under 13. */
export function isUnder13(dateOfBirth: string, on: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOfBirth ?? "");
  if (!m) return true;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const thirteenth = Date.UTC(y + 13, mo - 1, d);
  if (Number.isNaN(thirteenth)) return true;
  return on.getTime() < thirteenth;
}

// ── The Privacy Lead (owner decision 17 (C), ACA-2014) ──────────────────────────────────────────

/**
 * The platform's internal Privacy Lead, the contact the privacy pages and the console show where a
 * Data Protection Officer's would be. A role and a role address, never a person's own details:
 * both settings are empty by default and nothing is seeded. Until the email is set, every surface
 * shows nothing here. No DPO is named: whether one is mandatory before launch is assessed first
 * (apps/academorix/help/src/internal/runbooks/privacy-lead.md).
 */
export const PRIVACY_LEAD_KEYS = {
  name: "legal.privacyLead.name",
  email: "legal.privacyLead.email",
} as const;

export interface PrivacyLeadContact {
  /** The role's name as shown ("Privacy Lead" when the setting is empty). */
  name: string;
  email: string;
}

const EMAIL = /^[^\s@<>()"',;:]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const MAX_NAME = 80;

/** The contact to show, or null while no role address is set. */
export function privacyLeadContact(name: unknown, email: unknown): PrivacyLeadContact | null {
  const e = typeof email === "string" ? email.trim() : "";
  if (!e || !EMAIL.test(e) || e.length > 254) return null;
  const n = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  return { name: n && n.length <= MAX_NAME ? n : "Privacy Lead", email: e };
}

/** Settings validator: empty, or a role name of at most 80 characters on one line. */
export const privacyLeadNameProblem = (v: unknown): string | null => {
  const s = String(v ?? "");
  return s.trim() === "" || (s.trim().length <= MAX_NAME && !/[\r\n]/.test(s))
    ? null
    : "Enter a role name of at most 80 characters, such as Privacy Lead, or leave it empty";
};

/** Settings validator: empty, or one email address (a role address, such as privacy@…). */
export const privacyLeadEmailProblem = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return s === "" || (EMAIL.test(s) && s.length <= 254)
    ? null
    : "Enter one email address, such as privacy@academorix.com, or leave it empty";
};
