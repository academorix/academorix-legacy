/*
 * Starter policy texts (row E10). Pure: policies.ts and its tests share it.
 *
 * Each starter is filled from the academy's own facts only (name, country, currency, contact) and
 * opens with the notice below. The starters are served only while the platform setting
 * `policies.starterTemplates` is on, which stays off in production until Figentra's counsel has
 * approved the wording. English only until counsel signs off the Arabic.
 *
 * The code's wording below is the SEED and the FALLBACK. An operator can keep a versioned record
 * of a kind's text in Ops (`starter-policies.ts`); once counsel's approval is recorded on a
 * version, that version's text is served instead, and the seed answers again for a kind with no
 * approved version. A text is a template: the placeholders in `PLACEHOLDERS` are filled from the
 * academy's own facts, and the not-legal-advice notice is always put in front by the code (a floor
 * a record cannot remove).
 */

export const POLICY_KINDS: readonly PolicyKind[] = ["terms", "refund", "privacy"];
export type PolicyKind = "terms" | "refund" | "privacy";

export const isPolicyKind = (v: string): v is PolicyKind =>
  (POLICY_KINDS as readonly string[]).includes(v);

/** Longest policy text kept (characters). */
export const MAX_POLICY_LENGTH = 50_000;

export const STARTER_NOTICE =
  "Starter text, not legal advice: have your counsel review before publishing.";

export interface AcademyFacts {
  name: string;
  /** ISO 3166-1 alpha-2, or null when unknown. */
  country: string | null;
  /** ISO 4217 reporting currency. */
  currency: string;
  /** The academy's public contact address, when it has set one. */
  contactEmail: string | null;
}

/** The words a template may use, each filled from the academy's own facts (and nothing else). */
export const PLACEHOLDERS = ["academyName", "inCountry", "currency", "contactLine"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

const PLACEHOLDER_PATTERN = /\{([A-Za-z]+)\}/g;

function countryName(code: string | null): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

const contactLine = (f: AcademyFacts) =>
  f.contactEmail
    ? `Questions about this policy: ${f.contactEmail}.`
    : "Questions about this policy: ask us at the front desk.";

const where = (f: AcademyFacts) => {
  const c = countryName(f.country);
  return c ? ` in ${c}` : "";
};

const FILL: Record<Placeholder, (f: AcademyFacts) => string> = {
  academyName: (f) => f.name,
  inCountry: where,
  currency: (f) => f.currency,
  contactLine,
};

/** `template` with its placeholders filled from the academy's facts. */
export function renderTemplate(template: string, facts: AcademyFacts): string {
  return template.replace(PLACEHOLDER_PATTERN, (whole, name: string) =>
    (PLACEHOLDERS as readonly string[]).includes(name) ? FILL[name as Placeholder](facts) : whole,
  );
}

/** Words in braces a template may not use: unknown placeholders (empty means the text is valid). */
export function unknownPlaceholders(template: string): string[] {
  const bad = new Set<string>();
  for (const m of template.matchAll(PLACEHOLDER_PATTERN))
    if (!(PLACEHOLDERS as readonly string[]).includes(m[1]!)) bad.add(m[1]!);
  return [...bad];
}

/** The code's wording, as a template: the seed and the fallback for every kind. */
export const SEED_TEMPLATES: Record<PolicyKind, string> = {
  terms: [
    "Terms of service of {academyName}",
    "",
    "These terms apply to families and adult members who register with {academyName}{inCountry}.",
    "",
    "1. Registration. Membership starts when we accept your registration and any payment due.",
    "2. Fees. Fees are set in {currency} and are listed when you register. We tell you before a fee changes.",
    "3. Attendance and conduct. Members follow the instructions of our coaches and staff. We may pause a membership after repeated serious breaches.",
    "4. Health and safety. Guardians keep the medical and emergency details we hold up to date.",
    "5. Changes. We may update these terms. Material changes are announced before they apply.",
    "",
    "{contactLine}",
  ].join("\n"),
  refund: [
    "Refund policy of {academyName}",
    "",
    "This policy explains when {academyName} refunds fees paid in {currency}.",
    "",
    "1. Before the first session. Tell us in writing and we refund the fee in full.",
    "2. After sessions have started. Tell us which sessions you will not attend; we decide the amount case by case.",
    "3. Cancelled sessions. If we cancel a session we do not replace, we credit or refund it.",
    "4. How refunds are paid. Refunds go back to the original payment method where we can.",
    "",
    "{contactLine}",
  ].join("\n"),
  privacy: [
    "Privacy policy of {academyName}",
    "",
    "{academyName}{inCountry} keeps the personal data of members and their guardians to run its programmes.",
    "",
    "1. What we keep. Names, dates of birth, contact details, attendance, payments and, where you give them, health and emergency details.",
    "2. Why. To run sessions safely, collect fees and contact families.",
    "3. Who sees it. Our staff, and a coach only for the members they work with. We do not sell personal data.",
    "4. Your choices. You may ask to see, correct or erase your data, and to withdraw a consent.",
    "5. How long. We keep records only as long as we need them or the law requires.",
    "",
    "{contactLine}",
  ].join("\n"),
};

/**
 * The starter text for `kind`, notice first. `template` is the approved record's text when there
 * is one; without it the code's seed is used.
 */
export function starterText(
  kind: PolicyKind,
  facts: AcademyFacts,
  template?: string | null,
): string {
  return `${STARTER_NOTICE}\n\n${renderTemplate(template ?? SEED_TEMPLATES[kind], facts)}`;
}
