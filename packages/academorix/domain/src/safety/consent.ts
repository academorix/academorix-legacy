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
  | "leaderboard_name";

export const CONSENT_CENTER_KINDS: readonly ConsentCenterKind[] = [
  "photo",
  "video",
  "medical_sharing",
  "data_sharing",
  "marketing",
  "ai",
  "video_analysis",
  "leaderboard_name",
];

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
  ai: {
    label: "Academorix AI",
    description:
      "Your child's first name, age, teams, attendance and assessment results may be sent to Academorix AI (Anthropic's Claude API, in the United States) to draft briefs and suggestions a coach checks. Never medical, safeguarding or message records, and never used to train AI.",
  },
  // Phase 5a (ADR 0041, docs/policies/ai-consent-texts.md part B1): opt-in, apart from photo,
  // video and AI; a guardian decides it per child, an adult athlete for themselves. No decision
  // = no (videoAnalysisGranted).
  video_analysis: {
    label: "Video analysis",
    description:
      "Cameras at the field may record your child's training and matches so the academy can measure movement, such as distance, speed and sprints, and make short clips for your child's coaches and you. Players are found by shirt number and confirmed by a coach, never by face. Video stays in the UAE and raw video is deleted after 30 days.",
  },
  // Skills challenges (AI scope wave 2; docs/policies/dpia-video-analysis.md section 12): opt-in,
  // a guardian decides it per child, an adult athlete for themselves. Without it other families
  // see an anonymous rank, even when the academy shows names (leaderboardNameGranted).
  leaderboard_name: {
    label: "Name on skills leaderboards",
    description:
      "When the academy shows names on a team's skills challenge leaderboard, your child's first name may appear next to their score for teammates' families. Without this, other families see only an anonymous rank. Coaches always see the whole team.",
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
  return c.video_analysis.granted && (adult || c.video.granted);
}

/** Consent kinds an adult athlete (18+) decides for themselves; a guardian decides every kind. */
export const SELF_DECIDED_CONSENT_KINDS: readonly ConsentCenterKind[] = [
  "ai",
  "video_analysis",
  "leaderboard_name",
];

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

/** C9: may this child's data be sent to Academorix AI? Opt-in: only an explicit, current yes. */
export function aiConsentGranted(entries: readonly ConsentEntry[], athleteId: string): boolean {
  return currentConsents(entries, athleteId).ai.granted;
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
}

export interface ConsentState {
  granted: boolean;
  at: Iso | null;
  byName: string | null;
}

export function currentConsents(
  entries: readonly ConsentEntry[],
  athleteId: string,
): Record<ConsentCenterKind, ConsentState> {
  const out = {} as Record<ConsentCenterKind, ConsentState>;
  for (const k of CONSENT_CENTER_KINDS) out[k] = { granted: false, at: null, byName: null };
  for (const e of entries) {
    if (e.athleteId !== athleteId) continue;
    const cur = out[e.kind];
    if (cur.at === null || e.at >= cur.at)
      out[e.kind] = { granted: e.granted, at: e.at, byName: e.byName };
  }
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
  if (!c[media].granted) return false;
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
