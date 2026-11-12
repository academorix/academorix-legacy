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
  | "ai";

export const CONSENT_CENTER_KINDS: readonly ConsentCenterKind[] = [
  "photo",
  "video",
  "medical_sharing",
  "data_sharing",
  "marketing",
  "ai",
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
  // The text lists everything any AI capability sends about the child (assistant context.ts,
  // Studio AI) and says who reads the result: coaches, and families directly in the app.
  ai: {
    label: "Academorix AI",
    description:
      "Your child's first name, age, teams, squad role and shirt number, attendance and register status, assessment results, and your session balances and invoice lines may be sent to Academorix AI (Anthropic's Claude API, in the United States). It drafts briefs and suggestions for coaches, and answers you read directly in the app. Never medical, safeguarding or message records, and never used to train AI.",
  },
};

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
