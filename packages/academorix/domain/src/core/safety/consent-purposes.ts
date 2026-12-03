/**
 * The consent purpose register (Legal v2.2 T05, ACA-2551; HIGH-adjacent, enforcement flag OFF in
 * production). One place that says, for every purpose the platform processes personal data for:
 *
 *  - which tier it sits in: `registration` (the first-use family consent a guardian gives once,
 *    covering the processing of their children's data and where it happens) or
 *    `separate_permission` (its own opt-in, apart from registration: photo, video, AI, ...);
 *  - where the decision is kept (the family ledger, the Consent Centre, wearables, settings);
 *  - which other purposes must stand first (a feature never rests on its own yes alone);
 *  - what a withdrawal stops and which derived copies it removes, and who does it;
 *  - which wording version a yes is given against (so a yes can be matched to the words read).
 *
 * Nothing here decides anything new: `consentPurposeResult` reads the Consent Centre's own "in
 * force" answer (`consentInForce`) and the family ledger's (`familyConsentGrantCurrent`), the ones
 * the gates (`aiConsentGranted`, `videoAnalysisGranted`, `skillsChallengesGranted`,
 * `leaderboardNameGranted`, `familyConsentUnlocked`) read, and the tests hold the two in step. What the register adds is the mapping legal asked for (registration consent versus
 * separate permissions), the effect of a decision (`consentDecisionEffect`: a wording change is
 * never a withdrawal) and the versioned audit proof (`consentProof`): the ids, the kind, the
 * version and the time of a decision, never a name, a note or the words themselves.
 *
 * Pure rules only: no I/O, no clock (callers pass `now`), no hashing library (the digest takes the
 * service's own SHA-256).
 */
import {
  type ConsentBasis,
  type ConsentCenterKind,
  type ConsentEntry,
  consentInForce,
  consentTextVersion,
  currentConsents,
} from "./consent";
import {
  FAMILY_CONSENT_KIND,
  FAMILY_CONSENT_VERSION,
  type FamilyConsentChannel,
  type FamilyConsentEntry,
  familyConsentGrantCurrent,
  latestFamilyConsent,
} from "./family-consent";
import { legalGateOpen } from "../platform/legal-gates";

// ── The register ────────────────────────────────────────────────────────────────────────────────

/** Every purpose, written out (an Encore-safe union: never derived from the array below). */
export type ConsentPurposeKey =
  | "registration_processing"
  | "photo"
  | "video"
  | "medical_sharing"
  | "emergency_treatment"
  | "transport"
  | "data_sharing"
  | "marketing"
  | "ai"
  | "video_analysis"
  | "leaderboard_name"
  | "skills_challenges"
  | "community_video"
  | "wearables"
  | "analytics";

export const CONSENT_PURPOSE_KEYS = [
  "registration_processing",
  "photo",
  "video",
  "medical_sharing",
  "emergency_treatment",
  "transport",
  "data_sharing",
  "marketing",
  "ai",
  "video_analysis",
  "leaderboard_name",
  "skills_challenges",
  "community_video",
  "wearables",
  "analytics",
] as const satisfies readonly ConsentPurposeKey[];

/** Registration consent (once, first use) versus a permission of its own. */
export type ConsentPurposeTier = "registration" | "separate_permission";

/** Where the decisions of a purpose are kept. */
export type ConsentPurposeStore = "family_ledger" | "consent_centre" | "wearables" | "settings";

/** Who answers for the athlete. */
export type ConsentPurposeDecider = "guardian_or_adult_athlete" | "member";

/** What a withdrawal does, and where it is done (a module path, never an id). */
export interface ConsentWithdrawalEffect {
  /** A short code, stable for tests and the audit trail. */
  code: string;
  /** The module that carries it out. */
  where: string;
}

export interface ConsentPurpose {
  key: ConsentPurposeKey;
  tier: ConsentPurposeTier;
  store: ConsentPurposeStore;
  /** The ledger kind: a Consent Centre kind, the family ledger's `data_processing`, or null. */
  kind: ConsentCenterKind | typeof FAMILY_CONSENT_KIND | null;
  decider: ConsentPurposeDecider;
  /** Purposes that must stand (be given) before this one counts. */
  requires: readonly ConsentPurposeKey[];
  /**
   * Purposes that must also stand for a child; an adult athlete decides for themselves and needs
   * none of them (a child's video analysis and skills challenges rest on the `video` yes too).
   */
  requiresForChild: readonly ConsentPurposeKey[];
  /** What a withdrawal stops and removes; empty when it only closes the gate. */
  onWithdraw: readonly ConsentWithdrawalEffect[];
}

const ASSISTANT = "services/academorix/assistant ai_consent";
const WEARABLES = "services/academorix/wearables family-withdrawal";
const VIDEO = "services/vision/video-analysis consent";
const MEDIA = "@academorix/domain canShowInMedia";
const COMMUNITY = "services/community/community data_lifecycle";

/**
 * The register. `requires` mirrors the gates that already exist: the first-use family consent
 * unlocks video analysis, Academorix AI and wearables (`FAMILY_CONSENT_FEATURES`); a child's
 * video analysis and skills challenges also need the `video` yes (`requiresForChild`).
 */
export const CONSENT_PURPOSES: Readonly<Record<ConsentPurposeKey, ConsentPurpose>> = {
  registration_processing: {
    key: "registration_processing",
    tier: "registration",
    store: "family_ledger",
    kind: FAMILY_CONSENT_KIND,
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [
      { code: "ai_drafts_deleted", where: ASSISTANT },
      { code: "wearable_links_paused", where: WEARABLES },
      { code: "family_gated_features_paused", where: VIDEO },
    ],
  },
  photo: {
    key: "photo",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "photo",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [
      { code: "media_blurred", where: MEDIA },
      {
        code: "card_photo_and_avatar_removed",
        where: "services/academorix/development consent-centre",
      },
    ],
  },
  video: {
    key: "video",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "video",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [
      { code: "media_blurred", where: MEDIA },
      { code: "video_derived_copies_purged", where: VIDEO },
    ],
  },
  medical_sharing: {
    key: "medical_sharing",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "medical_sharing",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [],
  },
  emergency_treatment: {
    key: "emergency_treatment",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "emergency_treatment",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [],
  },
  transport: {
    key: "transport",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "transport",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [],
  },
  data_sharing: {
    key: "data_sharing",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "data_sharing",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [],
  },
  marketing: {
    key: "marketing",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "marketing",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [{ code: "marketing_use_stops", where: MEDIA }],
  },
  ai: {
    key: "ai",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "ai",
    decider: "guardian_or_adult_athlete",
    requires: ["registration_processing"],
    requiresForChild: [],
    onWithdraw: [{ code: "ai_drafts_deleted", where: ASSISTANT }],
  },
  video_analysis: {
    key: "video_analysis",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "video_analysis",
    decider: "guardian_or_adult_athlete",
    requires: ["registration_processing"],
    requiresForChild: ["video"],
    onWithdraw: [{ code: "video_derived_copies_purged", where: VIDEO }],
  },
  leaderboard_name: {
    key: "leaderboard_name",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "leaderboard_name",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: [],
    onWithdraw: [{ code: "name_shown_as_anonymous_rank", where: VIDEO }],
  },
  skills_challenges: {
    key: "skills_challenges",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "skills_challenges",
    decider: "guardian_or_adult_athlete",
    requires: [],
    requiresForChild: ["video"],
    onWithdraw: [{ code: "video_derived_copies_purged", where: VIDEO }],
  },
  // ACA-3163 (CTO ruling 2 Dec, FIG-88): community live, clips and replays shown to the academy's
  // members. Photo consent must stand too (`communityMediaConsent`); a withdrawal holds the posts
  // with a clip that tag the athlete and deletes the replays of their audience.
  community_video: {
    key: "community_video",
    tier: "separate_permission",
    store: "consent_centre",
    kind: "community_video",
    decider: "guardian_or_adult_athlete",
    requires: ["photo"],
    requiresForChild: [],
    onWithdraw: [
      { code: "community_clips_held", where: COMMUNITY },
      { code: "community_replays_deleted", where: COMMUNITY },
    ],
  },
  wearables: {
    key: "wearables",
    tier: "separate_permission",
    store: "wearables",
    kind: null,
    decider: "guardian_or_adult_athlete",
    requires: ["registration_processing"],
    requiresForChild: [],
    onWithdraw: [{ code: "wearable_links_paused", where: WEARABLES }],
  },
  analytics: {
    key: "analytics",
    tier: "separate_permission",
    store: "settings",
    kind: null,
    decider: "member",
    requires: [],
    requiresForChild: [],
    onWithdraw: [{ code: "analytics_adapters_off", where: "@academorix/analytics" }],
  },
};

/** The purposes whose decisions live in a ledger this package can read (not wearables, settings). */
export type LedgerConsentPurposeKey =
  | "registration_processing"
  | "photo"
  | "video"
  | "medical_sharing"
  | "emergency_treatment"
  | "transport"
  | "data_sharing"
  | "marketing"
  | "ai"
  | "video_analysis"
  | "leaderboard_name"
  | "skills_challenges"
  | "community_video";

export const LEDGER_CONSENT_PURPOSES = [
  "registration_processing",
  "photo",
  "video",
  "medical_sharing",
  "emergency_treatment",
  "transport",
  "data_sharing",
  "marketing",
  "ai",
  "video_analysis",
  "leaderboard_name",
  "skills_challenges",
  "community_video",
] as const satisfies readonly LedgerConsentPurposeKey[];

export const isConsentPurposeKey = (v: unknown): v is ConsentPurposeKey =>
  typeof v === "string" && (CONSENT_PURPOSE_KEYS as readonly string[]).includes(v);

export const isLedgerConsentPurpose = (v: unknown): v is LedgerConsentPurposeKey =>
  typeof v === "string" && (LEDGER_CONSENT_PURPOSES as readonly string[]).includes(v);

/** The purpose a ledger kind belongs to; null for a kind the register does not know. */
export function consentPurposeForKind(kind: string): ConsentPurposeKey | null {
  return CONSENT_PURPOSE_KEYS.find((k) => CONSENT_PURPOSES[k].kind === kind) ?? null;
}

/** The purposes of one tier, in register order (registration first, as a consent step shows them). */
export function consentPurposesByTier(tier: ConsentPurposeTier): ConsentPurpose[] {
  return CONSENT_PURPOSE_KEYS.map((k) => CONSENT_PURPOSES[k]).filter((p) => p.tier === tier);
}

/**
 * The wording version a decision on this purpose is given against: the family consent's own
 * version for registration, the Consent Centre text version for a versioned kind, null for a
 * purpose with no versioned wording yet.
 */
export function consentPurposeVersion(purpose: ConsentPurposeKey): string | null {
  const kind = CONSENT_PURPOSES[purpose].kind;
  if (kind === FAMILY_CONSENT_KIND) return FAMILY_CONSENT_VERSION;
  return kind === null ? null : consentTextVersion(kind);
}

// ── What stands for an athlete ──────────────────────────────────────────────────────────────────

/**
 *  - `given`: a yes that counts today, and everything it requires stands;
 *  - `ask_again`: the latest decision is a yes to older words: the purpose pauses until the person
 *    answers again; nothing is deleted;
 *  - `blocked`: the purpose's own yes counts but a purpose it requires does not;
 *  - `not_given`: no decision, or the latest is a no (a withdrawal).
 */
export type ConsentPurposeStanding = "given" | "ask_again" | "blocked" | "not_given";

export interface ConsentPurposeResult {
  purpose: LedgerConsentPurposeKey;
  standing: ConsentPurposeStanding;
  /** May the purpose's processing happen now? True only for `given`. */
  effective: boolean;
  /** The required purposes that do not stand (set for `blocked`, empty otherwise). */
  blockedBy: ConsentPurposeKey[];
}

export interface ConsentPurposeInput {
  /** The Consent Centre ledger (any athletes; the athlete's own entries are read). */
  entries: readonly ConsentEntry[];
  /** The family ledger (kind `data_processing`). */
  familyEntries: readonly FamilyConsentEntry[];
  athleteId: string;
  /** The athlete is 18 or over: they decide for themselves and give no family consent. */
  adult?: boolean;
  now?: Date;
}

/** The purpose's own yes, with no dependency applied. */
function ownStanding(
  p: LedgerConsentPurposeKey,
  i: ConsentPurposeInput,
): "given" | "ask_again" | "not_given" {
  if (p === "registration_processing") {
    if (i.adult === true) return "given";
    const latest = latestFamilyConsent(i.familyEntries, i.athleteId);
    if (familyConsentGrantCurrent(latest)) return "given";
    return latest !== null && latest.granted ? "ask_again" : "not_given";
  }
  const now = i.now ?? new Date();
  const kind = CONSENT_PURPOSES[p].kind as ConsentCenterKind;
  const s = currentConsents(i.entries, i.athleteId, { now, adult: i.adult === true })[kind];
  if (consentInForce(kind, s, now)) return "given";
  return s.granted && s.askAgain === true ? "ask_again" : "not_given";
}

/**
 * Where one ledger purpose stands for one athlete. A dependency is read through the same function
 * (registration for AI and video analysis, the `video` yes for a child's), so the answer is the
 * one the gates give.
 */
export function consentPurposeResult(
  purpose: LedgerConsentPurposeKey,
  input: ConsentPurposeInput,
): ConsentPurposeResult {
  const own = ownStanding(purpose, input);
  if (own !== "given") return { purpose, standing: own, effective: false, blockedBy: [] };
  const def = CONSENT_PURPOSES[purpose];
  const needs = input.adult === true ? def.requires : [...def.requires, ...def.requiresForChild];
  // A required purpose this package cannot read (wearables, settings) never blocks here.
  const blockedBy = needs.filter(
    (r) => isLedgerConsentPurpose(r) && ownStanding(r, input) !== "given",
  );
  return blockedBy.length === 0
    ? { purpose, standing: "given", effective: true, blockedBy: [] }
    : { purpose, standing: "blocked", effective: false, blockedBy };
}

/** Every ledger purpose for one athlete, in register order. */
export function consentPurposeResults(input: ConsentPurposeInput): ConsentPurposeResult[] {
  return LEDGER_CONSENT_PURPOSES.map((p) => consentPurposeResult(p, input));
}

// ── What a decision does ────────────────────────────────────────────────────────────────────────

/** The latest decision before this one, as the ledger keeps it. */
export interface ConsentDecisionRef {
  granted: boolean;
  textVersion: string | null;
}

/**
 *  - `grant`: a yes where there was none (or a no);
 *  - `renew`: a yes against the current words where the standing yes was to older words: the person
 *    answered again; nothing was lost in between;
 *  - `reaffirm`: a yes where a current yes already stood (no change);
 *  - `withdraw`: a no after a yes: its withdrawal effects run (`CONSENT_PURPOSES[...].onWithdraw`);
 *  - `repeat_no`: a no where there was no yes: nothing to withdraw, nothing runs.
 * A wording change alone is never a decision, so it is never a withdrawal and never purges.
 */
export type ConsentDecisionEffect = "grant" | "renew" | "reaffirm" | "withdraw" | "repeat_no";

export function consentDecisionEffect(
  purpose: ConsentPurposeKey,
  before: ConsentDecisionRef | null,
  next: ConsentDecisionRef,
): ConsentDecisionEffect {
  if (!next.granted) return before !== null && before.granted ? "withdraw" : "repeat_no";
  if (before === null || !before.granted) return "grant";
  const current = consentPurposeVersion(purpose);
  const beforeCurrent = current === null || before.textVersion === current;
  const nextCurrent = current === null || next.textVersion === current;
  return !beforeCurrent && nextCurrent ? "renew" : "reaffirm";
}

/** The withdrawal effects a decision triggers: those of the purpose on a `withdraw`, else none. */
export function consentWithdrawalEffects(
  purpose: ConsentPurposeKey,
  effect: ConsentDecisionEffect,
): readonly ConsentWithdrawalEffect[] {
  return effect === "withdraw" ? CONSENT_PURPOSES[purpose].onWithdraw : [];
}

// ── The versioned audit proof ───────────────────────────────────────────────────────────────────

/** How the words a decision was given against compare with the words in force today. */
export type ConsentProofWording = "current" | "older" | "none_recorded" | "not_versioned";

/** What a ledger row says about a decision. Ids and codes only. */
export interface ConsentProofInput {
  purpose: ConsentPurposeKey;
  athleteId: string;
  granted: boolean;
  /** The user who decided (or, for `paper`, the staff member who attested). */
  decidedBy: string;
  /** ISO time of the decision. */
  decidedAt: string;
  textVersion: string | null;
  basis?: ConsentBasis;
  channel?: FamilyConsentChannel | null;
}

/**
 * The proof of one decision: enough to show, later, which words a person agreed to or withdrew
 * from, who decided, when, and how. Never a name, a note, the words themselves or a contact.
 */
export interface ConsentProof {
  v: 1;
  purpose: ConsentPurposeKey;
  tier: ConsentPurposeTier;
  athleteId: string;
  decision: "granted" | "withdrawn";
  decidedBy: string;
  decidedAt: string;
  /** The version recorded with the decision (null: none recorded). */
  textVersion: string | null;
  /** The version in force when the proof was made (null: the purpose has no versioned words). */
  currentVersion: string | null;
  wording: ConsentProofWording;
  basis: ConsentBasis;
  channel: FamilyConsentChannel | null;
}

export function consentProofWording(
  purpose: ConsentPurposeKey,
  textVersion: string | null,
): ConsentProofWording {
  const current = consentPurposeVersion(purpose);
  if (current === null) return "not_versioned";
  if (textVersion === null) return "none_recorded";
  return textVersion === current ? "current" : "older";
}

export function consentProof(input: ConsentProofInput): ConsentProof {
  return {
    v: 1,
    purpose: input.purpose,
    tier: CONSENT_PURPOSES[input.purpose].tier,
    athleteId: input.athleteId,
    decision: input.granted ? "granted" : "withdrawn",
    decidedBy: input.decidedBy,
    decidedAt: input.decidedAt,
    textVersion: input.textVersion,
    currentVersion: consentPurposeVersion(input.purpose),
    wording: consentProofWording(input.purpose, input.textVersion),
    basis: input.basis ?? "person",
    channel: input.channel ?? null,
  };
}

/** The proof as a Consent Centre row gives it; null for a kind the register does not know. */
export function consentProofFromEntry(
  e: Pick<ConsentEntry, "kind" | "athleteId" | "granted" | "by" | "at" | "textVersion" | "basis">,
): ConsentProof | null {
  const purpose = consentPurposeForKind(e.kind);
  if (purpose === null) return null;
  return consentProof({
    purpose,
    athleteId: e.athleteId,
    granted: e.granted,
    decidedBy: e.by,
    decidedAt: e.at,
    textVersion: e.textVersion,
    ...(e.basis === undefined ? {} : { basis: e.basis }),
  });
}

/** The proof as a family ledger row gives it. */
export function consentProofFromFamilyEntry(e: FamilyConsentEntry): ConsentProof {
  return consentProof({
    purpose: "registration_processing",
    athleteId: e.athleteId,
    granted: e.granted,
    decidedBy: e.by,
    decidedAt: e.at,
    textVersion: e.textVersion,
    channel: e.channel,
  });
}

/**
 * The proof's canonical text: fixed field order, no spaces, so the same decision always gives the
 * same bytes whatever built the object. The digest is taken over exactly this.
 */
export function consentProofCanonical(p: ConsentProof): string {
  return JSON.stringify([
    p.v,
    p.purpose,
    p.tier,
    p.athleteId,
    p.decision,
    p.decidedBy,
    p.decidedAt,
    p.textVersion,
    p.currentVersion,
    p.wording,
    p.basis,
    p.channel,
  ]);
}

/** The proof's digest, with the caller's SHA-256 (hex): the service stores it, the audit quotes it. */
export function consentProofDigest(p: ConsentProof, sha256Hex: (text: string) => string): string {
  return sha256Hex(consentProofCanonical(p));
}

// ── The enforcement flag (OFF in production) ────────────────────────────────────────────────────

/**
 * The platform flag behind purpose enforcement: `default` (follow the environment: off in
 * production, on in development, staging and tests), `on` or `off`, read like a legal gate
 * (`legalGateOpen`: only an explicit `on` opens it in production; a garbled value never does).
 * While off, the services keep today's gates exactly as they are.
 */
export const CONSENT_PURPOSE_ENFORCEMENT_FLAG = "consent.purposes.enforce";

export function consentPurposesEnforced(
  value: unknown,
  encoreEnvName: string | null | undefined,
): boolean {
  return legalGateOpen(value, encoreEnvName);
}
