import type {
  CardPortrait,
  CardSettings,
  Id,
  SpecialCard,
  SpecialCardKind,
  SportKey,
} from "@academorix/domain";

/*
 * Player card — the academy's card settings, coach-awarded special cards, and the card
 * photo. The card itself is built on the client from `AthleteDetail` (`buildPlayerCard`);
 * this surface carries what the card needs beyond assessments, decided by the server:
 * whether numbers are hidden for this athlete's age, and which portrait (if any) consent
 * allows.
 *
 * Served by services/development (`/development/player-card/settings`,
 * `/development/athletes/:athleteId/card-{extras,specials,photo}`); the fixture adapter
 * (`fixtures/player-card.ts`) mirrors the same rules.
 */

interface Idempotent {
  idempotencyKey: string;
}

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
  can: {
    /** The athlete's coaches, or staff with `awards.issue`. */
    awardSpecial: boolean;
    /** The athlete's coaches and guardians — and only while photo consent is granted. */
    setPhoto: boolean;
  };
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
}
