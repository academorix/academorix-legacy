import type {
  AthleteGoals,
  GoalDetail,
  GoalOptions,
  GoalSettingsView,
  GoalView,
  TeamGoalsOverview,
} from "@academorix/api";
import { describe, expect, it } from "vitest";

import type {
  AthleteGoalsWire,
  GoalDetailWire,
  GoalOptionsWire,
  GoalSettingsViewWire,
  GoalViewWire,
  TeamGoalsOverviewWire,
} from "../../../academorix/coaching/player-development/src/modules/development/functions/wire.function";

/*
 * Contract drift check for development's goals (type level, like contracts.test.ts): every
 * `GoalsApi` result must fit the wire type the endpoint returns, field for field.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;

type Fits<Contract, Wire> = [Writable<Contract>] extends [Wire] ? true : false;
const fits = <T extends true>(v: T) => v;

describe("goal wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<GoalView, GoalViewWire>>(true),
      fits<Fits<GoalDetail, GoalDetailWire>>(true),
      fits<Fits<AthleteGoals, AthleteGoalsWire>>(true),
      fits<Fits<GoalOptions, GoalOptionsWire>>(true),
      fits<Fits<TeamGoalsOverview, TeamGoalsOverviewWire>>(true),
      fits<Fits<GoalSettingsView, GoalSettingsViewWire>>(true),
    ]).toHaveLength(6);
  });
});
