import { newIdempotencyKey } from "../core/idempotency";
import type { Scenario } from "./contract-scenarios";

/*
 * Season rules: registration windows, age rules and rollover (tenancy). These write, so each
 * step looks its record up by name first and edits it when a previous run left it there —
 * re-recording against the same dev backend stays valid. Rollover targets a season three years
 * on (created once) so it never overlaps the seeded ones.
 */

const DAY = 86_400_000;

export const SEASON_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-season-rules",
    persona: "owner",
    async run(api, clock) {
      await api.me();
      const list = await api.adminSeasons();
      const from = (list.seasons.find((r) => r.season.status === "active") ?? list.seasons[0]!)
        .season;

      // A registration window that closes before the season ends.
      const detail = await api.adminSeason(from.id);
      const winName = "Contract window";
      const had = detail.windows.find((w) => w.name === winName);
      const registrationWindow = await api.upsertRegistrationWindow({
        idempotencyKey: newIdempotencyKey(),
        seasonId: from.id,
        ...(had ? { windowId: had.id } : {}),
        name: winName,
        opensAt: new Date(clock.now - 7 * DAY).toISOString(),
        closesAt: `${from.endsOn}T00:00:00.000Z`,
        capacity: 25,
        scope: { kind: "season" },
      });

      // An age rule for a group the seed doesn't use.
      const group = "U5";
      const rule = detail.ageRules.find((r) => r.ageGroup === group);
      const ageRule = await api.upsertAgeRule({
        idempotencyKey: newIdempotencyKey(),
        seasonId: from.id,
        ...(rule ? { ruleId: rule.id } : {}),
        ageGroup: group,
        minAge: 3,
        maxAge: 4,
      });

      // Rollover into an upcoming season three years on.
      const year = Number(from.startsOn.slice(0, 4)) + 3;
      const name = `Contract ${year}`;
      const target =
        list.seasons.find((r) => r.season.name === name)?.season ??
        (await api.createSeason({
          idempotencyKey: newIdempotencyKey(),
          name,
          startsOn: `${year}-09-01`,
          endsOn: `${year + 1}-06-30`,
          ageCutoff: `${year}-12-31`,
        }));
      const preview = await api.adminRolloverPreview({
        fromSeasonId: from.id,
        toSeasonId: target.id,
      });
      const rollover = await api.rolloverSeason({
        idempotencyKey: newIdempotencyKey(),
        fromSeasonId: from.id,
        toSeasonId: target.id,
      });

      return {
        upsertRegistrationWindow: registrationWindow,
        upsertAgeRule: ageRule,
        adminRolloverPreview: preview,
        rolloverSeason: rollover,
        adminSeason: await api.adminSeason(from.id),
      };
    },
  },
];
