import type {
  CardPortrait,
  CardSettings,
  Id,
  SpecialCard,
  SpecialCardKind,
  SportKey,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";

/*
 * Player card — the academy's card settings, coach-awarded special cards, and the card
 * photo. The card itself is built on the client from `AthleteDetail` (`buildPlayerCard`);
 * this surface carries what the card needs beyond assessments, decided by the server:
 * whether numbers are hidden for this athlete's age, and which portrait (if any) consent
 * allows.
 *
 * Served by services/academorix/coaching/player-development (`/development/player-card/settings`,
 * `/development/athletes/:athleteId/card-{extras,specials,photo,avatar}`).
 */

/** `GET /player-card/settings` */
export interface CardSettingsView {
  settings: CardSettings;
  /** Staff holding `settings.tenant.edit`. */
  canManage: boolean;
}

export interface SpecialCardView extends SpecialCard {
  label: string;
  awardedByName: string;
}

/** `GET /athletes/:id/card` */
export interface PlayerCardExtras {
  athleteId: Id<"athlete">;
  /** The academy's `hideNumbersUnderAge` applied to this athlete's age — render tier only. */
  numbersHidden: boolean;
  /** The age limit behind `numbersHidden`, for the "why" line. */
  hideNumbersUnderAge: number | null;
  /** Newest first. */
  specials: readonly SpecialCardView[];
  /** Consent already applied: without photo consent this is always the silhouette. */
  portrait: CardPortrait;
  photoConsent: boolean;
  /**
   * The stylised avatar's render (row 12.25), an `avatar_render` file to sign through
   * `downloadUrl`; null without an avatar or without photo consent.
   */
  avatarFileId: Id<"file"> | null;
  /**
   * Match Day (`match.realtimeProfiles`): the current season's match totals from the match log and
   * the milestones awarded (first goal, 10 appearances, hat-trick); null when none recorded.
   */
  season: {
    seasonKey: string;
    appearances: number;
    minutes: number;
    goals: number;
    assists: number;
    cleanSheets: number;
    milestones: readonly { kind: string; awardId: string | null; fixtureId: string }[];
  } | null;
  can: {
    /** The athlete's coaches, or staff with `awards.issue`. */
    awardSpecial: boolean;
    /** The athlete's coaches and guardians — and only while photo consent is granted. */
    setPhoto: boolean;
    /** Same people and rule as `setPhoto`: make (or remake) the stylised avatar. */
    makeAvatar: boolean;
  };
}

/** `PUT /athletes/:id/card-avatar` — the stored avatar (both files private, owner = athlete). */
export interface CardAvatar {
  athleteId: Id<"athlete">;
  modelFileId: Id<"file">;
  renderFileId: Id<"file">;
  createdAt: string;
}

/**
 * The portrait to draw: the stylised avatar once its render is signed, else the server's
 * consent-checked portrait. Without consent the server already sends no avatar; checked again.
 */
export function portraitWithAvatar(
  x: Pick<PlayerCardExtras, "portrait" | "photoConsent">,
  avatarUrl: string | null | undefined,
): CardPortrait {
  return x.photoConsent && avatarUrl ? { kind: "avatar", uri: avatarUrl } : x.portrait;
}

export interface PlayerCardApi {
  playerCardSettings(): Promise<CardSettingsView>;
  /** `PUT /player-card/settings` — `settings.tenant.edit`. */
  savePlayerCardSettings(input: Idempotent & { settings: CardSettings }): Promise<CardSettingsView>;
  playerCardExtras(athleteId: Id<"athlete">): Promise<PlayerCardExtras>;
  /** `POST /athletes/:id/card/specials` */
  awardSpecialCard(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      sportKey: SportKey;
      kind: SpecialCardKind;
      title: string | null;
    },
  ): Promise<SpecialCardView>;
  /**
   * `PUT /athletes/:id/card/photo` — the picked photo and, when the device could lift the
   * subject, its cut-out. `null` for both removes the photo. Requires photo consent.
   */
  setCardPhoto(
    input: Idempotent & {
      athleteId: Id<"athlete">;
      photoUri: string | null;
      cutoutUri: string | null;
    },
  ): Promise<PlayerCardExtras>;
  /**
   * `PUT /athletes/:id/card-avatar` — a stylised avatar from the caller's own clean
   * `card_photo` upload. Requires photo consent; a photoreal result is refused server-side.
   */
  createCardAvatar(
    input: Idempotent & { athleteId: Id<"athlete">; photoFileId: Id<"file"> },
  ): Promise<CardAvatar>;
}
