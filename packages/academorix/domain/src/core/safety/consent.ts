/**
 * Consent center: one toggle per purpose, each an append-only history of
 * decisions. Consent is opt-in (no decision ⇒ not granted). Photo/video
 * consent is enforced in team media: athletes without it are blurred, and
 * marketing use additionally needs marketing consent.
 */
import type { Id, Iso } from "../ids";
import { ageOn } from "../people/people";

export type ConsentCenterKind =
  | "photo"
  | "video"
  | "medical_sharing"
  // ACA-2584 (CTO ruling, FIG-88): the two people consents that had no Consent Centre kind moved
  // here, so the Consent Centre is the one store: emergency medical treatment, transport to fixtures.
  | "emergency_treatment"
  | "transport"
  | "data_sharing"
  | "marketing"
  | "ai"
  | "video_analysis"
  // Skills challenges (AI scope wave 2, video.skillsChallenges): first name on team leaderboards.
  | "leaderboard_name"
  // Skills challenges: filming at home on a phone, the count, and the team's anonymous ranks.
  | "skills_challenges"
  // ACA-3163 (CTO ruling 2 Dec, FIG-88): community live, clips and replays shown to the academy's
  // members. Its own kind and version; the coaching `video` kind is untouched.
  | "community_video";

export const CONSENT_CENTER_KINDS: readonly ConsentCenterKind[] = [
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
  | "ai"
  // ACA-3163: community live, clips and replays (the `community` module with the platform's
  // `community.video.available`); families are asked about community video only where it exists.
  | "communityVideo";

export const CONSENT_KIND_FEATURE: Readonly<Partial<Record<ConsentCenterKind, ConsentFeature>>> = {
  marketing: "marketing",
  video_analysis: "videoAnalysis",
  skills_challenges: "skillsChallenges",
  leaderboard_name: "leaderboardNames",
  ai: "ai",
  community_video: "communityVideo",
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

/**
 * ACA-3163 (CTO ruling 3 Dec 2026, FIG-88): kinds whose signed words speak only as a parent or
 * guardian ("my child") and have no signed first-person text for an adult athlete deciding for
 * themself. Until a self-voice text is signed for a kind, it is offered ONLY on the guardian path:
 * an adult athlete never sees it (phone, console, Consent Centre: `consentKindsShownTo`) and their
 * write is refused (`selfMayDecideConsentKind`, `safety_consent_not_for_adult_athlete`). Remove a
 * kind from this list only together with its signed self-voice words and a new wording version.
 */
export const GUARDIAN_VOICE_ONLY_CONSENT_KINDS: readonly ConsentCenterKind[] = ["community_video"];

/** Who is looking at a Consent Centre: a guardian, or the adult athlete reading their own (R6). */
export type ConsentViewer = "guardian" | "self";

/**
 * May an adult athlete decide this kind for themself? Every kind (R6, `SELF_DECIDED_CONSENT_KINDS`)
 * except those whose only signed words are a guardian's (`GUARDIAN_VOICE_ONLY_CONSENT_KINDS`):
 * nobody agrees to words written for someone else. An unknown kind is refused (fails closed).
 */
export function selfMayDecideConsentKind(kind: string): boolean {
  return (
    (CONSENT_CENTER_KINDS as readonly string[]).includes(kind) &&
    !(GUARDIAN_VOICE_ONLY_CONSENT_KINDS as readonly string[]).includes(kind)
  );
}

/**
 * The kinds one viewer is shown, from the academy's visible kinds (`visibleConsentKinds`), in the
 * same order. A guardian sees them all; an adult athlete reading their own never sees a kind with
 * guardian-only words (ACA-3163). Hiding never clears a stored answer.
 */
export function consentKindsShownTo(
  visible: readonly ConsentCenterKind[],
  viewer: ConsentViewer,
): ConsentCenterKind[] {
  return viewer === "self" ? visible.filter((k) => selfMayDecideConsentKind(k)) : [...visible];
}

/** Why an adult athlete's write for a guardian-voice-only kind is refused (ACA-3163). */
export const CONSENT_NOT_FOR_ADULT_ATHLETE =
  "This consent is asked of a parent or guardian. It is not offered to an adult athlete yet.";

/**
 * ACA-3163: the marker the community video consent words carried while they were a placeholder.
 * The owner signed the words on 3 Dec 2026 (FIG-88) and they replaced it everywhere (this label,
 * the console's `community` and the phone's `community.phone` locale namespaces, en + ar). The
 * guard test (@academorix/api `community-video-placeholder.test.ts`) fails if the marker ever
 * returns to any of them.
 */
export const COMMUNITY_VIDEO_CONSENT_PLACEHOLDER_MARKER =
  "PLACEHOLDER-ACA-3163-COMMUNITY-VIDEO-TEXT";

/**
 * ACA-3163: the owner-signed community video consent words in English (signed 3 Dec 2026, FIG-88;
 * the community DPIA's 3 Dec 2026 addition, section 4). Never re-word: a change is a new text for
 * the owner to sign and a new `COMMUNITY_VIDEO_CONSENT_TEXT_VERSION` (the interim EU package of
 * 3 Dec 2026, row 11, changed "outside the UAE" to "from its network around the world": version
 * 2026-12-03.2). The Arabic signed words live
 * in the apps' `ar` locale namespaces; every other language shows these English words with the
 * "translation pending review" line (ACA-2987 legal fallback).
 */
export const COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN = {
  title: "Community video",
  body: "I agree that my child may appear in live streams, clips and replays in the academy's community. Only signed-in members of this academy can watch. Cloudflare, our video provider, handles the video and may process and serve it from its network around the world. Replays are kept for the academy's replay period, 30 days at most. If I say no, staff must keep my child out of the camera's view. I can withdraw at any time in the Consent Centre. Clips tagged with my child are hidden within minutes and deleted within 30 days, except items kept as evidence for an open safety review, which are deleted 30 days after the review closes. Replays that may show my child are deleted. This is separate from coaching video.",
} as const;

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
  emergency_treatment: {
    label: "Emergency treatment",
    description:
      "If your child is hurt or unwell and you can't be reached, staff may arrange emergency medical treatment.",
  },
  transport: {
    label: "Transport to fixtures",
    description:
      "Your child may travel with academy staff or approved drivers to matches, tournaments and events.",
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
  // C9 (owner decision; apps/academorix/docs/src/internal/standards/ai.md "Per-child AI consent"): opt-in, no decision = no. Without a
  // yes, Academorix AI runs without this child's data (or says the guardian hasn't allowed it).
  // The text lists everything any AI capability sends about the child (assistant context.ts,
  // Studio AI) and says who reads the result: coaches, and families directly in the app. Its last
  // passage (ACA-2499, CTO decision 26 Nov on ACA-1422) covers "Ask about this match" and video
  // summaries: events and measured numbers only (agent/video-ask-facts.ts), named only for a track
  // a coach confirmed with the Video analysis yes too, only the team's coaches ask, and only where
  // the academy turned on `ai.video.ask.outsideUs`.
  ai: {
    label: "Academorix AI",
    description:
      "Your child's first name, age, teams, squad role and shirt number, attendance and register status, assessment results, and your session balances and invoice lines may be sent to Academorix AI, which processes it in Sweden and the United States: Anthropic's Claude API in the United States, or Amazon Bedrock in the EU (Sweden). The data itself is hosted with Hetzner in Helsinki, Finland, for now. It drafts briefs and suggestions for coaches, and answers you read directly in the app. Never medical, safeguarding or message records, and never used to train AI. If your academy turns it on, Academorix AI can also answer your child's coaches' questions about a match analysed from video, and write a short match summary. For that it is sent the times of match events and measured numbers, such as distance and sprints, in the same way, never the video, a picture or a face. Your child's first name, shirt number and match numbers are included only when a coach has confirmed who is who and you have also said yes to Video analysis; otherwise your child is only \"a player of ours\". Only the coaches of your child's team can ask.",
  },
  // Phase 5a (ADR 0041, apps/academorix/docs/src/internal/policies/ai-consent-texts.md part B1): opt-in, apart from photo,
  // video and AI; a guardian decides it per child, an adult athlete for themselves. No decision
  // = no (videoAnalysisGranted). Wording VIDEO_ANALYSIS_CONSENT_TEXT_VERSION: hosted on Amazon
  // Web Services in Helsinki, Finland, for now (the interim EU package, ACA-3137); analysed on secure
  // servers in the EU, or in the US if the EU
  // is unavailable, where nothing is kept (CTO ruling of 27 Nov 2026, the family consent's words).
  video_analysis: {
    label: "Video analysis",
    description:
      "Cameras at the field may record your child's training and matches so the academy can measure movement, such as distance, speed and sprints, and make short clips for your child's coaches and you. Players are found by shirt number and confirmed by a coach, never by face. Video is hosted with Hetzner in Helsinki, Finland, for now. It returns to the Gulf when service there resumes. Video analysis runs on secure servers in the EU, or in the US if the EU is unavailable, and nothing is kept there. Raw video is deleted after 30 days.",
  },
  // Skills challenges (AI scope wave 2; apps/academorix/docs/src/internal/policies/dpia-video-analysis.md section 16): opt-in,
  // a guardian decides it per child, an adult athlete for themselves. Without it other families
  // see an anonymous rank, even when the academy shows names (leaderboardNameGranted).
  leaderboard_name: {
    label: "Name on skills leaderboards",
    description:
      "When the academy shows names on a team's skills challenge leaderboard, your child's first name may appear next to their score for teammates' families. Without this, other families see only an anonymous rank. Coaches always see the whole team.",
  },
  // Skills challenges (AI scope wave 2; apps/academorix/docs/src/internal/policies/ai-consent-texts.md part B11, DPIA section
  // 16): its own opt-in, because a phone clip filmed at home, its sound and a team rank are not
  // what the field-camera `video_analysis` text covers. A guardian decides it per child, an adult
  // athlete for themselves. No decision = no (skillsChallengesGranted).
  skills_challenges: {
    label: "Skills challenges",
    description:
      "You may film your child doing a skills challenge their coach sets, such as keep-ups, on your own phone, up to 60 seconds each. The clip may show your home in the background. Its sound is removed before it is measured and is never listened to. Only a count or time is measured, from your child's movement and the ball, never by face or voice. Your child's coaches see every result. Teammates' families see your child's score only as an anonymous rank on the team leaderboard, with a first name only if you also allow \"Name on skills leaderboards\". Clips are hosted with Hetzner in Helsinki, Finland, for now. They return to the Gulf when service there resumes. They are analysed on secure servers in the EU, or in the US if the EU is unavailable, and nothing is kept there. Clips are deleted within 30 days.",
  },
  // ACA-3163 (CTO ruling 2 Dec, FIG-88): community live, clips and replays shown to the academy's
  // members, apart from the coaching `video` consent. The words are the owner-signed text of
  // 3 Dec 2026 (FIG-88), never re-worded. Opt-in: no decision = no (`communityVideoGranted`).
  community_video: {
    label: COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN.title,
    description: COMMUNITY_VIDEO_CONSENT_SIGNED_TEXT_EN.body,
  },
};

/**
 * Phase 5a (ADR 0041, apps/academorix/docs/src/internal/policies/ai-consent-texts.md part B): may this athlete be identified in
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
 * 2026-11-13.1 (apps/academorix/docs/src/internal/policies/ai-consent-texts.md A9): stored in the UAE, processed outside it by
 * the Claude API (United States) or Amazon Bedrock (EU, Sweden). 2026-11-23.1 (ACA-2125, DPA v1.0
 * section 8): "stays stored in the UAE" became "is hosted on Google Cloud in Doha, Qatar", and
 * "outside the UAE" became "outside Qatar". 2026-11-28.1 (ACA-2499, apps/academorix/docs/src/internal/policies/ai-consent-texts.md
 * A11): the match video passage was added (questions about an analysed match and match summaries,
 * where the academy turned it on); a yes to 2026-11-23.1 is asked again (ACA-2125 rule).
 * 2026-11-30.1 (ACA-2872 r7): the ", if Academorix switches to it" condition is gone from both texts,
 * so they stay true however the model tiers change; every processor, place, hosting and no-training
 * statement is word for word the same. 2026-11-30.2 (ACA-2630, the 22d integration on development):
 * both changes together, the r7 text with the ACA-2499 match video passage, so a yes to 2026-11-28.1
 * (it still had the condition) or to 2026-11-30.1 (it had no match video passage) is asked again
 * (the existing re-ask, `consentGrantCurrent`). Decisions made before versions were recorded carry
 * none.
 * 2 Dec 2026 (owner, FIG-88): the Arabic product name changed from «ذكاء أكاديموريكس» to «أكاديموريكس AI».
 * Name only, non-material: no re-consent, the version stays 2026-11-30.2; counsel confirms after
 * launch.
 * 2026-12-03.1 (3 Dec 2026 (ACA-3137, the owner-signed interim EU hosting package, part 4; signed by the owner, 3 Dec 2026, FIG-88), row 8): "which processes it in Sweden and the United States"
 * replaced "outside Qatar", "The data itself is hosted with Hetzner in Helsinki, Finland, for
 * now" replaced "... on Google Cloud in Doha, Qatar", and the match passage's "outside Qatar in
 * the same way" became "in the same way" (the package's rule: name the current place, never
 * "outside X"); a yes to 2026-11-30.2 is asked again.
 */
export const AI_CONSENT_TEXT_VERSION = "2026-12-09.1"; // Hetzner pack C4 (ACA-4070)

/**
 * The version of the video analysis consent wording (`CONSENT_CENTER_LABELS.video_analysis` and
 * `mobile.safety.consentKind.video_analysis.description`). Every new `video_analysis` decision
 * records it, so a yes can be matched to the words the person read. Bump it whenever the text
 * changes. 2026-11-13.1 (apps/academorix/docs/src/internal/policies/ai-consent-texts.md B1, updated 2026-11-12): "stored only in
 * the UAE; if it is processed in Ireland (EU), nothing is kept there" replaced "Video stays in the
 * UAE". 2026-11-23.1 (ACA-2125): "Video is hosted on Google Cloud in Doha, Qatar" replaced "stored
 * only in the UAE". 2026-11-27.1 (CTO ruling of 27 Nov 2026, the first-use family consent's
 * processing words): "Video analysis runs on secure servers in the EU, or in the US if the EU is
 * unavailable, and nothing is kept there" replaced "if it is processed in Ireland (EU), nothing is
 * kept there"; a yes to 2026-11-23.1 is asked again. Decisions made before versions were recorded
 * carry none. 2026-12-03.1 (3 Dec 2026 (ACA-3137, the owner-signed interim EU hosting package, part 4; signed by the owner, 3 Dec 2026, FIG-88), row 1): "Video is hosted on Amazon
 * Web Services in Helsinki, Finland, for now. It returns to the Gulf when service there resumes."
 * replaced "Video is hosted on Google Cloud in Doha, Qatar."; a yes to 2026-11-27.1 is asked again.
 */
export const VIDEO_ANALYSIS_CONSENT_TEXT_VERSION = "2026-12-09.1"; // Hetzner pack C1 (ACA-4070)

/**
 * The version of the skills challenges consent wording (texts B11). Bump it with the text.
 * 2026-11-13.2: "may pick up sound" became "its sound is removed before it is measured" (the
 * worker decodes frames only, `-an`). 2026-11-23.1 (ACA-2125): "Clips are hosted on Google Cloud in
 * Doha, Qatar" replaced "stored only in the UAE". 2026-11-27.1 (CTO ruling of 27 Nov 2026): "They
 * are analysed on secure servers in the EU, or in the US if the EU is unavailable, and nothing is
 * kept there" replaced "if they are processed in Ireland (EU), nothing is kept there".
 * 2026-12-03.1 (3 Dec 2026 (ACA-3137, the owner-signed interim EU hosting package, part 4; signed by the owner, 3 Dec 2026, FIG-88), row 2): "Clips are hosted on Amazon Web
 * Services in Helsinki, Finland, for now. They return to the Gulf when service there resumes." replaced
 * "Clips are hosted on Google Cloud in Doha, Qatar."; a yes to 2026-11-27.1 is asked again.
 */
export const SKILLS_CHALLENGES_CONSENT_TEXT_VERSION = "2026-12-09.1"; // Hetzner pack C2 (ACA-4070)

/**
 * The version of the photo consent wording (`CONSENT_CENTER_LABELS.photo` and
 * `mobile.safety.consentKind.photo.description`: "Your child may appear in team photos shared with
 * the squad's families."). Every new `photo` decision records it, so a yes can be matched to the
 * words the person read. Bump it whenever the text changes. 2026-11-27.1 (ACA-1883, CTO decision on
 * x-20): the first recorded version. Photo decisions made before carry none and are read by the
 * academy's `consent.photo.reaskUnversioned` setting (`readUnversionedPhoto`).
 */
export const PHOTO_CONSENT_TEXT_VERSION = "2026-11-27.1";

/**
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): the version of the community video consent wording
 * (`CONSENT_CENTER_LABELS.community_video`, the console's `console.community.videoConsent.*` and
 * the phone's `mobile.community.videoConsent.*` words, each in its app's locale namespace). Every new `community_video`
 * decision records it; a yes to another version is asked again by the existing re-ask
 * (`consentGrantCurrent` / `consentInForce`), never a new mechanism. Bump it whenever the text
 * changes, so the owner-signed text that replaces the placeholder gets a new version too.
 * 2026-12-02.1: the first version (the placeholder). Nothing is migrated from the coaching `video`
 * kind: families are asked fresh. 2026-12-03.1: the owner-signed words (3 Dec 2026, FIG-88); a yes
 * given to the placeholder is asked again. 2026-12-03.2 (3 Dec 2026 (ACA-3137, the owner-signed interim EU hosting package, part 4; signed by the owner, 3 Dec 2026, FIG-88), row 11): "may process and serve it from its network around the world" replaced "may
 * process and serve it outside the UAE" (Arabic: «من شبكتها حول العالم»); a yes to 2026-12-03.1
 * is asked again.
 */
export const COMMUNITY_VIDEO_CONSENT_TEXT_VERSION = "2026-12-03.2";

/** The wording version per consent kind; a kind not listed has no versioned text yet. */
export const CONSENT_TEXT_VERSIONS: Readonly<Partial<Record<ConsentCenterKind, string>>> = {
  photo: PHOTO_CONSENT_TEXT_VERSION,
  ai: AI_CONSENT_TEXT_VERSION,
  video_analysis: VIDEO_ANALYSIS_CONSENT_TEXT_VERSION,
  skills_challenges: SKILLS_CHALLENGES_CONSENT_TEXT_VERSION,
  community_video: COMMUNITY_VIDEO_CONSENT_TEXT_VERSION,
};

/** The wording version a new decision of this kind is given against; null when unversioned. */
export function consentTextVersion(kind: ConsentCenterKind): string | null {
  return CONSENT_TEXT_VERSIONS[kind] ?? null;
}

/** The age from which an athlete decides every consent themself (CTO ruling, FIG-88, 28 Nov). */
export const ADULT_CONSENT_AGE = 18;

/**
 * Consent kinds an adult athlete (18+) decides for themselves. R6 (ACA-2584, CTO ruling FIG-88,
 * 28 Nov): every kind. From 18 a guardian makes no NEW decision for the athlete on any kind
 * (`guardianDecides`); the answer from their childhood stands until the athlete answers, and the
 * athlete's own decisions then are the only ones that count (`countedDecisions`).
 *
 * One stricter exception, kept on purpose (CTO ruling (2), ACA-2584 r8, 28 Nov):
 * `GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS` (AI). There the guardian's answer does NOT stand until the
 * athlete answers: it stops counting on the 18th birthday, and AI stays off for the athlete until
 * they answer themself (`adultCountedEntries`). A yes to AI is the one answer an adult must give in
 * their own words; carrying a guardian's yes past 18 would send an adult's data to AI on someone
 * else's say-so.
 */
export const SELF_DECIDED_CONSENT_KINDS: readonly ConsentCenterKind[] = CONSENT_CENTER_KINDS;

/**
 * CTO ruling (2) (ACA-2584 r8, 28 Nov), the intended exception to R6's "the childhood answer
 * stands until the adult answers": for these kinds a guardian's answer (yes or no, own or on
 * paper) stops counting on the athlete's 18th birthday, so the feature is off until the adult
 * answers themself. Only AI.
 */
export const GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS: readonly ConsentCenterKind[] = ["ai"];

/**
 * The decisions that count for an athlete of 18 or over (`self`: their own user account, null when
 * they have none): every decision on record, except a decision someone else made on a kind in
 * `GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS` (AI), which stops counting at 18 (CTO ruling (2), kept on
 * purpose). Other athletes' entries pass through untouched. Pass a child's entries unfiltered.
 */
export function adultCountedEntries<E extends Pick<ConsentEntry, "athleteId" | "kind" | "by">>(
  entries: readonly E[],
  athleteId: string,
  self: string | null,
): E[] {
  return entries.filter(
    (e) =>
      e.athleteId !== athleteId ||
      !includesValue(GUARDIAN_ANSWER_ENDS_AT_ADULT_KINDS, e.kind) ||
      (self !== null && e.by === self),
  );
}

/**
 * R6: may a guardian (or staff from a guardian's paper form) record a NEW consent decision for an
 * athlete of this age? Under 18 yes; from 18 never, on any kind. An unknown age (no date of birth,
 * NaN) is read as a child, as every other age rule here does.
 */
export function guardianDecides(age: number): boolean {
  return !(age >= ADULT_CONSENT_AGE);
}

/**
 * CTO ruling (1) (ACA-2584 r8, 28 Nov): was a legacy decision dated `at` recorded on or after the
 * athlete's 18th birthday? Such a record (a guardian's own row or a staff `paper_legacy` row brought
 * over from people) is kept in the history, labelled "recorded after 18 by a guardian / by staff,
 * not counted", and never counted (`recordedAfterAdult` on the entry, `countedDecisions`). An
 * unknown or unreadable date of birth or time reads as a child's record (counted), as every other
 * age rule here does.
 */
export function legacyRecordedAfterAdult(
  dateOfBirth: string | null | undefined,
  at: string | Date,
): boolean {
  if (!dateOfBirth) return false;
  const on = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(on.getTime())) return false;
  return !guardianDecides(ageOn(dateOfBirth, on));
}

/**
 * R6: the decisions that count for one athlete and kind. A legacy record made on or after the
 * athlete's 18th birthday by a guardian or staff (`recordedAfterAdult`, CTO ruling (1)) never
 * counts; it stays in the history only. Once the athlete has made a decision of their own
 * (`byAthlete`, possible only from 18), only theirs count: the guardians' answers from their
 * childhood (and any paper or legacy record) are history. Before that, every other decision on
 * record counts, read by `standingDecision`.
 */
export function countedDecisions<E extends { byAthlete?: boolean; recordedAfterAdult?: boolean }>(
  decisions: readonly E[],
): E[] {
  const counted = decisions.filter((e) => e.recordedAfterAdult !== true);
  const own = counted.filter((e) => e.byAthlete === true);
  return own.length > 0 ? own : counted;
}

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
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): may this athlete appear in community live, clips and
 * replays shown to the academy's members? Opt-in: only a `community_video` yes IN FORCE, given
 * against the current community video wording (a yes to older words is "ask again"). The coaching
 * `video` yes never counts here: nothing is carried over, families are asked fresh. Community keeps
 * this answer on the athlete's facts (`mediaConsents`, `consent-changed`) and still needs photo
 * consent too (`communityMediaConsent`).
 */
export function communityVideoGranted(
  entries: readonly ConsentEntry[],
  athleteId: string,
  now: Date = new Date(),
): boolean {
  return consentInForce(
    "community_video",
    currentConsents(entries, athleteId).community_video,
    now,
  );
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
  s: Pick<ConsentState, "granted" | "textVersion"> & Pick<Partial<ConsentState>, "basis">,
): boolean {
  const current = consentTextVersion(kind);
  // ACA-2584: a paper form on file counts; the academy's own form version stands in for the app
  // wording. A legacy staff-recorded yes (no form attached) counts only for an unversioned kind;
  // a legacy photo yes is read like an unversioned photo yes (`consentInForce`, ACA-1883).
  if (s.basis === "paper") return s.granted;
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
  // A paper form on file is never asked again by this policy: its form version stands in for the
  // wording (ACA-2584). A legacy staff-recorded yes (`paper_legacy`) has no wording either and is
  // read exactly like a guardian's unversioned yes, so it is never kept longer than theirs.
  if (s.basis === "paper") return s;
  if (!s.granted || s.at === null || (s.textVersion ?? null) !== null) return s;
  if (!policy.reask) return { ...s, askAgain: false };
  return { ...s, askAgain: true, graceUntil: unversionedPhotoGraceUntil(policy, now) };
}

/**
 * R4 (ACA-2584, CTO ruling FIG-88, 28 Nov): the kinds an unattributed legacy tick (a migrated
 * staff yes nobody's name was recorded with) keeps counting for until a guardian answers: the
 * protective ones. Emergency treatment, and (R6, CTO ruling 28 Nov) medical sharing: the on-duty
 * coach seeing allergies and conditions during a session protects the child. They stay in force
 * indefinitely, labelled "Recorded by the academy, not confirmed", and guardians keep being
 * reminded to confirm them.
 */
export const UNCONFIRMED_KEPT_KINDS: readonly ConsentCenterKind[] = [
  "emergency_treatment",
  "medical_sharing",
];

/**
 * R4: how long an unattributed legacy tick of every other kind (photo, transport, and any kind not
 * in UNCONFIRMED_KEPT_KINDS) still counts, from when it was put on file in the Consent Centre
 * (`PaperFormRef.filedAt`, the hand-over), WHATEVER the academy's photo re-ask setting. After it,
 * the tick counts as not given until a guardian confirms it.
 */
export const UNCONFIRMED_LEGACY_GRACE_DAYS = UNVERSIONED_PHOTO_GRACE_DAYS;

/** The parts of a state that say whether it is an unattributed legacy tick (R4). */
export interface UnattributedInput {
  basis?: ConsentBasis;
  paperForm?: { unattributed?: boolean } | null;
}

/**
 * R4: does this state count only through the grace (an unattributed legacy tick of a kind not in
 * UNCONFIRMED_KEPT_KINDS)? Read on the standing decision (`currentConsents`).
 */
export function unconfirmedLapses(kind: ConsentCenterKind, s: UnattributedInput): boolean {
  return (
    s.basis === "paper_legacy" &&
    s.paperForm?.unattributed === true &&
    !includesValue(UNCONFIRMED_KEPT_KINDS, kind)
  );
}

/**
 * R4: the time an unattributed legacy tick stops counting: UNCONFIRMED_LEGACY_GRACE_DAYS after it
 * was put on file (`filedAt`); a record without that time is measured from its attestation (the
 * original tick, earlier, so never longer).
 */
export function unconfirmedGraceUntil(form: Pick<PaperFormRef, "attestedAt" | "filedAt">): Iso {
  const from = Date.parse(form.filedAt ?? form.attestedAt);
  return new Date(from + UNCONFIRMED_LEGACY_GRACE_DAYS * 86_400_000).toISOString();
}

/** The earlier of two optional times (null when neither is set). */
function earlierOf(a: Iso | null | undefined, b: Iso): Iso {
  return a && Date.parse(a) < Date.parse(b) ? a : b;
}

/**
 * A yes that counts now. For every kind it is `consentGrantCurrent`, except a photo yes with no
 * wording version (ACA-1883): it counts while the academy does not ask it again, or until its
 * `graceUntil`, then counts as no until the person answers again; and an unattributed legacy tick
 * of any kind but emergency treatment and medical sharing (R4, R6), which counts only until its
 * `graceUntil`, whatever the re-ask setting. Read the state through `currentConsents` with the
 * academy's `UnversionedPhotoPolicy`.
 */
export function consentInForce(
  kind: ConsentCenterKind,
  s: Pick<ConsentState, "granted" | "textVersion" | "askAgain" | "graceUntil"> & UnattributedInput,
  now: Date = new Date(),
): boolean {
  if (!s.granted) return false;
  if (unconfirmedLapses(kind, s)) return !!s.graceUntil && now.getTime() < Date.parse(s.graceUntil);
  if (kind === "photo" && (s.textVersion ?? null) === null)
    return !s.askAgain || (!!s.graceUntil && now.getTime() < Date.parse(s.graceUntil));
  return consentGrantCurrent(kind, s);
}

/**
 * The current answer as its consumers must read it (ACA-2584, ACA-1883): `inForce` is
 * `consentInForce` now, and `inForceUntil` the time an in-force yes stops counting on its own (a
 * photo yes with no wording version that is asked again, or an unattributed legacy tick of any kind
 * but emergency treatment and medical sharing (R4, R6), at the end of its grace); null when it
 * counts until someone answers again. A consumer that keeps the answer (people's mirror, the
 * athlete snapshot) stores both and reads `inForce && (until === null || now < until)`.
 */
export function consentInForceWindow(
  kind: ConsentCenterKind,
  s: Pick<ConsentState, "granted" | "textVersion" | "askAgain" | "graceUntil"> & UnattributedInput,
  now: Date = new Date(),
): { inForce: boolean; inForceUntil: Iso | null } {
  const inForce = consentInForce(kind, s, now);
  const lapses =
    inForce &&
    (unconfirmedLapses(kind, s) ||
      (kind === "photo" && (s.textVersion ?? null) === null && !!s.askAgain));
  return { inForce, inForceUntil: lapses ? (s.graceUntil ?? null) : null };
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
  /**
   * ACA-2584: who stands behind the decision. `person` (default): the guardian, or an adult
   * athlete for their own kinds. `paper`: staff attested they hold the guardian's signed paper
   * form (`paperForm`); `by` is that staff member, never the guardian. `paper_legacy`: a decision
   * staff recorded before the ruling, migrated with no form attached. Absent = `person`.
   */
  basis?: ConsentBasis;
  /** The paper form behind a `paper` / `paper_legacy` decision; null for a person's own. */
  paperForm?: PaperFormRef | null;
  /**
   * ACA-2584 (CTO ruling, FIG-88, 28 Nov): from 18 the athlete's own decision supersedes a
   * guardian's decision from their childhood, for every kind (R6, `SELF_DECIDED_CONSENT_KINDS`).
   * On the athlete's first own decision for that kind, the id of the guardian's decision it
   * superseded (`supersededGuardianDecision`); null or absent otherwise. Ids and the kind only,
   * never a name. The history shows it on that entry.
   */
  supersedes?: string | null;
  /**
   * R6: the athlete themself made this decision (their own account; possible only from 18). Once
   * one is on record for a kind, only the athlete's own decisions count for it
   * (`countedDecisions`). Absent = someone else (a guardian, or staff for paper).
   */
  byAthlete?: boolean;
  /**
   * CTO ruling (1) (ACA-2584 r8, 28 Nov): a legacy record brought over from people (a guardian's
   * own row or a staff `paper_legacy` row) dated on or after the athlete's 18th birthday
   * (`legacyRecordedAfterAdult`). Kept in the history, labelled "Recorded after 18 by a guardian"
   * (`basis: person`) or "by staff" (otherwise), "not counted"; never counted
   * (`countedDecisions`). Absent = counted as usual.
   */
  recordedAfterAdult?: boolean;
}

/** ACA-2584: who stands behind a Consent Centre decision (see `ConsentEntry.basis`). */
export type ConsentBasis = "person" | "paper" | "paper_legacy";

/** Where a paper form record came from: a staff upload, or a migrated staff-recorded decision. */
export type PaperFormSource = "upload" | "legacy_people_link" | "legacy_guest";

/** The paper form behind a decision, as every reader sees it (never the form's contents). */
export interface PaperFormRef {
  id: string; // cpf_…
  source: PaperFormSource;
  /** The academy's consent form (a documents template of kind `consent`) and its version. */
  formTemplateId: string | null;
  formVersion: number | null;
  /** A scan is attached (an upload); a legacy record has none. */
  hasFile: boolean;
  attestedByName: string;
  attestedAt: Iso;
  /**
   * R4 (ACA-2584): a migrated tick nobody's name was recorded with. It reads "Recorded by the
   * academy, not confirmed" and is never counted in coverage (`consentStanding`: `unconfirmed`).
   * For every kind but emergency treatment and medical sharing it counts only through its grace
   * (`unconfirmedLapses`).
   */
  unattributed?: boolean;
  /**
   * When the record was put on file in the Consent Centre (a migrated tick: its hand-over). R4:
   * the grace of an unattributed tick runs from it (`unconfirmedGraceUntil`).
   */
  filedAt?: Iso;
}

/** The attestation version a migrated tick with no recorder is stored with (R4). */
export const LEGACY_UNATTRIBUTED_ATTESTATION = "legacy_unattributed";

/**
 * ACA-2584 (CTO ruling, FIG-88): the only kinds staff may put on file from a guardian's signed
 * paper form (photo, the two medical kinds, transport; trial video lives on the trial record).
 * Every other kind (marketing, AI, video, video analysis, data sharing, leaderboard names, skills
 * challenges) is never on paper and never given by staff: the server refuses it.
 */
export const PAPER_FORM_KINDS: readonly ConsentCenterKind[] = [
  "photo",
  "medical_sharing",
  "emergency_treatment",
  "transport",
];

/** Is `value` one of `list` (a type guard over a list of string literals, no widening cast). */
export function includesValue<T extends string>(list: readonly T[], value: string): value is T {
  return list.some((k) => k === value);
}

export function isPaperFormKind(kind: string): kind is ConsentCenterKind {
  return includesValue(PAPER_FORM_KINDS, kind);
}

export function isConsentCenterKind(kind: string): kind is ConsentCenterKind {
  return includesValue(CONSENT_CENTER_KINDS, kind);
}

/**
 * The staff attestation a paper form is recorded with, and its version (stored on the record).
 * Bump the version whenever the text changes.
 */
export const PAPER_FORM_ATTESTATION_VERSION = "2026-11-28.1";
export const PAPER_FORM_ATTESTATION_TEXT =
  "I hold the guardian's signed paper form for this consent, and the file I uploaded is a true scan of it.";

/**
 * How a decision counts in coverage (ACA-2584): `given` (the person's own yes, in force),
 * `paper` (a paper form on file, in force), `paper_legacy` (a migrated staff-recorded yes, in
 * force, waiting for the guardian), `unconfirmed` (R4: a migrated tick nobody's name was recorded
 * with, "Recorded by the academy, not confirmed", never counted; past its grace, for every kind but
 * emergency treatment and medical sharing, it is `not_given`), or `not_given`. Reports show them
 * apart and count only the first three.
 */
export type ConsentStanding = "given" | "paper" | "paper_legacy" | "unconfirmed" | "not_given";

export function consentStanding(
  kind: ConsentCenterKind,
  s: Pick<ConsentState, "granted" | "textVersion" | "askAgain" | "graceUntil"> &
    Pick<Partial<ConsentState>, "basis" | "paperForm">,
  now: Date = new Date(),
): ConsentStanding {
  if (!consentInForce(kind, s, now)) return "not_given";
  if (s.basis === "paper") return "paper";
  if (s.basis === "paper_legacy") return s.paperForm?.unattributed ? "unconfirmed" : "paper_legacy";
  return "given";
}

/**
 * Does a guardian's yes need to be recorded although the latest decision is already a yes
 * (ACA-2584)? Yes when that yes is a paper form or a legacy record: confirming it makes it the
 * guardian's own decision. A person's own yes to the same words is not recorded again.
 */
export function confirmsPaper(
  latest: (Pick<ConsentEntry, "granted"> & Pick<Partial<ConsentEntry>, "basis">) | null,
): boolean {
  return latest !== null && latest.granted && (latest.basis ?? "person") !== "person";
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
  /**
   * ACA-2584: who stands behind the latest decision. `paper` / `paper_legacy` read as "Paper form
   * on file" everywhere; the guardian may confirm it (it becomes their own) or withdraw it.
   */
  basis?: ConsentBasis;
  /** The paper form behind a `paper` / `paper_legacy` decision; null otherwise. */
  paperForm?: PaperFormRef | null;
  /**
   * R2 (ACA-2584): a signed paper form received after a guardian's own "no" that still stands:
   * "received, waiting for the guardian to confirm". It is not a yes (`granted` stays the no);
   * the guardian's confirmation in the app turns it into their own yes. null when there is none.
   */
  pendingPaper?: PaperFormRef | null;
  /**
   * The latest decision time on record for the kind, set-aside decisions included (null: none).
   * Consumers that keep the answer (people's mirror) order announcements by it, never by the
   * standing decision's own time, which can be older than a decision it outranks.
   */
  decisionsThrough?: Iso | null;
  /**
   * R6 (CTO ruling, FIG-88, 28 Nov): the athlete is 18 or over and has not answered this kind
   * themself yet. Their guardian's answer from their childhood (if any) still stands, nobody else
   * may decide it now, and the athlete's own Consent Centre asks them to answer. Absent or false
   * for a child, and once the athlete answered.
   */
  adultToAnswer?: boolean;
  /**
   * CTO ruling (1) (ACA-2584 r8): how many legacy records of this kind were made on or after the
   * athlete's 18th birthday by a guardian or staff (`recordedAfterAdult`). They stay in the history
   * and are not counted; staff see the number next to the answer. Absent when there are none.
   */
  notCountedAfterAdult?: number;
}

/**
 * ACA-2584 (CTO ruling, FIG-88): may this decision stand as the current answer? A staff-recorded
 * yes migrated from before the ruling (`paper_legacy`) never outranks the family: while ANY
 * decision of the person themself (`person`, whatever its answer or time) or any "no" is on record
 * for the athlete and kind, the legacy yes is history only (`standingDecision`).
 */
export function outranksLegacyYes(
  e: Pick<ConsentEntry, "granted"> & Pick<Partial<ConsentEntry>, "basis">,
): boolean {
  return (e.basis ?? "person") === "person" || !e.granted;
}

/** Is this a migrated staff-recorded yes (see `outranksLegacyYes`)? */
export function isLegacyYes(
  e: Pick<ConsentEntry, "granted"> & Pick<Partial<ConsentEntry>, "basis">,
): boolean {
  return e.basis === "paper_legacy" && e.granted;
}

/** The shape `standingDecision` reads: an answer, its time and who stands behind it. */
export interface StandingInput {
  granted: boolean;
  at: string;
  basis?: ConsentBasis;
}

/** The latest of these (on equal times the later one in the list); null for none. */
function latestOf<E extends StandingInput>(decisions: readonly E[]): E | null {
  let out: E | null = null;
  for (const e of decisions) if (out === null || e.at >= out.at) out = e;
  return out;
}

/** Each person's own latest decision (`basis: person`), one per person (`byOf`). */
function latestOwnDecisions<E extends StandingInput>(
  decisions: readonly E[],
  byOf: (e: E) => string | null,
): E[] {
  const own = new Map<string, E>();
  for (const e of decisions) {
    if ((e.basis ?? "person") !== "person") continue;
    const key = byOf(e) ?? "";
    const prev = own.get(key);
    if (prev === undefined || e.at >= prev.at) own.set(key, e);
  }
  return [...own.values()];
}

/**
 * The decision that stands for one athlete and kind; null when nothing is on record. CTO rules
 * (ACA-2584, binding):
 *
 * - R1: a guardian's own "no" or withdrawal ALWAYS wins over paper, a desk tick or a legacy record,
 *   whatever their dates. Only that same person lifts it, by saying yes themself.
 * - R3: with two or more guardians every one must say yes: one guardian's own "no" stands over
 *   another guardian's later yes (each person's own latest decision counts, `byOf` says whose).
 * - With no guardian's own "no" standing, the latest of the rest stands (a desk or legacy "no"
 *   included), except that a legacy staff yes is set aside while any guardian's own decision or any
 *   "no" is on record (`outranksLegacyYes`).
 *
 * Generic over the decision's shape so people's hand-over reads it exactly as safety does.
 */
export function standingDecision<E extends StandingInput>(
  decisions: readonly E[],
  byOf: (e: E) => string | null,
): E | null {
  const own = latestOwnDecisions(decisions, byOf);
  const ownNo = latestOf(own.filter((e) => !e.granted));
  if (ownNo) return ownNo;
  const current = new Set(own);
  const guarded = own.length > 0 || decisions.some((e) => !e.granted);
  return latestOf(
    decisions.filter(
      (e) => ((e.basis ?? "person") !== "person" || current.has(e)) && !(guarded && isLegacyYes(e)),
    ),
  );
}

/**
 * R2 (ACA-2584): a signed paper form received AFTER a guardian's own "no" (or withdrawal) that
 * still stands is kept as "received, waiting for the guardian to confirm": it is not a yes and
 * nothing it covers turns on (`standingDecision` keeps the no), until the guardian confirms it in
 * the app (their own yes). Returns that paper decision (the latest, newer than every standing own
 * "no"), or null when there is none. Staff and the guardian both see it.
 */
export function pendingPaperDecision<E extends StandingInput>(
  decisions: readonly E[],
  byOf: (e: E) => string | null,
): E | null {
  const lastNo = latestOf(latestOwnDecisions(decisions, byOf).filter((e) => !e.granted));
  if (!lastNo) return null;
  return latestOf(decisions.filter((e) => e.basis === "paper" && e.granted && e.at > lastNo.at));
}

/**
 * This person's own latest decision (`basis: person`, `byOf(e) === by`), or null. Under R3 every
 * guardian's own answer counts on its own, so a person's answer is recorded whenever it differs
 * from THEIR own latest (never compared with another guardian's), or when it confirms a paper form
 * or a legacy record (`confirmsPaper`).
 */
export function ownLatestDecision<E extends StandingInput>(
  decisions: readonly E[],
  by: string,
  byOf: (e: E) => string | null,
): E | null {
  return latestOf(decisions.filter((e) => (e.basis ?? "person") === "person" && byOf(e) === by));
}

/** The latest decision time on record (set-aside ones included); null for none. */
export function decisionsThrough(decisions: readonly { at: string }[]): string | null {
  let out: string | null = null;
  for (const e of decisions) if (out === null || e.at > out) out = e.at;
  return out;
}

export function currentConsents(
  entries: readonly ConsentEntry[],
  athleteId: string,
  /**
   * How the academy reads a photo yes with no wording version (ACA-1883); the setting's default
   * when not given. `now` is the time the grace is measured against. `adult` (R6): the athlete is
   * 18 or over, so every kind they have not answered themself is marked `adultToAnswer`.
   */
  opts: { unversionedPhoto?: UnversionedPhotoPolicy; now?: Date; adult?: boolean } = {},
): Record<ConsentCenterKind, ConsentState> {
  const out = {} as Record<ConsentCenterKind, ConsentState>;
  for (const k of CONSENT_CENTER_KINDS)
    out[k] = {
      granted: false,
      at: null,
      byName: null,
      textVersion: null,
      askAgain: false,
      basis: "person",
      paperForm: null,
      pendingPaper: null,
      decisionsThrough: null,
      // Only an adult's states carry the flag, so a child's answer keeps its shape.
      ...(opts.adult === true ? { adultToAnswer: true } : {}),
    };
  const byKind = new Map<ConsentCenterKind, ConsentEntry[]>();
  for (const e of entries) {
    if (e.athleteId !== athleteId) continue;
    const list = byKind.get(e.kind) ?? [];
    list.push(e);
    byKind.set(e.kind, list);
  }
  for (const [kind, all] of byKind) {
    // CTO ruling (1): legacy records made after 18 by a guardian or staff are history only.
    const notCounted = all.filter((d) => d.recordedAfterAdult === true).length;
    if (notCounted > 0) out[kind] = { ...out[kind], notCountedAfterAdult: notCounted };
    // R6: once the athlete answered a kind themself (from 18), only their own decisions count.
    const list = countedDecisions(all);
    const answered = list.some((d) => d.byAthlete === true);
    const e = standingDecision(list, (d) => d.by);
    const pending = pendingPaperDecision(list, (d) => d.by);
    const through = decisionsThrough(all);
    if (e) {
      const textVersion = e.textVersion ?? null;
      const basis = e.basis ?? "person";
      out[e.kind] = {
        granted: e.granted,
        at: e.at,
        byName: e.byName,
        textVersion,
        askAgain: e.granted && !consentGrantCurrent(e.kind, { granted: true, textVersion, basis }),
        basis,
        paperForm: basis === "person" ? null : (e.paperForm ?? null),
        pendingPaper: pending?.paperForm ?? null,
        decisionsThrough: through,
        ...(opts.adult === true ? { adultToAnswer: !answered } : {}),
        ...(notCounted > 0 ? { notCountedAfterAdult: notCounted } : {}),
      };
    }
  }
  out.photo = readUnversionedPhoto(
    out.photo,
    opts.unversionedPhoto ?? DEFAULT_UNVERSIONED_PHOTO_POLICY,
    opts.now ?? new Date(),
  );
  // R4 (CTO ruling, FIG-88, 28 Nov): an unattributed legacy tick of any kind but emergency
  // treatment and medical sharing (R6) counts only through its grace, whatever the re-ask setting
  // (a photo one never longer than the photo re-ask grace either); then it counts as not given
  // until a guardian confirms.
  for (const k of CONSENT_CENTER_KINDS) {
    const s = out[k];
    if (!s.granted || !s.paperForm || !unconfirmedLapses(k, s)) continue;
    out[k] = { ...s, graceUntil: earlierOf(s.graceUntil, unconfirmedGraceUntil(s.paperForm)) };
  }
  return out;
}

/**
 * ACA-2584 (CTO ruling, FIG-88, 28 Nov): from 18 the athlete's own decision supersedes a guardian's
 * decision from their childhood, for every kind (R6). When `self` (the
 * athlete's own user) has made no decision of their own yet for this athlete and kind, the id of the
 * latest decision someone else made for it (the one the athlete's first own decision supersedes);
 * null when there is none or the athlete already decided. A legacy record from after the 18th
 * birthday never counted, so it is never the one superseded (CTO ruling (1)). Ids only.
 */
export function supersededGuardianDecision(
  entries: readonly Pick<
    ConsentEntry,
    "id" | "athleteId" | "kind" | "by" | "at" | "recordedAfterAdult"
  >[],
  athleteId: string,
  kind: ConsentCenterKind,
  self: string,
): string | null {
  const mine = entries.filter(
    (e) => e.athleteId === athleteId && e.kind === kind && e.recordedAfterAdult !== true,
  );
  if (mine.some((e) => e.by === self)) return null;
  let out: (typeof mine)[number] | null = null;
  for (const e of mine) if (out === null || e.at >= out.at) out = e;
  return out?.id ?? null;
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
