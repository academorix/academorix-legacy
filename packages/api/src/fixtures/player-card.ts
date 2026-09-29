/**
 * Fixture module: Player card — academy card settings, coach-awarded special cards and the
 * card photo (original + on-device cut-out).
 *
 * Rules enforced here are the service's rules:
 *  - settings are read by any signed-in member (the card needs them) and changed only with
 *    `settings.tenant.edit`; `hideNumbersUnderAge` is validated by the domain;
 *  - `numbersHidden` is decided here from the athlete's age — screens never recompute it;
 *  - special cards are awarded by the athlete's coaches or staff with `awards.issue`;
 *  - a photo is set by the athlete's coaches or guardians, only while photo consent is
 *    granted; the portrait falls back to the silhouette the moment consent is withdrawn,
 *    even though the stored photo is kept until someone removes it.
 */
import {
  ageOn,
  cardNumbersHidden,
  cardPortrait,
  DEFAULT_CARD_SETTINGS,
  effectiveConsents,
  SPECIAL_CARD_LABEL,
  validateCardSettings,
  validateSpecialCard,
  type CardSettings,
  type Enrollment,
  type Id,
  type SpecialCard,
  type User,
} from "@academorix/domain";
import { roleCan } from "@academorix/iam";

import type { AcademorixClient } from "../client";
import { ApiError } from "../errors";
import type {
  CardSettingsView,
  PlayerCardApi,
  PlayerCardExtras,
  SpecialCardView,
} from "../player-card";
import type { World } from "./world";

export interface PlayerCardModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  userName: (id: string) => string;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  activeEnrollments: (athleteId: string) => Enrollment[];
}

type PlayerCardMethods = { [K in keyof PlayerCardApi]: AcademorixClient[K] };

interface PhotoRec {
  photoUri: string | null;
  cutoutUri: string | null;
}

export function playerCardModule(deps: PlayerCardModuleDeps) {
  const { world, now, currentUser, run, idempotent } = deps;
  // Seeded so the demo shows a junior card: Adam (9, U10) sees tier and badges only.
  let settings: CardSettings = { ...DEFAULT_CARD_SETTINGS, hideNumbersUnderAge: 10 };
  const specials: SpecialCard[] = [];
  const photos = new Map<string, PhotoRec>();
  let seq = 0;

  const consoleRole = (u: User) => world.consoleRoles.get(u.id) ?? null;
  const coachesAthlete = (u: User, athleteId: string) => {
    const teams = deps.coachedTeamIds(u);
    return deps.activeEnrollments(athleteId).some((e) => teams.has(e.teamId));
  };
  const isGuardian = (u: User, athleteId: string) => deps.childIds(u).has(athleteId);
  const canSee = (u: User, athleteId: string) =>
    consoleRole(u) !== null ||
    coachesAthlete(u, athleteId) ||
    isGuardian(u, athleteId) ||
    deps.selfAthleteId(u) === athleteId;
  const athleteOr404 = (u: User, id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    // Someone else's athlete is a miss, not a denial (no existence leak).
    if (!a || !canSee(u, id)) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  const photoConsent = (athleteId: string) =>
    effectiveConsents(world.guardians.filter((g) => g.athleteId === athleteId)).photo.granted;

  const settingsView = (u: User): CardSettingsView => ({
    settings: { ...settings },
    canManage: roleCan(consoleRole(u), "settings.tenant.edit"),
  });

  const specialView = (s: SpecialCard): SpecialCardView => ({
    ...s,
    label: SPECIAL_CARD_LABEL[s.kind],
    awardedByName: deps.userName(s.awardedBy),
  });

  const extras = (u: User, athleteId: string): PlayerCardExtras => {
    const a = athleteOr404(u, athleteId);
    const consent = photoConsent(a.id);
    const photo = photos.get(a.id) ?? { photoUri: a.photoUrl, cutoutUri: null };
    const hidden = cardNumbersHidden(settings, ageOn(a.dateOfBirth, now()));
    return {
      athleteId: a.id,
      numbersHidden: hidden,
      hideNumbersUnderAge: hidden ? settings.hideNumbersUnderAge : null,
      specials: specials
        .filter((s) => s.athleteId === a.id)
        .sort((x, y) => y.awardedOn.localeCompare(x.awardedOn))
        .map(specialView),
      portrait: cardPortrait({ photoConsent: consent, ...photo }),
      photoConsent: consent,
      can: {
        awardSpecial: coachesAthlete(u, a.id) || roleCan(consoleRole(u), "awards.issue"),
        setPhoto: consent && (coachesAthlete(u, a.id) || isGuardian(u, a.id)),
      },
    };
  };

  // --- seed: one special card of each kind on the demo athletes ---------------------------
  if (world.demo)
    (function seed() {
      const day = (d: number) => new Date(now().getTime() + d * 86_400_000).toISOString();
      const coach = (world.users.find((x) => x.id === "usr_reem")?.id ?? "usr_reem") as Id<"user">;
      const add = (
        athleteId: string,
        kind: SpecialCard["kind"],
        title: string | null,
        daysAgo: number,
      ) => {
        const a = world.athletes.find((x) => x.id === athleteId);
        const e = a ? deps.activeEnrollments(a.id)[0] : undefined;
        if (!a || !e) return;
        const sportKey = world.teams.find((t) => t.id === e.teamId)?.sportKey ?? "generic";
        specials.push({
          id: `spc_${String(++seq).padStart(4, "0")}`,
          kind,
          athleteId: a.id,
          sportKey,
          title,
          awardedOn: day(-daysAgo).slice(0, 10),
          awardedBy: coach,
          createdAt: day(-daysAgo),
        });
      };
      // Demo spread so every tier is on show (the generated squads sit in Bronze/Silver): one
      // Gold and one Elite U12 Girls player, rated against their age group.
      const rate = (athleteId: string, values: Record<string, number>) => {
        const e = deps.activeEnrollments(athleteId)[0];
        if (e) Object.assign(e.attributes, values);
      };
      rate("ath_u12g_6", { pac: 78, sho: 80, pas: 81, dri: 76, def: 79, phy: 80 });
      rate("ath_u12g_7", { pac: 88, sho: 90, pas: 86, dri: 85, def: 84, phy: 87 });

      add("ath_adam", "player_of_match", "vs Al Riffa U10", 3);
      add("ath_yousef", "most_improved", "Summer term", 20);
      add("ath_zain", "tournament", "Gulf Age Group Cup", 12);
      add("ath_zain", "graduate", "Class of 2026", 40);
    })();

  const methods: PlayerCardMethods = {
    playerCardSettings: () => run(() => settingsView(currentUser())),

    savePlayerCardSettings: (input) =>
      idempotent("savePlayerCardSettings", input.idempotencyKey, () => {
        const u = currentUser();
        if (!roleCan(consoleRole(u), "settings.tenant.edit"))
          throw new ApiError("permission_denied", "Only academy admins can change card settings");
        const errors = validateCardSettings(input.settings);
        const first = Object.entries(errors)[0];
        if (first)
          throw new ApiError("invalid_argument", first[1], [
            { field: `settings.${first[0]}`, message: first[1] },
          ]);
        settings = { hideNumbersUnderAge: input.settings.hideNumbersUnderAge };
        return settingsView(u);
      }),

    playerCardExtras: (athleteId) => run(() => extras(currentUser(), athleteId)),

    awardSpecialCard: (input) =>
      idempotent("awardSpecialCard", input.idempotencyKey, () => {
        const u = currentUser();
        const a = athleteOr404(u, input.athleteId);
        if (!(coachesAthlete(u, a.id) || roleCan(consoleRole(u), "awards.issue")))
          throw new ApiError("permission_denied", "Only this athlete's coaches can award cards");
        const errors = validateSpecialCard(input);
        const first = Object.entries(errors)[0];
        if (first)
          throw new ApiError("invalid_argument", first[1], [
            { field: first[0], message: first[1] },
          ]);
        const t = now().toISOString();
        const s: SpecialCard = {
          id: `spc_${String(++seq).padStart(4, "0")}`,
          kind: input.kind,
          athleteId: a.id,
          sportKey: input.sportKey,
          title: input.title?.trim() || null,
          awardedOn: t.slice(0, 10),
          awardedBy: u.id,
          createdAt: t,
        };
        specials.push(s);
        return specialView(s);
      }),

    setCardPhoto: (input) =>
      idempotent("setCardPhoto", input.idempotencyKey, () => {
        const u = currentUser();
        const a = athleteOr404(u, input.athleteId);
        if (!(coachesAthlete(u, a.id) || isGuardian(u, a.id)))
          throw new ApiError(
            "permission_denied",
            "Only this athlete's coaches or guardians can change the card photo",
          );
        const removing = input.photoUri === null && input.cutoutUri === null;
        if (!removing && !photoConsent(a.id))
          throw new ApiError(
            "failed_precondition",
            "A guardian needs to give photo consent before a photo can go on the card",
          );
        photos.set(a.id, { photoUri: input.photoUri, cutoutUri: input.cutoutUri });
        return extras(u, a.id);
      }),
  };

  /** The academy card settings (goals apply `hideNumbersUnderAge` the same way). */
  return { methods, cardSettings: (): CardSettings => ({ ...settings }) };
}
