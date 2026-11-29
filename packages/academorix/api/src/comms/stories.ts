/**
 * Auto stories (plan ai-full-scope §17): the approval queue of branded story drafts (services/insights/
 * assistant stories/). Match moments, milestones, other sports' results, a coach's training highlight
 * and the Studio drill of the week become drafts; the server checks photo consent for every child
 * (left out, or the photo dropped), names a child only with that consent and never the opponent. A
 * child-free score card may post itself (academy setting); everything else waits for the team's coach
 * or a media admin. Every endpoint answers not_found while `stories.auto` is off; screens hide on that.
 * Who may decide is the server's answer (`canApprove`), never recomputed here.
 */

import type { Idempotent } from "../core/idempotency";

export type StoryTrigger =
  | "lineup_confirmed"
  | "goal"
  | "half_time"
  | "full_time"
  | "player_of_match"
  | "milestone"
  | "swimming_pb"
  | "athletics_time"
  | "belt_grading"
  | "gymnastics_medal"
  | "tournament_win"
  | "training_highlight"
  | "drill_of_week";

export type StoryDraftStatus =
  | "draft"
  | "needs_approval"
  | "approved"
  | "auto_posted"
  | "discarded";
export type StoryAudience = "team" | "academy";

export interface StoryCard {
  template: string;
  /** match | victory | half_time | lineup | milestone | spotlight | result | trophy | highlight | drill */
  frame: string;
  /** Always "academorix". */
  frameBrand: string;
  /** A set illustration key (brand pictogram). */
  illustration: string;
  layout: string;
  /** The academy's colours (contrast-checked ink) and the Academorix accent. */
  colors: { background: string; ink: string; accent: string };
  teamName: string;
  score: { ours: number; theirs: number } | null;
  /** First names the consent check allowed. */
  names: readonly string[];
  result: string | null;
  label: string | null;
}

export interface StoryCaptions {
  en: string;
  ar: string;
  ru: string;
}

export interface StoryMedia {
  fileId: string;
  athleteIds: readonly string[];
}

export interface StoryDraft {
  id: string;
  trigger: StoryTrigger | (string & {});
  kind: string;
  status: StoryDraftStatus | (string & {});
  teamId: string;
  teamName: string;
  fixtureId: string | null;
  card: StoryCard;
  captions: StoryCaptions;
  /** ai | template | edited */
  captionSource: string;
  audience: StoryAudience | (string & {});
  taggedAthleteIds: readonly string[];
  media: readonly StoryMedia[];
  /** Counts only: kept, left out for want of photo consent, photos dropped. */
  consentCheck: { tagged: number; leftOut: number; droppedMedia: number; checkedAt: string };
  saveToHighlights: boolean;
  /** Always 24. */
  expiresInHours: number;
  communityStoryId: string | null;
  /** The captions were written by Academorix AI: show the AI draft label. */
  aiGenerated: boolean;
  createdAt: string;
  decidedAt: string | null;
}

export interface StoryDrafts {
  drafts: readonly StoryDraft[];
  canApprove: boolean;
  autoPublishScoreCards: boolean;
  /** Community stories are live (approving hands the story over). */
  communityReady: boolean;
}

export interface CreateStoryDraftInput extends Idempotent {
  trigger:
    | "player_of_match"
    | "swimming_pb"
    | "athletics_time"
    | "belt_grading"
    | "gymnastics_medal"
    | "tournament_win"
    | "training_highlight"
    | "drill_of_week";
  teamId: string;
  athleteIds?: readonly string[];
  media?: readonly StoryMedia[];
  result?: string | null;
  label?: string | null;
  drillId?: string | null;
  fixtureId?: string | null;
  audience?: StoryAudience;
  saveToHighlights?: boolean;
}

export interface EditStoryDraftInput extends Idempotent {
  id: string;
  captions?: Partial<StoryCaptions>;
  audience?: StoryAudience;
  saveToHighlights?: boolean;
}

export interface StoriesApi {
  /** Drafts the caller decides: open (default), decided or all; optionally one match's. */
  storyDrafts(q?: {
    status?: "open" | "decided" | "all";
    fixtureId?: string;
  }): Promise<StoryDrafts>;
  /** A coach starts a story: player of the match, a result, a highlight, the drill of the week. */
  createStoryDraft(input: CreateStoryDraftInput): Promise<StoryDraft>;
  /** Captions (never the opponent, never a child without photo consent), audience, highlights. */
  editStoryDraft(input: EditStoryDraftInput): Promise<StoryDraft>;
  /** Approve and post (the team's coach or a media admin): handed to community stories. */
  approveStoryDraft(input: Idempotent & { id: string }): Promise<StoryDraft>;
  discardStoryDraft(input: Idempotent & { id: string }): Promise<StoryDraft>;
}
