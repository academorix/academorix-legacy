/**
 * Awards & certificates — templates (player of the month, belt grading, swim level, …),
 * awards issued to athletes, and the certificate that can leave the app.
 *
 * Sharing follows the player card's minors rule (`cardShareDecision`): a minor's
 * certificate is shareable only with the guardian's photo consent, and then carries the
 * first name only — no team, school or place.
 */
import type { Id, Iso } from "../core/ids";
import { cardShareDecision, type ShareDecision } from "../cards/player-card";
import type { SportKey } from "../sports/sports";

export type AwardKind = "player_of_month" | "belt_grading" | "swim_level" | "milestone" | "custom";

export const AWARD_KIND_LABEL: Readonly<Record<AwardKind, string>> = {
  player_of_month: "Player of the month",
  belt_grading: "Belt grading",
  swim_level: "Swim level",
  milestone: "Milestone",
  custom: "Custom award",
};

/** Certificate accents come from the brand's fixed palette (never volt). */
export type CertificateAccent = "gold" | "silver" | "bronze" | "navy";
export const CERTIFICATE_ACCENTS: readonly CertificateAccent[] = [
  "gold",
  "silver",
  "bronze",
  "navy",
];

export interface AwardTemplate {
  id: Id<"awardTemplate">;
  kind: AwardKind;
  name: string;
  description: string;
  /** null = any sport. */
  sportKey: SportKey | null;
  /** Ordered levels (belts white → black, swim levels 1 → 8). Empty = no level. */
  levels: readonly string[];
  /** One per athlete per period (player of the month). */
  oncePerPeriod: boolean;
  certificate: {
    title: string;
    /** Placeholders: {name} {award} {level} {period} {academy} {date}. */
    body: string;
    accent: CertificateAccent;
  };
  active: boolean;
  updatedAt: Iso;
}

export interface Award {
  id: Id<"award">;
  templateId: Id<"awardTemplate">;
  athleteId: Id<"athlete">;
  teamId: Id<"team"> | null;
  level: string | null;
  /** "September 2026" — required for once-per-period templates. */
  period: string | null;
  reason: string | null;
  issuedAt: Iso;
  /** null for an automatic grant (row 2.34). */
  issuedBy: Id<"user"> | null;
  revokedAt: Iso | null;
  revokedReason: string | null;
}

export const CERTIFICATE_PLACEHOLDERS = [
  "name",
  "award",
  "level",
  "period",
  "academy",
  "date",
] as const;

export function validateAwardTemplate(
  t: Pick<AwardTemplate, "name" | "kind" | "levels" | "certificate">,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!t.name.trim()) errors.name = "Name the award";
  if (!Object.hasOwn(AWARD_KIND_LABEL, t.kind)) errors.kind = "Pick an award type from the list";
  if ((t.kind === "belt_grading" || t.kind === "swim_level") && t.levels.length < 2)
    errors.levels = "List at least two levels, lowest first";
  if (new Set(t.levels.map((l) => l.trim().toLowerCase())).size !== t.levels.length)
    errors.levels = "Each level must be different";
  if (!t.certificate.title.trim()) errors["certificate.title"] = "Give the certificate a title";
  if (!CERTIFICATE_ACCENTS.includes(t.certificate.accent))
    errors["certificate.accent"] = "Pick a certificate colour: gold, silver, bronze or navy";
  const unknown = [...t.certificate.body.matchAll(/\{(\w+)\}/g)]
    .map((m) => m[1]!)
    .filter((k) => !(CERTIFICATE_PLACEHOLDERS as readonly string[]).includes(k));
  if (unknown.length) errors["certificate.body"] = `Unknown placeholder {${unknown[0]}}`;
  return errors;
}

/**
 * Why this award can't be issued, or null. `existing` = the athlete's awards (any template).
 * Levels must exist on the template and — for progressions — move past the athlete's
 * highest level so far; once-per-period templates can't repeat for the same period.
 */
export function checkAwardIssue(
  template: Pick<
    AwardTemplate,
    "id" | "kind" | "levels" | "oncePerPeriod" | "active" | "sportKey" | "name"
  >,
  input: { level: string | null; period: string | null; athleteSports: readonly SportKey[] },
  existing: readonly Pick<Award, "templateId" | "level" | "period" | "revokedAt">[],
): string | null {
  if (!template.active) return "This award template is archived";
  if (template.sportKey && !input.athleteSports.includes(template.sportKey))
    return `${template.name} is for another sport`;
  const live = existing.filter((a) => a.templateId === template.id && a.revokedAt === null);
  if (template.levels.length > 0) {
    if (!input.level) return "Choose a level";
    const idx = template.levels.indexOf(input.level);
    if (idx < 0) return `"${input.level}" isn't a level of ${template.name}`;
    const progression = template.kind === "belt_grading" || template.kind === "swim_level";
    if (progression) {
      const highest = Math.max(
        -1,
        ...live.map((a) => (a.level ? template.levels.indexOf(a.level) : -1)),
      );
      if (idx <= highest)
        return `Already awarded ${template.levels[highest]} — pick a higher level`;
    }
  }
  if (template.oncePerPeriod) {
    if (!input.period?.trim()) return "Say which period this award is for";
    if (live.some((a) => a.period === input.period)) return `Already awarded for ${input.period}`;
  }
  return null;
}

export interface CertificateView {
  awardId: Id<"award">;
  title: string;
  body: string;
  recipientName: string;
  awardName: string;
  level: string | null;
  period: string | null;
  academyName: string;
  issuedOn: string;
  accent: CertificateAccent;
  /** A verification code printed on the certificate (the award id's tail). */
  code: string;
}

/** Fills the template's placeholders. Unknown placeholders stay as typed. */
export function fillCertificate(body: string, values: Readonly<Record<string, string>>): string {
  return body.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
}

export function buildCertificate(input: {
  template: Pick<AwardTemplate, "name" | "certificate">;
  award: Pick<Award, "id" | "level" | "period" | "issuedAt">;
  athlete: { firstName: string; lastName: string };
  academyName: string;
  /** `issuedOn` as the viewer's locale shows it (the screen formats the date). */
  issuedOn: string;
}): CertificateView {
  const name = `${input.athlete.firstName} ${input.athlete.lastName}`.trim();
  const values: Record<string, string> = {
    name,
    award: input.template.name,
    level: input.award.level ?? "",
    period: input.award.period ?? "",
    academy: input.academyName,
    date: input.issuedOn,
  };
  return {
    awardId: input.award.id,
    title: fillCertificate(input.template.certificate.title, values),
    body: fillCertificate(input.template.certificate.body, values)
      .replace(/\s{2,}/g, " ")
      .trim(),
    recipientName: name,
    awardName: input.template.name,
    level: input.award.level,
    period: input.award.period,
    academyName: input.academyName,
    issuedOn: input.issuedOn,
    accent: input.template.certificate.accent,
    code: input.award.id.slice(-6).toUpperCase(),
  };
}

/** The minors consent rule, shared with the player card. */
export function certificateShareDecision(input: {
  age: number;
  guardianConsent: boolean;
}): ShareDecision {
  const d = cardShareDecision(input);
  if (d.allowed) return d;
  return {
    ...d,
    reason: "A guardian needs to give photo consent before this certificate can be shared.",
  };
}

/**
 * The certificate as it may leave the app. A minor's shows the first name only (in the
 * name and wherever the full name appears in the body). Throws when sharing isn't allowed.
 */
export function shareableCertificate(
  cert: CertificateView,
  athlete: { firstName: string },
  decision: ShareDecision,
): CertificateView {
  if (!decision.allowed) throw new Error(decision.reason);
  if (!decision.minor) return cert;
  const first = athlete.firstName.trim().split(/\s+/)[0] ?? athlete.firstName;
  return {
    ...cert,
    recipientName: first,
    body: cert.body.split(cert.recipientName).join(first),
    title: cert.title.split(cert.recipientName).join(first),
  };
}

/** "September 2026" for a date. */
export function awardPeriodOf(iso: Iso): string {
  const d = new Date(iso);
  return d.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}
