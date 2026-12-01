/*
 * The season in review reel on the wire (L-C1, ACA-1452; mirrored by
 * packages/academorix/api/src/core/coaching/highlights.ts). The child's own records only: their first name,
 * counts, award names, best moments with the other club's name, and the ids of approved highlight
 * reels still consented now. Never another child's name or id, a frame, a face or a URL (a
 * highlight plays through `POST /video/highlights/:id/play`, five minutes, its consent re-checked).
 */

export interface SeasonReelProgramWire {
  label: string;
  count: number;
}

export interface SeasonReelAwardWire {
  awardId: string;
  name: string;
  level: string | null;
  issuedAt: string;
  /** medal | badge */
  kind: string;
}

/** One best moment: goals in a match, a win, or a medal. */
export interface SeasonReelMomentWire {
  /** goals | win | award */
  kind: string;
  on: string;
  fixtureId?: string;
  goals?: number;
  ours?: number;
  theirs?: number;
  opponent?: string | null;
  awardId?: string;
  name?: string;
  level?: string | null;
}

export interface SeasonReelHighlightWire {
  reelId: string;
  fixtureId: string;
  startsAt: string;
  durationMs: number;
  clipCount: number;
}

/** The shared picture: numbers only, never a name, team, opponent or place. */
export interface SeasonReelPictureWire {
  academyName: string;
  seasonName: string;
  sessions: number;
  medals: number;
}

export interface SeasonReelContentWire {
  academyName: string;
  seasonName: string;
  sessions: { attended: number; total: number; byProgram: SeasonReelProgramWire[] };
  awards: { medals: number; badges: number; top: SeasonReelAwardWire[] };
  moments: SeasonReelMomentWire[];
  highlights: SeasonReelHighlightWire[];
  picture: SeasonReelPictureWire;
}

export interface SeasonReelStateWire {
  athleteId: string;
  /** The child's first name (the family's own child). */
  firstName: string;
  season: { id: string; name: string; startsOn: string; endsOn: string } | null;
  sessions: { attended: number; needed: number; minimum: number };
  /** An active season and enough sessions to make a reel. */
  eligible: boolean;
  consent: {
    agreed: boolean;
    agreedAt: string | null;
    /** Who agreed (the child's guardians see it). */
    agreedByName: string | null;
    agreedByYou: boolean;
    /** The words' version an agreement must name. */
    textVersion: string;
    /** Agreed to older words: ask again before a reel is shown. */
    askAgain: boolean;
  };
  /** A guardian, or the adult athlete: may agree, withdraw and make again. */
  canDecide: boolean;
  /** May share the picture (a decider, with a ready reel). */
  canShare: boolean;
  reel: {
    id: string;
    /** making | ready | failed */
    status: string;
    readyAt: string | null;
    content: SeasonReelContentWire | null;
  } | null;
}
