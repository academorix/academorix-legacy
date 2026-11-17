import type { ScoutingSubject } from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type { HttpRoutes } from "./routes";

/*
 * The development routes the generator does not write. `routes-development.ts` is generated from
 * tools/scripts/data/contract-parts/development.json and holds the `DevelopmentApi` methods.
 * Here: `scoutingNotes` (its query comes from a helper) and the routes of other contract parts
 * served by `services/coaching/development`: the player card's extras (academy card settings,
 * special cards, the consent-gated photo) and coach notes. Spread into `HTTP_ROUTES`.
 *
 * The wire types are checked against the contract in
 * `services/lib/contracts-development.test.ts`; the casts below lean on that check.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
type R<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;

/** `{ kind, athleteId | prospectId }` → the endpoint's `?kind=&id=` query. */
const subjectQuery = (s: ScoutingSubject) => ({
  kind: s.kind,
  id: s.kind === "athlete" ? s.athleteId : s.prospectId,
});

export const DEVELOPMENT_EXTRAS_ROUTES: HttpRoutes = {
  scoutingNotes: {
    service: "development",
    endpoint: "GET /development/scouting/notes",
    impl: (c) => async (subject) =>
      wire<R<"scoutingNotes">>(
        (await c.enc.development.scoutingNotes(subjectQuery(subject))).notes,
      ),
  },
  playerCardSettings: {
    service: "development",
    endpoint: "GET /development/player-card/settings",
    impl: (c) => () => wire(c.enc.development.playerCardSettings()),
  },
  savePlayerCardSettings: {
    service: "development",
    endpoint: "PUT /development/player-card/settings",
    impl: (c) => (i) =>
      wire(
        c.enc.development.savePlayerCardSettings({
          idempotencyKey: i.idempotencyKey,
          settings: { hideNumbersUnderAge: i.settings.hideNumbersUnderAge },
        }),
      ),
  },
  playerCardExtras: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/card-extras",
    impl: (c) => (athleteId) => wire(c.enc.development.playerCardExtras(athleteId)),
  },
  awardSpecialCard: {
    service: "development",
    endpoint: "POST /development/athletes/:athleteId/card-specials",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.awardSpecialCard(athleteId, rest));
    },
  },
  setCardPhoto: {
    service: "development",
    endpoint: "PUT /development/athletes/:athleteId/card-photo",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.setCardPhoto(athleteId, rest));
    },
  },
  createCardAvatar: {
    service: "development",
    endpoint: "PUT /development/athletes/:athleteId/card-avatar",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.createCardAvatar(athleteId, rest));
    },
  },
  athleteNotes: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/notes",
    impl: (c) => (athleteId, q) => wire(c.enc.development.athleteNotes(athleteId, { ...q })),
  },
  coachNotes: {
    service: "development",
    endpoint: "GET /development/notes",
    impl: (c) => (q) =>
      wire(
        c.enc.development.coachNotes({
          teamId: q?.teamId ?? undefined,
          cursor: q?.cursor,
          limit: q?.limit,
        }),
      ),
  },
  addCoachNote: {
    service: "development",
    endpoint: "POST /development/athletes/:athleteId/notes",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.addCoachNote(athleteId, rest));
    },
  },
  setCoachNoteVisibility: {
    service: "development",
    endpoint: "PUT /development/notes/:noteId/visibility",
    impl: (c) => (i) => {
      const { noteId, ...rest } = i;
      return wire(c.enc.development.setCoachNoteVisibility(noteId, rest));
    },
  },
};
