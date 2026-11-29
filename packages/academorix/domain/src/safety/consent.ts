/**
 * Consent center: one toggle per purpose, each an append-only history of
 * decisions. Consent is opt-in (no decision ⇒ not granted). Photo/video
 * consent is enforced in team media: athletes without it are blurred, and
 * marketing use additionally needs marketing consent.
 */
import type { Id, Iso } from "../ids";

export type ConsentCenterKind =
  | "photo"
  | "video"
  | "medical_sharing"
  | "data_sharing"
  | "marketing"
  | "ai"
  | "video_analysis"
  // Skills challenges (AI scope wave 2, video.skillsChallenges): first name on team leaderboards.
  | "leaderboard_name"
  // Skills challenges: filming at home on a phone, the count, and the team's anonymous ranks.
  | "skills_challenges";

export const CONSENT_CENTER_KINDS: readonly ConsentCenterKind[] = [
  "photo",
  "video",
  "medical_sharing",
  "data_sharing",
  "marketing",
  "ai",
  "video_analysis",
  "leaderboard_name",
  "skills_challenges",
];

/**
 * Owner decision D3 (21 Nov 2026): a family is asked to consent only to what their academy
 * actually uses. The feature behind a kind that is optional; a kind not listed here (photo, video,
 * medical sharing, data sharing) is always shown.
 */
export type ConsentFeature =
  | "marketing"
  | "videoAnalysis"
  | "skillsChallenges"
  | "leaderboardNames"
  | "ai";

export const CONSENT_KIND_FEATURE: Readonly<Partial<Record<ConsentCenterKind, ConsentFeature>>> = {
  marketing: "marketing",
  video_analysis: "videoAnalysis",
  skills_challenges: "skillsChallenges",
  leaderboard_name: "leaderboardNames",
  ai: "ai",
};

/**
 * The server's answers per feature (module / capability flags, the names setting). `ai` is the
 * academy's own AI switch, never the platform engine, which only picks the provider (CTO ruling
 * ACA-2588, 28 Nov 2026).
 */
export type ConsentFeatureAnswers = Readonly<Partial<Record<ConsentFeature, boolean>>>;

/**
 * The kinds to show for these answers, in CONSENT_CENTER_KINDS order. Fails closed: a feature
 * counts as on only for an explicit `true`, so an answer that is missing (config unreadable)
 * hides its kind. Hiding never clears a stored answer; it only leaves the kind out of the view.
 */
export function visibleConsentKinds(
  on: ConsentFeatureAnswers | null | undefined,
): ConsentCenterKind[] {
  return CONSENT_CENTER_KINDS.filter((k) => {
    const feature = CONSENT_KIND_FEATURE[k];
    return feature === undefined || on?.[feature] === true;
  });
}

export const CONSENT_CENTER_LABELS: Record<
  ConsentCenterKind,
  { label: string; description: string }
> = {
  photo: {
    label: "Photos",
    description: "Your child may appear in team photos shared with the squad's families.",
  },
  video: {
    label: "Video",
    description: "Your child may appear in training and match video used for coaching.",
  },
  medical_sharing: {
    label: "Medical sharing",
    description:
      "The on-duty coach may see allergies, conditions and emergency contacts during sessions.",
  },
  data_sharing: {
    label: "Data sharing",
    description:
      "Results and attendance may be shared with leagues and federations your child competes in.",
  },
  marketing: {
    label: "Marketing",
    description:
      "Photos or video of your child may appear on the academy's website and social channels.",
  },
  // C9 (owner decision; docs/AI.md "Per-child AI consent"): opt-in, no decision = no. Without a
  // yes, Academorix AI runs without this child's data (or says the guardian hasn't allowed it).
  // The text lists everything any AI capability sends about the child (assistant context.ts,
  // Studio AI) and says who reads the result: coaches, and families directly in the app.
  ai: {
    label: "Academorix AI",
    description:
      "Your child's first name, age, teams, squad role and shirt number, attendance and register status, assessment results, and your session balances and invoice lines may be sent to Academorix AI, outside Qatar: Anthropic's Claude API in the United States, or Amazon Bedrock in the EU (Sweden) if Academorix switches to it. The data itself is hosted on Google Cloud in Doha, Qatar. It drafts briefs and suggestions for coaches, and answers you read directly in the app. Never medical, safeguarding or message records, and never used to train AI.",
  },
  // Phase 5a (ADR 0041, docs/policies/ai-consent-texts.md part B1): opt-in, apart from photo,
  // video and AI; a guardian decides it per child, an adult athlete for themselves. No decision
  // = no (videoAnalysisGranted). Wording VIDEO_ANALYSIS_CONSENT_TEXT_VERSION: hosted on Google
  // Cloud in Doha, Qatar (ACA-2125); analysed on secure servers in the EU, or in the US if the EU
  // is unavailable, where nothing is kept (CTO ruling of 27 Nov 2026, the family consent's words).
  video_analysis: {
    label: "Video analysis",
    description:
      "Cameras at the field may record your child's training and matches so the academy can measure movement, such as distance, speed and sprints, and make short clips for your child's coaches and you. Players are found by shirt number and confirmed by a coach, never by face. Video is hosted on Google Cloud in Doha, Qatar. Video analysis runs on secure servers in the EU, or in the US if the EU is unavailable, and nothing is kept there. Raw video is deleted after 30 days.",
  },
  // Skills challenges (AI scope wave 2; docs/policies/dpia-video-analysis.md section 16): opt-in,
  // a guardian decides it per child, an adult athlete for themselves. Without it other families
  // see an anonymous rank, even when the academy shows names (leaderboardNameGranted).
  leaderboard_name: {
    label: "Name on skills leaderboards",
    description:
      "When the academy shows names on a team's skills challenge leaderboard, your child's first name may appear next to their score for teammates' families. Without this, other families see only an anonymous rank. Coaches always see the whole team.",
  },
  // Skills challenges (AI scope wave 2; docs/policies/ai-consent-texts.md part B11, DPIA section
  // 16): its own opt-in, because a phone clip filmed at home, its sound and a team rank are not
  // what the field-camera `video_analysis` text covers. A guardian decides it per child, an adult
  // athlete for themselves. No decision = no (skillsChallengesGranted).
  skills_challenges: {
    label: "Skills challenges",
    description:
      "You may film your child doing a skills challenge their coach sets, such as keep-ups, on your own phone, up to 60 seconds each. The clip may show your home in the background. Its sound is removed before it is measured and is never listened to. Only a count or time is measured, from your child's movement and the ball, never by face or voice. Your child's coaches see every result. Teammates' families see your child's score only as an anonymous rank on the team leaderboard, with a first name only if you also allow \"Name on skills leaderboards\". Clips are hosted on Google Cloud in Doha, Qatar. They are analysed on secure servers in the EU, or in the US if the EU is unavailable, and nothing is kept there. Clips are deleted within 30 days.",
  },
};

/**
 * Phase 5a (ADR 0041, docs/policies/ai-consent-texts.md part B): may this athlete be identified in
 * match video and get measured stats? Opt-in: a current `video_analysis` yes (its own kind, apart
 * from photo and AI) AND a current `video` yes (they may appear in coaching video). An adult
 * athlete decides `video_analysis` for themselves and has no guardian to decide `video`, so for an
 * adult (`adult: true`) the `video_analysis` yes alone is enough. Without it the athlete stays
 * unidentified.
 */
export function videoAnalysisGranted(
  entries: readonly ConsentEntry[],
  athleteId: string,
  adult = false,
): boolean {
  const c = currentConsents(entries, athleteId);
  return consentGrantCurrent("video_analysis", c.video_analysis) && (adult || c.video.granted);
}

/**
 * The version of the AI consent wording (the guardian's text above and the adult athlete's own,
 * `mobile.safety.consentKind.ai.description` / `.descriptionSelf`). Every new "ai" decision records
 * it, so a yes can be matched to the words the person read. Bump it whenever either text changes.
 * 2026-11-13.1 (docs/policies/ai-consent-texts.md A9): stored in the UAE, processed outside it by
 * the Claude API (United States) or Amazon Bedrock (EU, Sweden). 2026-11-23.1 (ACA-2125, DPA v1.0
 * section 8): "stays stored in the UAE" became "is hosted on Google Cloud in Doha, Qatar", and
 * "outside the UAE" became "outside Qatar". Decisions made before versions were recorded carry none.
 */
export const AI_CONSENT_TEXT_VERSION = "2026-11-23.1";

/**
 * The version of the video analysis consent wording (`CONSENT_CENTER_LABELS.video_analysis` and
 * `mobile.safety.consentKind.video_analysis.description`). Every new `video_analysis` decision
 * records it, so a yes can be matched to the words the person read. Bump it whenever the text
 * changes. 2026-11-13.1 (docs/policies/ai-consent-texts.md B1, updated 2026-11-12): "stored only in
 * the UAE; if it is processed in Ireland (EU), nothing is kept there" replaced "Video stays in the
 * UAE". 2026-11-23.1 (ACA-2125): "Video is hosted on Google Cloud in Doha, Qatar" replaced "stored
 * only in the UAE". 2026-11-27.1 (CTO ruling of 27 Nov 2026, the first-use family consent's
 * processing words): "Video analysis runs on secure servers in the EU, or in the US if the EU is
 * unavailable, and nothing is kept there" replaced "if it is processed in Ireland (EU), nothing is
 * kept there"; a yes to 2026-11-23.1 is asked again. Decisions made before versions were recorded
 * carry none.
 */
export const VIDEO_ANALYSIS_CONSENT_TEXT_VERSION = "2026-11-27.1";

/**
 * The version of the skills challenges consent wording (texts B11). Bump it with the text.
 * 2026-11-13.2: "may pick up sound" became "its sound is removed before it is measured" (the
 * worker decodes frames only, `-an`). 2026-11-23.1 (ACA-2125): "Clips are hosted on Google Cloud in
 * Doha, Qatar" replaced "stored only in the UAE". 2026-11-27.1 (CTO ruling of 27 Nov 2026): "They
 * are analysed on secure servers in the EU, or in the US if the EU is unavailable, and nothing is
 * kept there" replaced "if they are processed in Ireland (EU), nothing is kept there".
 */
export const SKILLS_CHALLENGES_CONSENT_TEXT_VERSION = "2026-11-27.1";

/**
 * The version of the photo consent wording (`CONSENT_CENTER_LABELS.photo` and
 * `mobile.safety.consentKind.photo.description`: "Your child may appear in team photos shared with
 * the squad's families."). Every new `photo` decision records it, so a yes can be matched to the
 * words the person read. Bump it whenever the text changes. 2026-11-27.1 (ACA-1883, CTO decision on
 * x-20): the first recorded version. Photo decisions made before carry none and are read by the
 * academy's `consent.photo.reaskUnversioned` setting (`readUnversionedPhoto`).
 */
export const PHOTO_CONSENT_TEXT_VERSION = "2026-11-27.1";

/** The wording version per consent kind; a kind not listed has no versioned text yet. */
export const CONSENT_TEXT_VERSIONS: Readonly<Partial<Record<ConsentCenterKind, string>>> = {
  photo: PHOTO_CONSENT_TEXT_VERSION,
  ai: AI_CONSENT_TEXT_VERSION,
  video_analysis: VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
  skills_challenges: SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
};

/** The wording version a new decision of this kind is given against; null when unversioned. */
export function consentTextVersion(kind: ConsentCenterKind): string | null {
  return CONSENT_TEXT_VERSIONS[kind] ?? null;
}

/** Consent kinds an adult athlete (18+) decides for themselves; a guardian decides every kind. */
export const SELF_DECIDED_CONSENT_KINDS: readonly ConsentCenterKind[] = [
  "ai",
  "video_analysis",
  "leaderboard_name",
  "skills_challenges",
];

/**
 * Skills challenges: may this athlete record attempts, be scored and appear (anonymously) on the
 * team leaderboard? Opt-in: a current `skills_challenges` yes AND, for a child, a current `video`
 * yes (they appear in video used for coaching). An adult decides for themselves, so for an adult
 * (`adult: true`) the `skills_challenges` yes alone is enough. The `video_analysis` consent does
 * not cover it: its text is about cameras at the field, with no sound and no rank.
 */
export function skillsChallengesGranted(
  entries: readonly ConsentEntry[],
  athleteId: string,
  adult = false,
): boolean {
  const c = currentConsents(entries, athleteId);
  return (
    consentGrantCurrent("skills_challenges", c.skills_challenges) && (adult || c.video.granted)
  );
}

/**
 * Venue cameras (ACA-2830): may this athlete be in a camera recording at all? The automatic
 * consent gate arms a camera only when every checked-in athlete passes this. Opt-in: a child needs
 * a current `video` yes from a guardian ("may appear in training and match video used for
 * coaching"); an adult decides for themselves, so an adult's own `video` yes or `video_analysis`
 * yes (whose text names cameras at the field) is enough. Being recorded is not being measured or
 * named: that still needs `videoAnalysisGranted`.
 */
export function filmingGranted(
  entries: readonly ConsentEntry[],
  athleteId: string,
  adult = false,
): boolean {
  const c = currentConsents(entries, athleteId);
  if (c.video.granted) return true;
  return adult && consentGrantCurrent("video_analysis", c.video_analysis);
}

/**
 * Skills challenges: may this athlete's first name appear on a team leaderboard other families
 * see? Opt-in: only a current `leaderboard_name` yes (and only while the academy shows names).
 */
export function leaderboardNameGranted(
  entries: readonly ConsentEntry[],
  athleteId: string,
): boolean {
  return currentConsents(entries, athleteId).leaderboard_name.granted;
}

/**
 * C9: may this child's data be sent to Academorix AI? Opt-in: only an explicit yes, given against
 * the current AI consent text (ACA-2125: a yes to older words is "ask again").
 */
export function aiConsentGranted(entries: readonly ConsentEntry[], athleteId: string): boolean {
  return consentGrantCurrent("ai", currentConsents(entries, athleteId).ai);
}

/**
 * A yes that counts today (ACA-2125, CTO privacy ruling): granted AND, for a kind with versioned
 * wording (ai, video_analysis, skills_challenges), given against the current wording
 * (`textVersion === consentTextVersion(kind)`). A yes to older words is "ask again": the feature
 * pauses for that athlete until the guardian (an adult athlete for themselves) answers again on
 * the next open. Nothing is deleted and the old row stays as history: a wording change is never a
 * withdrawal, so it never triggers a purge. A kind without versioned wording needs the yes only.
 * Photo gates read `consentInForce`, which adds the academy's grace for a photo yes given before
 * the photo wording had a version (ACA-1883).
 */
export function consentGrantCurrent(
  kind: ConsentCenterKind,
  s: Pick<ConsentState, "granted" | "textVersion">,
): boolean {
  const current = consentTextVersion(kind);
  return s.granted && (current === null || s.textVersion === current);
}

/** The academy setting that asks a photo yes with no wording version again (ACA-1883). */
export const PHOTO_REASK_SETTING = "consent.photo.reaskUnversioned";

/** How long a photo yes with no wording version still counts once it is asked again (ACA-1883). */
export const UNVERSIONED_PHOTO_GRACE_DAYS = 30;

/**
 * ACA-1883 (CTO decision on x-20, the protective option): how an academy reads a photo yes given
 * before the photo wording had a version. The academy setting `consent.photo.reaskUnversioned`
 * (default on) asks it again with the current wording at the next app open; the old yes still
 * counts for UNVERSIONED_PHOTO_GRACE_DAYS from when the re-ask began for the academy, then counts
 * as no until the person answers again. The new answer is stamped with the version and audited.
 * With the setting off such a yes counts as before and nobody is asked.
 */
export interface UnversionedPhotoPolicy {
  /** `consent.photo.reaskUnversioned`. */
  reask: boolean;
  /** When the re-ask began for the academy; null: it begins now (the grace runs from now). */
  openedAt: Iso | null;
}

/** The setting's default with no window recorded yet: ask again, the old yes counts for now. */
export const DEFAULT_UNVERSIONED_PHOTO_POLICY: UnversionedPhotoPolicy = {
  reask: true,
  openedAt: null,
};

/** The time an unversioned photo yes stops counting under this policy. */
export function unversionedPhotoGraceUntil(policy: UnversionedPhotoPolicy, now: Date): Iso {
  const from = policy.openedAt ? Date.parse(policy.openedAt) : now.getTime();
  return new Date(from + UNVERSIONED_PHOTO_GRACE_DAYS * 86_400_000).toISOString() as Iso;
}

/**
 * The photo state as the academy reads it (ACA-1883). Only the latest decision when it is a yes
 * with no wording version is touched: with the setting off it counts and is not asked again; with
 * it on it is asked again (`askAgain`) and counts until `graceUntil`. `granted` stays the record;
 * gates read `consentInForce`.
 */
export function readUnversionedPhoto(
  s: ConsentState,
  policy: UnversionedPhotoPolicy,
  now: Date,
): ConsentState {
  if (!s.granted || s.at === null || (s.textVersion ?? null) !== null) return s;
  if (!policy.reask) return { ...s, askAgain: false };
  return { ...s, askAgain: true, graceUntil: unversionedPhotoGraceUntil(policy, now) };
}

/**
 * A yes that counts now. For every kind it is `consentGrantCurrent`, except a photo yes with no
 * wording version (ACA-1883): it counts while the academy does not ask it again, or until its
 * `graceUntil`, then counts as no until the person answers again. Read the state through
 * `currentConsents` with the academy's `UnversionedPhotoPolicy`.
 */
export function consentInForce(
  kind: ConsentCenterKind,
  s: Pick<ConsentState, "granted" | "textVersion" | "askAgain" | "graceUntil">,
  now: Date = new Date(),
): boolean {
  if (!s.granted) return false;
  if (kind === "photo" && (s.textVersion ?? null) === null)
    return !s.askAgain || (!!s.graceUntil && now.getTime() < Date.parse(s.graceUntil));
  return consentGrantCurrent(kind, s);
}

/** One decision. Never edited or deleted; the latest per kind wins. */
export interface ConsentEntry {
  id: string; // cns_…
  athleteId: Id<"athlete">;
  kind: ConsentCenterKind;
  granted: boolean;
  by: Id<"user">;
  byName: string;
  at: Iso;
  note: string | null;
  /**
   * The wording version the decision was given against (`consentTextVersion`); null for a kind
   * without a versioned text and for decisions recorded before versions were kept.
   */
  textVersion: string | null;
}

export interface ConsentState {
  /** The latest decision's answer (the record). Gates use `consentGrantCurrent`, not this. */
  granted: boolean;
  at: Iso | null;
  byName: string | null;
  /** The wording version the latest decision was given against (null: none recorded). */
  textVersion?: string | null;
  /**
   * The latest decision is a yes to an older wording of a versioned kind (ACA-2125): ask again.
   * The feature is paused for the athlete until the person answers again; nothing is deleted.
   * ACA-1883: also a photo yes with no wording version while the academy asks it again.
   */
  askAgain?: boolean;
  /**
   * ACA-1883: a photo yes with no wording version that is asked again still counts until this
   * time, then counts as no until the person answers again. Absent for every other state.
   */
  graceUntil?: Iso | null;
}

export function currentConsents(
  entries: readonly ConsentEntry[],
  athleteId: string,
  /**
   * How the academy reads a photo yes with no wording version (ACA-1883); the setting's default
   * when not given. `now` is the time the grace is measured against.
   */
  opts: { unversionedPhoto?: UnversionedPhotoPolicy; now?: Date } = {},
): Record<ConsentCenterKind, ConsentState> {
  const out = {} as Record<ConsentCenterKind, ConsentState>;
  for (const k of CONSENT_CENTER_KINDS)
    out[k] = { granted: false, at: null, byName: null, textVersion: null, askAgain: false };
  for (const e of entries) {
    if (e.athleteId !== athleteId) continue;
    const cur = out[e.kind];
    if (cur.at === null || e.at >= cur.at) {
      const textVersion = e.textVersion ?? null;
      out[e.kind] = {
        granted: e.granted,
        at: e.at,
        byName: e.byName,
        textVersion,
        askAgain: e.granted && !consentGrantCurrent(e.kind, { granted: true, textVersion }),
      };
    }
  }
  out.photo = readUnversionedPhoto(
    out.photo,
    opts.unversionedPhoto ?? DEFAULT_UNVERSIONED_PHOTO_POLICY,
    opts.now ?? new Date(),
  );
  return out;
}

export function consentHistory(
  entries: readonly ConsentEntry[],
  athleteId: string,
  kind?: ConsentCenterKind,
): ConsentEntry[] {
  return entries
    .filter((e) => e.athleteId === athleteId && (kind === undefined || e.kind === kind))
    .sort((a, b) => b.at.localeCompare(a.at));
}

export type MediaKind = "photo" | "video";
export type MediaPurpose = "team" | "marketing";

/** Photo-consent enforcement: may this athlete appear unblurred in this media? */
export function canShowInMedia(
  athleteId: string,
  entries: readonly ConsentEntry[],
  media: MediaKind = "photo",
  purpose: MediaPurpose = "team",
): boolean {
  const c = currentConsents(entries, athleteId);
  if (!consentInForce(media, c[media])) return false;
  return purpose === "team" || c.marketing.granted;
}

/** Split a set of tagged athletes into shown and blurred for one piece of media. */
export function mediaBlurList(
  athleteIds: readonly string[],
  entries: readonly ConsentEntry[],
  media: MediaKind = "photo",
  purpose: MediaPurpose = "team",
): { show: string[]; blur: string[] } {
  const show: string[] = [];
  const blur: string[] = [];
  for (const id of athleteIds) (canShowInMedia(id, entries, media, purpose) ? show : blur).push(id);
  return { show, blur };
}
