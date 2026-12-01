/*
 * The community stories contract (plan ai-full-scope §17, spec 055): how auto stories hand an approved
 * story draft to the community service, which owns 24-hour stories, the photo-consent re-check at
 * publish and read time, moderation and the feed. The community service belongs to another session;
 * this file is the typed interface both sides build to. The assistant (services/academorix/insights/assistant
 * stories/) calls it only after its own checks and a person's approval (or the academy's
 * auto-publish rule for a child-free score card); community re-checks consent itself.
 *
 *   createStoryDraft   one call per approved draft, idempotent on `idempotencyKey` (the draft id):
 *                      a second call returns the first answer and creates nothing.
 *
 * Tenant and caller come from the AuthData the call carries (the approving member, or the academy's
 * system caller for an auto-published score card), never from this body. The audience is the team or
 * the academy, never public. Media are file slots (`fil_…`, private bucket, signed URLs only) with the
 * children the coach said are in each; every child in `media` is also in `taggedAthleteIds`.
 *
 * Wiring: until the community service exists the assistant has no client (approve answers
 * failed_precondition and nothing auto-posts); tests install `community-fake.ts`.
 */

import type { AuthData } from "../auth-data";

export const COMMUNITY_STORY_CONTRACT_VERSION = 1 as const;
/** Community stories expire after 24 hours (spec 055); "save to highlights" keeps them in the season. */
export const COMMUNITY_STORY_EXPIRY_HOURS = 24 as const;

export interface CommunityStoryMediaWire {
  /** A file slot (`fil_…`) in platform/files. */
  fileId: string;
  /** The children the coach said are in it (no face recognition). */
  athleteIds: string[];
}

export interface CommunityStoryCardWire {
  /** score_card | half_time_card | trophy_card | lineup_card | moment_card | spotlight_card | milestone_card | result_card | belt_card | medal_card | highlight_card | drill_card */
  template: string;
  /** match | victory | half_time | lineup | milestone | spotlight | result | trophy | highlight | drill */
  frame: string;
  /** Always "academorix": the Academorix frame around the academy's card. */
  frameBrand: string;
  /** A set illustration key (brand pictogram), never a person's photo. */
  illustration: string;
  /** score | list | hero | media | diagram */
  layout: string;
  colors: { background: string; ink: string; accent: string };
  teamName: string;
  score: { ours: number; theirs: number } | null;
  /** First names the consent check allowed (never a surname, never the opponent). */
  names: string[];
  result: string | null;
  label: string | null;
}

export interface CreateStoryDraftRequest {
  version: 1;
  /** The assistant's story draft id (`sdr_…`): community creates one story per key. */
  idempotencyKey: string;
  source: { service: "assistant"; draftId: string; trigger: string };
  card: CommunityStoryCardWire;
  media: CommunityStoryMediaWire[];
  /** Captions per locale (en always; ar / ru when written). */
  captions: Record<string, string>;
  /** team: the team's members (its scope); academy: everyone in the academy. Never public. */
  audience: { kind: "team" | "academy"; teamId: string | null; scopePath: string };
  /** Always 24. */
  expiresInHours: number;
  taggedAthleteIds: string[];
  saveToHighlights: boolean;
  /** The member who approved (`usr_…`), or null for an auto-published child-free score card. */
  approvedBy: string | null;
  /** When the assistant checked photo consent (community checks again). */
  consentCheckedAt: string;
}

export interface CreateStoryDraftResponse {
  /** Community's story id. */
  storyId: string;
  /** published | held (community's own moderation or consent re-check held it). */
  status: "published" | "held";
  expiresAt: string;
}

/** The community service's side, as the assistant calls it (the AuthData rides on the call). */
export interface CommunityStoriesClient {
  createStoryDraft(
    req: CreateStoryDraftRequest,
    ctx: { authData: AuthData },
  ): Promise<CreateStoryDraftResponse>;
}

/** Why a request breaks the contract, or null. Both sides run it (the fake does, in every test). */
export function createStoryDraftProblem(r: CreateStoryDraftRequest): string | null {
  if (r.version !== COMMUNITY_STORY_CONTRACT_VERSION) return "unknown contract version";
  if (!r.idempotencyKey || r.idempotencyKey !== r.source.draftId)
    return "the idempotency key is the draft id";
  if (r.source.service !== "assistant") return "unknown source";
  if (r.expiresInHours !== COMMUNITY_STORY_EXPIRY_HOURS) return "stories expire after 24 hours";
  if (r.audience.kind !== "team" && r.audience.kind !== "academy")
    return "the audience is the team or the academy";
  if (r.audience.kind === "team" && !r.audience.teamId) return "a team story names its team";
  if (!r.audience.scopePath) return "the audience needs a scope";
  if (!r.captions.en?.trim()) return "an English caption is required";
  if (Object.values(r.captions).some((c) => c.length > 500))
    return "captions are 500 characters at most";
  const tagged = new Set(r.taggedAthleteIds);
  if (r.media.some((m) => !m.fileId.startsWith("fil_"))) return "media are file slots";
  if (r.media.some((m) => m.athleteIds.some((id) => !tagged.has(id))))
    return "every child in the media is tagged";
  if (r.card.frameBrand !== "academorix") return "the Academorix frame is required";
  return null;
}
