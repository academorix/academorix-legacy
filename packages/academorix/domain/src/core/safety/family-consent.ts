/**
 * First-use family consent (owner decision of 27 Nov 2026, logged on FIG-88; HIGH). Every parent
 * or guardian gives it once, on first use of the mobile app or the console as a guardian, before
 * anything else: it covers the processing of their children's data and where it happens (stored in
 * Helsinki, Finland, for now, returning to the Gulf when service there resumes; some features also
 * process data in other places: AI features in Sweden on Amazon Bedrock and in the United States
 * on Anthropic, and only the results are kept, stored with the rest of the data; the owner-signed
 * interim EU hosting package of 3 Dec 2026, FIG-88, part 4 rows 4 and 5), and links the legal
 * documents (privacy notice, DPA and its sub-processors). Until a child's family has
 * given it, the features that process the child's data stay off for that child: video analysis,
 * Academorix AI on the child, and wearables.
 *
 * It is recorded in the family consent ledger (services/care/safety `consents`, kind
 * `data_processing`): one row per child, by the guardian, with the version and the channel, never
 * the text. Like every consent kind the latest decision for a child wins, a withdrawal included,
 * and a yes to an older version is "ask again" (the feature pauses; nothing is deleted).
 *
 * Pure rules only: no I/O. The words live in the apps' catalogues (15 languages), under the keys
 * of `FAMILY_CONSENT_WORDING_KEYS`; the server stores and compares versions.
 */
import {
  LEGAL_VERSIONS,
  materialVersionOf,
  type LegalVersionInfo,
} from "../platform/legal-acceptance";
import { LEGAL_VERSION } from "../platform/requirements";

/** The consent ledger kind. Not a Consent Centre toggle: it has its own step and endpoints. */
export const FAMILY_CONSENT_KIND = "data_processing";
export type FamilyConsentKind = typeof FAMILY_CONSENT_KIND;

/**
 * The version of the family consent: the newest MATERIAL legal version and the wording's date
 * (`familyConsentVersionFor`). Bump the date whenever the words or the processing locations change;
 * a material legal version moves the legal part on its own. Either way every guardian is then asked
 * again on their next open and the gated features pause until they answer. A non-material legal
 * version (a correction that changes no right or duty, `material: false` in `LEGAL_VERSIONS`)
 * leaves it unchanged and asks nobody again (CTO ruling of 3 Dec 2026, ACA-3953): with v1.0.4 in
 * force it stayed `1.0.3+2026-11-29.1`; v1.0.5 (the interim EU hosting, a material change) makes
 * it `1.0.5+2026-12-03.1`. The apps carry the words in their catalogues and send THIS bundled value
 * with a yes, never the version the server reports (see `familyConsentAnswerMode`), so the ledger
 * only ever records a yes to the words the guardian was shown.
 * 2026-11-27.4 (CTO ruling of 27 Nov 2026, Idris; replaces .3): the storage point says the data is
 * stored in Qatar (Doha) and the processing point names every place outside Qatar with its provider
 * (AI features in Ireland on Amazon Bedrock and in the United States on Anthropic, video analysis
 * in the Netherlands on Google Cloud; only the results kept, stored in Qatar), in all 15 app
 * languages, never leaving the place unnamed (the words: `FAMILY_CONSENT_WORDING_KEYS`).
 * The locations below changed with them. A yes to .3 asks again. (2026-11-27.1 and .2 were never
 * released.)
 * 2026-11-28.1 (CTO ruling of 28 Nov 2026, ACA-2543; replaces 2026-11-27.4): Amazon Bedrock runs in
 * Sweden (eu-north-1), as the legal text in force says (DPA v1.0 Annex C: "Processed in the EU
 * (Sweden)"), so the processing point names Sweden for the AI features on Amazon Bedrock, not
 * Ireland, in all 15 app languages; the other places stay. A yes to .4 asks again.
 * 2026-11-29.1 (CTO ruling of 29 Nov 2026, FIG-88; replaces 2026-11-28.1): no machine-translated
 * legal or consent text. A language with no native review recorded shows both points in the
 * approved English (`legalTextWords` in @academorix/i18n): German, Turkish, Persian and Filipino
 * first, then every other language but English and Arabic, whose machine drafts are gone. The
 * places stay. The ledger records no language, so it cannot tell which guardians agreed to a
 * machine draft: every yes to 2026-11-28.1 asks again.
 * 2026-12-03.1 (ACA-3137, the owner-signed interim EU hosting package, part 4 rows 4 and 5; signed
 * by the owner, 3 Dec 2026, FIG-88; replaces 2026-11-29.1): the storage point says "Your data is
 * stored in Helsinki, Finland, for now. It returns to the Gulf when service there resumes." and the
 * processing point "Some features also process data in other places: AI features in Sweden
 * (Amazon Bedrock) and the United States (Anthropic). Only the results are kept, and they're stored
 * with the rest of your data." The package's bracketed video analysis place is left out (a CTO
 * point: Google Cloud is retired and production's video runner stays `fake`), so no video place
 * is listed. English and Arabic carry the signed words; every other language shows the English
 * (`legalTextWords`). It moves together with legal v1.0.5 (material): one bump, one re-ask.
 */
export const FAMILY_CONSENT_WORDING_VERSION = "2026-12-09.1"; // Hetzner pack C5 (ACA-4070)

/**
 * The family consent version while `legalVersion` is in force: the material version it rests on
 * (`materialVersionOf`), then the wording's date. A non-material legal version gives the same value
 * as the version it corrects; a material one gives a new value.
 */
export function familyConsentVersionFor(
  legalVersion: string,
  versions: readonly LegalVersionInfo[] = LEGAL_VERSIONS,
  wording: string = FAMILY_CONSENT_WORDING_VERSION,
): string {
  return `${materialVersionOf(legalVersion, versions)}+${wording}`;
}

/** The family consent version this release asks for (see above): `1.0.5+2026-12-03.1` under v1.0.5. */
export const FAMILY_CONSENT_VERSION = familyConsentVersionFor(LEGAL_VERSION);

/**
 * What the consent step offers, comparing the version the server asks for with the version of the
 * words this app carries (`bundled`, normally `FAMILY_CONSENT_VERSION` from this package):
 *  - `agree`: they match, so the guardian reads the current words and may agree;
 *  - `update`: they differ (an older store build or OTA, a console tab on an old bundle, or an app
 *    newer than the server): the app must not offer Agree. The phone asks to update the app, the
 *    console to reload the page. A yes is only ever sent with `bundled`, and the server refuses it
 *    when it is not the current version, so the ledger never records words that weren't shown.
 */
export type FamilyConsentAnswerMode = "agree" | "update";

export function familyConsentAnswerMode(
  serverVersion: string,
  bundled: string = FAMILY_CONSENT_VERSION,
): FamilyConsentAnswerMode {
  return serverVersion === bundled ? "agree" : "update";
}

/**
 * Where the guardian gave it. The ledger also holds `seed` for the demo world's families
 * (services/care/safety `seedDemoFamilyConsents`); no app sends it and the views show no channel.
 */
export type FamilyConsentChannel = "mobile" | "console";
export const FAMILY_CONSENT_CHANNELS: readonly FamilyConsentChannel[] = ["mobile", "console"];
export const isFamilyConsentChannel = (v: unknown): v is FamilyConsentChannel =>
  typeof v === "string" && (FAMILY_CONSENT_CHANNELS as readonly string[]).includes(v);

/**
 * The approved documents the step links to (public pages; the version is the legal version). The
 * sub-processors are the DPA's Annex C (`/legal/dpa#annex-c`), the one published list.
 */
export type FamilyConsentDocumentKind = "privacy_notice" | "dpa" | "sub_processors";
export interface FamilyConsentDocument {
  kind: FamilyConsentDocumentKind;
  version: string;
  path: string;
}
export const FAMILY_CONSENT_DOCUMENTS: readonly FamilyConsentDocument[] = [
  { kind: "privacy_notice", version: LEGAL_VERSION, path: "/legal/privacy" },
  { kind: "dpa", version: LEGAL_VERSION, path: "/legal/dpa" },
  { kind: "sub_processors", version: LEGAL_VERSION, path: "/legal/dpa#annex-c" },
];

/**
 * Where the data is stored and processed, as ISO 3166-1 country codes (the apps turn them into
 * words through `FAMILY_CONSENT_WORDING_KEYS`). Version 2026-12-03.1 (the owner-signed interim EU
 * hosting package, 3 Dec 2026, FIG-88): stored in Italy (`it`, Hetzner, Helsinki, Finland in
 * Milan, for now); AI features in Sweden (`se`, Amazon Bedrock, eu-north-1) and the United States
 * (`us`, Anthropic); no video analysis place (the package leaves it to the CTO).
 * Change a value only together with the words and a version bump: the wording drift test fails
 * when the words name other places.
 */
export const FAMILY_CONSENT_LOCATIONS = {
  storage: { provider: "aws", region: "eu-south-1", place: "it" },
  ai: ["se", "us"],
  video: [],
} as const;

/**
 * The one source of the words that say where the data is stored and processed: these two keys of
 * the shared catalogue (`packages/figentra/i18n/assets/lang/<lang>.json`, every app language). The
 * console and the mobile app draw the step from them, and `apps/academorix/docs/src/internal/policies/ai-consent-texts.md` and
 * the legal pages are checked against them (`packages/figentra/i18n/src/core/check/
 * family-consent-wording.test.ts`). No other file states these places in its own words.
 */
export const FAMILY_CONSENT_WORDING_KEYS = {
  storage: "familyConsent.point.storage.body",
  processing: "familyConsent.point.processing.body",
} as const;

/** The features that stay off for a child until the family consents. */
export type FamilyConsentFeature = "video_analysis" | "ai" | "wearables";
export const FAMILY_CONSENT_FEATURES: readonly FamilyConsentFeature[] = [
  "video_analysis",
  "ai",
  "wearables",
];

/** One family consent decision for one child, as the ledger keeps it. */
export interface FamilyConsentEntry {
  /** The ledger row's id, when read from the ledger: the last tie-break between equal times. */
  id?: string;
  athleteId: string;
  granted: boolean;
  /** The guardian who decided (a user id). */
  by: string;
  at: string;
  /** The version the decision was given against; null for none recorded. */
  textVersion: string | null;
  channel: FamilyConsentChannel | null;
}

/** A yes that counts today: granted, against the current version. */
export function familyConsentGrantCurrent(
  e: Pick<FamilyConsentEntry, "granted" | "textVersion"> | null | undefined,
): boolean {
  return !!e && e.granted && e.textVersion === FAMILY_CONSENT_VERSION;
}

/**
 * Does `e` stand over `out`? The later time wins. Two decisions at the same instant are ordered
 * the same way whatever order the rows were read in: a withdrawal stands over a yes (the safe
 * answer), then the greater ledger id, then the later row read.
 */
function standsOver(e: FamilyConsentEntry, out: FamilyConsentEntry): boolean {
  const at = Date.parse(e.at) - Date.parse(out.at);
  if (at !== 0) return at > 0;
  if (e.granted !== out.granted) return !e.granted;
  if (e.id !== undefined && out.id !== undefined && e.id !== out.id) return e.id > out.id;
  return true;
}

function latest(
  entries: readonly FamilyConsentEntry[],
  keep: (e: FamilyConsentEntry) => boolean,
): FamilyConsentEntry | null {
  let out: FamilyConsentEntry | null = null;
  for (const e of entries) if (keep(e) && (out === null || standsOver(e, out))) out = e;
  return out;
}

/** The decision that stands for a child: the latest, whoever made it (as for every consent kind). */
export function latestFamilyConsent(
  entries: readonly FamilyConsentEntry[],
  athleteId: string,
): FamilyConsentEntry | null {
  return latest(entries, (e) => e.athleteId === athleteId);
}

/** The latest decision one guardian made for one child. */
export function latestFamilyConsentBy(
  entries: readonly FamilyConsentEntry[],
  athleteId: string,
  userId: string,
): FamilyConsentEntry | null {
  return latest(entries, (e) => e.athleteId === athleteId && e.by === userId);
}

/**
 * May this child's data be processed by the gated features? An adult athlete (18+) decides for
 * themself and has no family consent to give, so for an adult (`adult: true`) it is always yes.
 * A child needs the standing decision to be a current yes.
 */
export function familyConsentUnlocked(
  entries: readonly FamilyConsentEntry[],
  athleteId: string,
  adult = false,
): boolean {
  return adult || familyConsentGrantCurrent(latestFamilyConsent(entries, athleteId));
}

/**
 * A guardian's own state:
 *  - `not_needed`: no child under 18 in this academy (nothing to consent for yet);
 *  - `given`: their own latest decision for every child is a current yes;
 *  - `ask_again`: some child's latest own decision is a yes to an older version (and none is a no
 *    or missing): the step shows again with the new version;
 *  - `required`: a child with no own decision, or a withdrawal.
 * `required` and `ask_again` block the app until the guardian answers.
 */
export type FamilyConsentState = "not_needed" | "given" | "ask_again" | "required";

export interface GuardianFamilyConsent {
  state: FamilyConsentState;
  /** The children the guardian still has to consent for (their own decision is not current). */
  pending: string[];
  /** The guardian's latest current yes (time, version, channel); null when none. */
  given: { at: string; version: string; channel: FamilyConsentChannel | null } | null;
}

export function guardianFamilyConsent(
  entries: readonly FamilyConsentEntry[],
  userId: string,
  childIds: readonly string[],
): GuardianFamilyConsent {
  const kids = [...new Set(childIds)];
  const own = kids.map((id) => latestFamilyConsentBy(entries, id, userId));
  const pending = kids.filter((_, i) => !familyConsentGrantCurrent(own[i]));
  let given: GuardianFamilyConsent["given"] = null;
  for (const e of own)
    if (familyConsentGrantCurrent(e) && (given === null || e!.at > given.at))
      given = { at: e!.at, version: e!.textVersion!, channel: e!.channel };
  if (kids.length === 0) return { state: "not_needed", pending: [], given: null };
  if (pending.length === 0) return { state: "given", pending, given };
  const stale = pending.every((id) => {
    const e = own[kids.indexOf(id)];
    return !!e && e.granted && e.textVersion !== FAMILY_CONSENT_VERSION;
  });
  return { state: stale ? "ask_again" : "required", pending, given };
}

/** Does this state block the guardian's app until they answer? */
export const familyConsentBlocks = (s: FamilyConsentState): boolean =>
  s === "required" || s === "ask_again";

// --- what the apps draw from the server's answer (never recomputed on a device, AGENTS rule 5) ---

/** The part of `GET /safety/family-consent` the apps' views read. */
export interface FamilyConsentStatusView {
  state: FamilyConsentState;
  blocking: boolean;
  canRecord: boolean;
  children: readonly { athleteId: string; unlocked: boolean; pending: boolean }[];
}

/**
 * Which consent step the app shows:
 *  - `first`: the guardian has not answered (or withdrew): the step blocks the app;
 *  - `again`: the version changed since their yes: the step blocks the app with the new version;
 *  - `read_only`: the step would block, but the academy is read-only so no answer can be recorded:
 *    the app explains and lets the guardian go on with the gated features off;
 *  - `given`: their consent stands (Settings shows it with a way to withdraw);
 *  - `not_needed`: no child under 18 here.
 */
export type FamilyConsentStepMode = "first" | "again" | "read_only" | "given" | "not_needed";

export function familyConsentStepMode(
  s: Pick<FamilyConsentStatusView, "state" | "blocking" | "canRecord">,
): FamilyConsentStepMode {
  if (s.blocking) return !s.canRecord ? "read_only" : s.state === "ask_again" ? "again" : "first";
  return s.state === "given" ? "given" : "not_needed";
}

/**
 * What a screen shows where video analysis, Academorix AI or wearables would work on one child:
 *  - `on`: the family consent stands for the child (the server says `unlocked`);
 *  - `give`: off, and the caller can give it (a path to the consent step);
 *  - `waiting`: off, the caller already said yes, and another guardian's later withdrawal stands;
 *  - `read_only`: off, and no answer can be recorded while the academy is read-only;
 *  - `not_family`: the caller is not this child's guardian (staff, an adult athlete): the server's
 *    refusal on the feature itself is what the screen shows.
 */
export type FamilyConsentChildView = "on" | "give" | "waiting" | "read_only" | "not_family";

export function familyConsentChildView(
  s: Pick<FamilyConsentStatusView, "canRecord" | "children"> | null | undefined,
  athleteId: string,
): FamilyConsentChildView {
  const child = s?.children.find((c) => c.athleteId === athleteId);
  if (!s || !child) return "not_family";
  if (child.unlocked) return "on";
  if (!s.canRecord) return "read_only";
  return child.pending ? "give" : "waiting";
}

/** The public site the legal documents are published on (the marketing site, apps/academorix/landing). */
export const LEGAL_SITE_ORIGIN = "https://academorix.com";

/**
 * The address of a document the step links to, in the reader's language where the site has it
 * (the legal pages are published in English and Arabic: `/ar/legal/…`).
 */
export function familyConsentDocumentUrl(
  path: string,
  locale: string,
  origin: string = LEGAL_SITE_ORIGIN,
): string {
  const base = origin.replace(/\/+$/, "");
  const rel = path.startsWith("/") ? path : `/${path}`;
  return `${base}${locale === "ar" ? "/ar" : ""}${rel}`;
}
