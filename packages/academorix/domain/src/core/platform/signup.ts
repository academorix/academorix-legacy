import { isDataRegionId } from "./data-regions";
import { REGISTRY_SPORTS, type SportKey } from "../sports/sports";

/*
 * Self-serve sign-up rules shared by the backend (tenancy's sign-up endpoints), the fixture
 * adapter and the console's sign-up flow: the workspace slug, the countries we sell in and
 * the languages an academy can start in.
 */

/** Countries offered at sign-up: UAE, KSA and the rest of the GCC (ISO 3166-1 alpha-2). */
export const SIGNUP_COUNTRIES = ["AE", "SA", "BH", "KW", "OM", "QA"] as const;
export type SignupCountry = (typeof SIGNUP_COUNTRIES)[number];

/** Reporting currency an academy starts with, per country (changeable later in settings). */
export const SIGNUP_COUNTRY_CURRENCY: Readonly<Record<SignupCountry, string>> = {
  AE: "AED",
  SA: "SAR",
  BH: "BHD",
  KW: "KWD",
  OM: "OMR",
  QA: "QAR",
};

export const SIGNUP_LANGUAGES = ["en", "ar", "ru"] as const;
export type SignupLanguage = (typeof SIGNUP_LANGUAGES)[number];

/** Sports an academy can pick at sign-up (the registry's real sports; not `generic`). */
export const SIGNUP_SPORTS: readonly SportKey[] = REGISTRY_SPORTS;

export const isSignupCountry = (v: unknown): v is SignupCountry =>
  typeof v === "string" && (SIGNUP_COUNTRIES as readonly string[]).includes(v);
export const isSignupLanguage = (v: unknown): v is SignupLanguage =>
  typeof v === "string" && (SIGNUP_LANGUAGES as readonly string[]).includes(v);

// ADR 0014 §2: `^[a-z][a-z0-9-]{2,30}[a-z0-9]$` — one DNS label, 4–32 characters.
export const WORKSPACE_SLUG_MIN = 4;
export const WORKSPACE_SLUG_MAX = 32;

/**
 * Slugs nobody can claim: our own hosts and products, auth and app paths, and words that
 * would let a workspace impersonate Academorix. A slug is a host (`<slug>.academorix.com`,
 * ADR 0014 §2), so every host of the domain map is here too.
 */
export const RESERVED_WORKSPACE_SLUGS: ReadonlySet<string> = new Set([
  "academorix",
  "figentra",
  "email",
  "files",
  "go",
  "oauth",
  "ops",
  // Internal sites behind Access on the staging apex (360.academorix.online, pitch.academorix.online,
  // and the internal Worker's design., brand. and hub. hosts). academorix.online is also the staging
  // academy-website apex (25 Nov): its internal hosts are never an academy slug, so never a host
  // that may sign in (lead F45, services/id/identity/src/modules/sign_in/functions/sign-in-hosts.function.ts). The Oversight demo
  // host is reserved with Oversight below.
  "360",
  "pitch",
  "design",
  "brand",
  "hub",
  // Self-hosted support, CRM and error tracking hosts (ADR 0044).
  "crm",
  "errors",
  "sandbox",
  // Email DNS (apps/academorix/docs/src/internal/runbooks/email-deliverability.md: `send.`, the bounce return path) and the
  // preview host: ours, never an academy (lead F45, Wave 6).
  "send",
  "bounce",
  "preview",
  // The retired staging console host (`staging-app.`, apps/academorix/docs/src/internal/runbooks/review-loop.md, owner decision
  // 2026-10-03): ours, never an academy (lead F45, Wave 6).
  "staging-app",
  // Academy websites (ADR-0021 §4): `<slug>.academorix.site`, staging `<slug>.academorix.online`
  // (ACA-2095, 25 Nov). `sites` and `sites-staging` are the former apexes under academorix.com
  // (`<slug>.sites.academorix.com`, still redirecting); staging's one-label hosts
  // `<slug>-sites-staging.academorix.com` (ACA-2171) are reserved by the `-staging` pattern below.
  "sites",
  "sites-staging",
  "sso",
  // ACA-952 (PL-2): hosts of the domain that are never an academy. `send.`, `bounce.` and
  // `preview.` are listed above (the mail provider's sending and bounce hosts, the pull-request
  // previews); `turbo.` is the build cache. `staging` is below. Migration tenancy/47 checks no
  // academy or organization holds one of the five.
  "turbo",
  "tenants",
  "webhooks",
  "ws",
  "admin",
  "administrator",
  "api",
  "app",
  "apps",
  "assets",
  "auth",
  "billing",
  "blog",
  "cdn",
  "console",
  "dashboard",
  "demo",
  "dev",
  // The developer portal and the internal hub: hosts of the domain map, never a workspace.
  "developer",
  "developers",
  "docs",
  // The download host (installers, the updater feed) and the media host are ours.
  "download",
  "downloads",
  "help",
  "id",
  // The investor site: a host of ours kept out of the edge (apps/academorix/docs/src/internal/runbooks/edge.md), never an academy.
  "investors",
  "login",
  "logout",
  "mail",
  "media",
  "new",
  "official",
  // Oversight (a separate product, ADR product boundaries): its demo and app hosts on the apex.
  "oversight",
  "oversight-demo",
  "owner",
  "pay",
  "payments",
  "pricing",
  "root",
  "security",
  "settings",
  "signin",
  "sign-in",
  "signup",
  "sign-up",
  "staff",
  "staging",
  "static",
  "status",
  "studio",
  "support",
  "system",
  "test",
  "www",
]);

/**
 * Families of our own host labels, reserved as patterns so a new one is covered before anyone
 * lists it: every `<name>-staging` host (the self-hosted apps' staging copies, `support-staging.`,
 * `crm-staging.`, `errors-staging.`, apps/academorix/docs/src/internal/runbooks/infra-platform.md; the staging academy sites
 * `<slug>-sites-staging.`, ACA-2171, so no academy host can ever be a staging one) and the CI
 * cache servers (`turbo-cache.`, `turbo-cache-write.`). Lead F45, Wave 6.
 */
export const RESERVED_WORKSPACE_SLUG_PATTERNS: readonly RegExp[] = [/-staging$/, /^turbo-/];

export type WorkspaceSlugProblem = "invalid" | "reserved";

/** Lowercase, trimmed; the one normalisation every surface applies before checking. */
export function normalizeWorkspaceSlug(input: string): string {
  return input.trim().toLowerCase();
}

/**
 * Why a slug can't be used (format or reserved), or null when it can — uniqueness is the
 * server's answer. URL-safe: lowercase letters, digits and single hyphens, 4–32 characters,
 * starting with a letter and not ending with a hyphen.
 */
export function workspaceSlugProblem(slug: string): WorkspaceSlugProblem | null {
  // Reserved words first, so a short one ("api", "ops") says "reserved", not "invalid".
  if (RESERVED_WORKSPACE_SLUGS.has(slug)) return "reserved";
  if (RESERVED_WORKSPACE_SLUG_PATTERNS.some((p) => p.test(slug))) return "reserved";
  // ADR 0046: a region id is never a workspace (`api.<region>.academorix.com` is that region's
  // API host). Checked before the length rule: the ids are three letters, shorter than a slug, and
  // must say "reserved" (a short label is otherwise read as an old academy's slug by the sites).
  if (isDataRegionId(slug)) return "reserved";
  if (slug.length < WORKSPACE_SLUG_MIN || slug.length > WORKSPACE_SLUG_MAX) return "invalid";
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug)) return "invalid";
  // `<slug>-sandbox` is the sandbox host of `<slug>` (ADR 0014 §2), never a workspace of its own.
  if (slug.endsWith("-sandbox")) return "reserved";
  return null;
}

/** A slug suggestion from an academy name ("Al Noor FC" → "al-noor-fc"); may still be taken. */
export function suggestWorkspaceSlug(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, WORKSPACE_SLUG_MAX)
    .replace(/-+$/g, "");
  const slug = /^[a-z]/.test(base) ? base : base ? `academy-${base}` : "";
  return slug.length >= WORKSPACE_SLUG_MIN ? slug.slice(0, WORKSPACE_SLUG_MAX) : "";
}

export interface AcademySignupDraft {
  name: string;
  sports: readonly string[];
  country: string;
  language: string;
  slug: string;
}

export interface SignupFieldError {
  field: "name" | "sports" | "country" | "language" | "slug";
  message: string;
}

/** Field-level checks for the academy step (the server repeats them; uniqueness is its call). */
export function validateAcademySignup(d: AcademySignupDraft): SignupFieldError[] {
  const out: SignupFieldError[] = [];
  const name = d.name.trim();
  if (name.length < 2) out.push({ field: "name", message: "Enter your academy's name" });
  else if (name.length > 80) out.push({ field: "name", message: "80 characters at most" });
  if (d.sports.length === 0) out.push({ field: "sports", message: "Pick at least one sport" });
  else if (d.sports.some((s) => !(SIGNUP_SPORTS as readonly string[]).includes(s)))
    out.push({ field: "sports", message: "Unknown sport" });
  if (!isSignupCountry(d.country)) out.push({ field: "country", message: "Pick a country" });
  if (!isSignupLanguage(d.language)) out.push({ field: "language", message: "Pick a language" });
  const problem = workspaceSlugProblem(normalizeWorkspaceSlug(d.slug));
  if (problem === "invalid")
    out.push({
      field: "slug",
      message: `${WORKSPACE_SLUG_MIN}–${WORKSPACE_SLUG_MAX} lowercase letters, numbers and hyphens, starting with a letter`,
    });
  if (problem === "reserved") out.push({ field: "slug", message: "That address is reserved" });
  return out;
}

/**
 * The data processing agreement an academy accepts when it is founded (`apps/academorix/docs/src/internal/policies/legal/v1.0.5/dpa.*.md`,
 * version 1.0.5, the text the site serves; the academy is the controller,
 * Figentra Technologies FZ-LLC the processor). Tenancy records the version on the academy with when
 * and by whom (`tenants.dpa_version_accepted`, `dpa_accepted_at`, `dpa_accepted_by`); an academy
 * that recorded "v1.0", "v1.0.1" or "v1.0.2" keeps the record (v1.0.1 and v1.0.2 are non-material,
 * ACA-2547, ACA-2753; v1.0.3, the AI route, is material, ACA-3058, so it is asked to accept again
 * through the agreements step; v1.0.4, the brand in Arabic script, is a non-material correction of
 * v1.0.3, ACA-3058; v1.0.5, the owner-signed interim EU hosting in Helsinki, Finland, is material,
 * ACA-3137, so it is asked to accept again). A new DPA version is a new value here, with the legal
 * text.
 */
export const DPA_VERSION = "v1.0.6";

/**
 * The version recorded for academies founded before acceptance was recorded (tenancy migration 65):
 * they signed up under v1.0, but nobody recorded when or who, so both stay empty.
 */
export const DPA_VERSION_PRE_RECORD = "v1.0 (pre-record)";
